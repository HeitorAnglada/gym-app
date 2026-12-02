/**
 * Resumo do Histórico: contas que juntam vários treinos (frequência contra a meta,
 * sequência de semanas, séries por grupo muscular, recordes, tempo e séries feitas).
 * Funções puras: recebem os treinos finalizados e as séries, e a data de hoje.
 */
import { addDays, daysInMonth, startOfWeek } from './dates.ts';

export interface ResumoWorkout {
  id: string;
  code: string | null;
  started_at: string;
  ended_at: string | null;
  /** Séries previstas pela ficha no começo do treino (com séries a mais/a menos). */
  planned: number;
  /** Séries registradas. */
  done: number;
}

export interface ResumoSet {
  workout_id: string;
  started_at: string;
  exercise_id: string;
  name: string;
  muscle: string;
  load: number;
  reps: number;
}

export type PeriodKind = 'semana' | 'mes';

export interface Period {
  kind: PeriodKind;
  from: Date;
  /** Exclusivo. */
  to: Date;
}

/** Faixa de referência de séries por semana por grupo (comum para hipertrofia). */
export const SETS_BAND = { min: 10, max: 20 } as const;

/** Meta semanal padrão quando não há ficha em uso. */
export const DEFAULT_WEEK_GOAL = 3;

/** Período que contém hoje, andando `offset` semanas ou meses para trás (negativo) ou frente. */
export function periodAt(kind: PeriodKind, today: Date, offset = 0): Period {
  if (kind === 'semana') {
    const from = addDays(startOfWeek(today), offset * 7);
    return { kind, from, to: addDays(from, 7) };
  }
  const from = new Date(today.getFullYear(), today.getMonth() + offset, 1);
  return { kind, from, to: new Date(from.getFullYear(), from.getMonth() + 1, 1) };
}

export function previousPeriod(p: Period): Period {
  if (p.kind === 'semana') return { kind: p.kind, from: addDays(p.from, -7), to: p.from };
  return { kind: p.kind, from: new Date(p.from.getFullYear(), p.from.getMonth() - 1, 1), to: p.from };
}

const inside = (iso: string, from: Date, to: Date) => {
  const t = new Date(iso).getTime();
  return t >= from.getTime() && t < to.getTime();
};

/** Meta do período: a semanal, ou a semanal proporcional aos dias do mês (3 por semana dá 13 em 30 dias). */
export function periodGoal(p: Period, weekGoal: number): number {
  if (p.kind === 'semana') return weekGoal;
  return Math.round((weekGoal * daysInMonth(p.from.getFullYear(), p.from.getMonth())) / 7);
}

/** Semanas (fracionadas) do período que já passaram até hoje. Base da média de séries por semana. */
export function elapsedWeeks(p: Period, today: Date): number {
  if (p.kind === 'semana') return 1;
  const end = Math.min(p.to.getTime(), new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1).getTime());
  const days = Math.max(1, Math.round((end - p.from.getTime()) / 86400000));
  return days / 7;
}

export function minutesOf(w: Pick<ResumoWorkout, 'started_at' | 'ended_at'>): number {
  if (!w.ended_at) return 0;
  return Math.max(0, Math.round((new Date(w.ended_at).getTime() - new Date(w.started_at).getTime()) / 60000));
}

/** Chave de semana (segunda-feira, data local). */
const weekKey = (d: Date) => {
  const m = startOfWeek(d);
  return `${m.getFullYear()}-${m.getMonth()}-${m.getDate()}`;
};

export interface WeekCount {
  monday: Date;
  count: number;
}

/** Treinos por semana, das `n` últimas semanas até a atual (a última é a atual). */
export function lastWeeks(workouts: ResumoWorkout[], today: Date, n: number): WeekCount[] {
  const counts = new Map<string, number>();
  for (const w of workouts) {
    const k = weekKey(new Date(w.started_at));
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const monday = startOfWeek(today);
  return Array.from({ length: n }, (_, i) => {
    const m = addDays(monday, (i - n + 1) * 7);
    return { monday: m, count: counts.get(weekKey(m)) ?? 0 };
  });
}

/**
 * Sequência: semanas seguidas batendo a meta. A semana atual só entra se já bateu;
 * se ainda não bateu, ela não quebra a sequência (a semana não acabou).
 * `best` é a maior sequência do histórico todo.
 */
export function streak(workouts: ResumoWorkout[], today: Date, weekGoal: number): { current: number; best: number; thisWeekDone: boolean } {
  if (workouts.length === 0) return { current: 0, best: 0, thisWeekDone: false };
  const first = workouts.reduce((min, w) => (w.started_at < min ? w.started_at : min), workouts[0].started_at);
  const total = Math.round((startOfWeek(today).getTime() - startOfWeek(new Date(first)).getTime()) / (7 * 86400000)) + 1;
  const weeks = lastWeeks(workouts, today, Math.max(1, total));
  const goal = Math.max(1, weekGoal);
  const thisWeekDone = weeks[weeks.length - 1].count >= goal;

  let current = thisWeekDone ? 1 : 0;
  for (let i = weeks.length - 2; i >= 0 && weeks[i].count >= goal; i--) current++;

  let best = 0;
  let run = 0;
  for (const w of weeks) {
    run = w.count >= goal ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return { current, best: Math.max(best, current), thisWeekDone };
}

/** Treinos por semana dentro de um mês (semanas que começam na segunda; as das pontas podem ser parciais). */
export function weeksOfMonth(workouts: ResumoWorkout[], p: Period): { from: Date; to: Date; count: number }[] {
  const out: { from: Date; to: Date; count: number }[] = [];
  let start = new Date(p.from);
  while (start < p.to) {
    const nextMonday = addDays(startOfWeek(start), 7);
    const end = nextMonday < p.to ? nextMonday : p.to;
    out.push({ from: start, to: end, count: workouts.filter((w) => inside(w.started_at, start, end)).length });
    start = end;
  }
  return out;
}

export interface GroupVolume {
  muscle: string;
  /** Séries no período (semana) ou média por semana (mês). */
  sets: number;
  previous: number;
}

/** Séries feitas por grupo muscular. No mês vira média por semana, para comparar com a faixa semanal. */
export function groupVolumes(sets: ResumoSet[], p: Period, today: Date, order: readonly string[]): GroupVolume[] {
  const prev = previousPeriod(p);
  const count = (from: Date, to: Date) => {
    const m = new Map<string, number>();
    for (const s of sets) if (inside(s.started_at, from, to)) m.set(s.muscle, (m.get(s.muscle) ?? 0) + 1);
    return m;
  };
  const now = count(p.from, p.to);
  const before = count(prev.from, prev.to);
  const div = elapsedWeeks(p, today);
  const divPrev = elapsedWeeks(prev, today);
  const muscles = [...new Set([...now.keys(), ...before.keys()])];
  const rank = (m: string) => (order.indexOf(m) === -1 ? order.length : order.indexOf(m));
  muscles.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
  const round = (v: number) => Math.round(v * 10) / 10;
  return muscles.map((muscle) => ({
    muscle,
    sets: round((now.get(muscle) ?? 0) / div),
    previous: round((before.get(muscle) ?? 0) / divPrev),
  }));
}

export interface PeriodRecord {
  exercise_id: string;
  name: string;
  load: number;
  reps: number;
  started_at: string;
  workout_id: string;
  /** Quanto passou do melhor de antes do período. */
  delta: number;
}

/**
 * Recordes do período: exercícios em que a maior carga do período passou a maior carga de antes.
 * A primeira vez que um exercício aparece não conta como recorde (não há com o que comparar).
 */
export function periodRecords(sets: ResumoSet[], from: Date, to: Date): PeriodRecord[] {
  const before = new Map<string, number>();
  const best = new Map<string, ResumoSet>();
  for (const s of sets) {
    if (s.load <= 0) continue;
    const t = new Date(s.started_at).getTime();
    if (t < from.getTime()) {
      before.set(s.exercise_id, Math.max(before.get(s.exercise_id) ?? 0, s.load));
    } else if (t < to.getTime()) {
      const b = best.get(s.exercise_id);
      if (!b || s.load > b.load || (s.load === b.load && s.reps > b.reps)) best.set(s.exercise_id, s);
    }
  }
  const out: PeriodRecord[] = [];
  for (const [id, s] of best) {
    const prev = before.get(id);
    if (prev == null || s.load <= prev) continue;
    out.push({ exercise_id: id, name: s.name, load: s.load, reps: s.reps, started_at: s.started_at, workout_id: s.workout_id, delta: Math.round((s.load - prev) * 100) / 100 });
  }
  return out.sort((a, b) => (a.started_at < b.started_at ? 1 : -1));
}

export interface PeriodSummary {
  workouts: ResumoWorkout[];
  goal: number;
  minutes: number;
  avgMinutes: number;
  planned: number;
  done: number;
  groups: GroupVolume[];
  records: PeriodRecord[];
  previousCount: number;
}

export function summarize(workouts: ResumoWorkout[], sets: ResumoSet[], p: Period, today: Date, weekGoal: number, order: readonly string[]): PeriodSummary {
  const ws = workouts.filter((w) => inside(w.started_at, p.from, p.to));
  const prev = previousPeriod(p);
  const timed = ws.filter((w) => w.ended_at);
  const minutes = timed.reduce((sum, w) => sum + minutesOf(w), 0);
  return {
    workouts: ws,
    goal: periodGoal(p, weekGoal),
    minutes,
    avgMinutes: timed.length ? Math.round(minutes / timed.length) : 0,
    planned: ws.reduce((sum, w) => sum + w.planned, 0),
    done: ws.reduce((sum, w) => sum + w.done, 0),
    groups: groupVolumes(sets, p, today, order),
    records: periodRecords(sets, p.from, p.to),
    previousCount: workouts.filter((w) => inside(w.started_at, prev.from, prev.to)).length,
  };
}

/** Séries de um grupo por semana nas `n` últimas semanas (a última é a atual). */
export function groupWeeks(sets: ResumoSet[], muscle: string, today: Date, n: number): WeekCount[] {
  const monday = startOfWeek(today);
  return Array.from({ length: n }, (_, i) => {
    const from = addDays(monday, (i - n + 1) * 7);
    const to = addDays(from, 7);
    return { monday: from, count: sets.filter((s) => s.muscle === muscle && inside(s.started_at, from, to)).length };
  });
}

/** De quais exercícios vêm as séries de um grupo, de `from` até hoje. */
export function groupExercises(sets: ResumoSet[], muscle: string, from: Date): { exercise_id: string; name: string; sets: number }[] {
  const m = new Map<string, { exercise_id: string; name: string; sets: number }>();
  for (const s of sets) {
    if (s.muscle !== muscle || new Date(s.started_at) < from) continue;
    const e = m.get(s.exercise_id) ?? { exercise_id: s.exercise_id, name: s.name, sets: 0 };
    e.sets++;
    m.set(s.exercise_id, e);
  }
  return [...m.values()].sort((a, b) => b.sets - a.sets);
}

/** Maior carga de cada exercício do grupo, com a data (recordes de todos os tempos). */
export function groupBests(sets: ResumoSet[], muscle: string): ResumoSet[] {
  const m = new Map<string, ResumoSet>();
  for (const s of sets) {
    if (s.muscle !== muscle || s.load <= 0) continue;
    const b = m.get(s.exercise_id);
    if (!b || s.load > b.load || (s.load === b.load && s.reps > b.reps)) m.set(s.exercise_id, s);
  }
  return [...m.values()].sort((a, b) => (a.started_at < b.started_at ? 1 : -1));
}

/** "2h04" ou "45 min". */
export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)}h${String(minutes % 60).padStart(2, '0')}`;
}

/** 7,5 → "7,5"; 7 → "7". */
export function formatDecimal(v: number): string {
  return (Math.round(v * 10) / 10).toString().replace('.', ',');
}
