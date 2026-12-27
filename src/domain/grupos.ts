/**
 * Grupos: o que cada pessoa mostra para o grupo (dias treinados, sequência, recordes) e como o
 * placar é montado. Funções puras; quem fala com o servidor é src/nuvem.
 */
import type { ResumoData } from '../db/resumo.ts';
import { addDays, dayMonth, sameDay, startOfWeek } from './dates.ts';
import { minutesOf, streak, type ResumoSet } from './resumo.ts';

export const MAX_MEMBERS = 20;
export const INVITE_PAGE = 'https://heitoranglada.github.io/gym-app/grupo/';
export const INVITE_DAYS = 7;
/** Treinos mais velhos que isto saem da atividade. */
const EVENT_DAYS = 30;
const MAX_RECORDS = 3;

/** O que a pessoa aceita mostrar. Os dias treinados sempre aparecem: são o placar. */
export interface Share {
  exercises: boolean;
  loads: boolean;
}
export const DEFAULT_SHARE: Share = { exercises: true, loads: false };

export interface SharedRecord {
  /** null = a pessoa escondeu. */
  exercise: string | null;
  load: number | null;
}

export interface MemberStats {
  /** Segunda-feira da semana de `days` (AAAA-MM-DD). */
  week: string;
  /** Segunda a domingo: 1 = treinou. */
  days: number[];
  weekCount: number;
  month: string;
  monthCount: number;
  streak: number;
  /** Meta semanal da pessoa (treinos da ficha em uso). */
  goal: number;
  record: SharedRecord | null;
}

export interface Member extends MemberStats {
  uid: string;
  name: string;
  photo: string | null;
  joinedAt: number;
}

export interface EventData {
  workoutId: string;
  code: string | null;
  exercises: number;
  minutes: number;
  records: SharedRecord[];
  /** Fim do treino, em ms. */
  at: number;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const weekId = (d: Date) => {
  const m = startOfWeek(d);
  return `${m.getFullYear()}-${pad(m.getMonth() + 1)}-${pad(m.getDate())}`;
};
export const monthId = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;

/**
 * Recordes de cada treino, na ordem do tempo: a maior carga do exercício passou a maior de antes.
 * A primeira vez de um exercício não conta (não há com o que comparar).
 */
export function recordsByWorkout(sets: ResumoSet[]): Map<string, { name: string; load: number }[]> {
  const best = new Map<string, number>();
  const out = new Map<string, { name: string; load: number }[]>();
  const order = [...new Set(sets.map((s) => s.workout_id))];
  const byWorkout = new Map(order.map((id) => [id, [] as ResumoSet[]]));
  for (const s of sets) byWorkout.get(s.workout_id)!.push(s);
  for (const id of order) {
    const top = new Map<string, ResumoSet>();
    for (const s of byWorkout.get(id)!) if (s.load > (top.get(s.exercise_id)?.load ?? 0)) top.set(s.exercise_id, s);
    for (const [ex, s] of top) {
      const before = best.get(ex);
      if (before != null && s.load > before) out.set(id, [...(out.get(id) ?? []), { name: s.name, load: s.load }]);
      best.set(ex, Math.max(before ?? 0, s.load));
    }
  }
  return out;
}

const shareRecord = (r: { name: string; load: number }, share: Share): SharedRecord => ({
  exercise: share.exercises ? r.name.slice(0, 60) : null,
  load: share.loads ? r.load : null,
});

export function memberStats(data: ResumoData, today: Date, share: Share): MemberStats {
  const monday = startOfWeek(today);
  const dates = data.workouts.map((w) => new Date(w.started_at));
  const records = [...recordsByWorkout(data.sets).values()];
  const last = records[records.length - 1]?.[0];
  return {
    week: weekId(today),
    days: Array.from({ length: 7 }, (_, i) => (dates.some((d) => sameDay(d, addDays(monday, i))) ? 1 : 0)),
    weekCount: dates.filter((d) => weekId(d) === weekId(today)).length,
    month: monthId(today),
    monthCount: dates.filter((d) => monthId(d) === monthId(today)).length,
    streak: streak(data.workouts, today, data.weekGoal).current,
    goal: data.weekGoal,
    record: last ? shareRecord(last, share) : null,
  };
}

/** Treinos que entram na atividade: terminados depois que a pessoa entrou no grupo e recentes. */
export function memberEvents(data: ResumoData, joinedAt: number, today: Date, share: Share): EventData[] {
  const from = Math.max(joinedAt, addDays(today, -EVENT_DAYS).getTime());
  const records = recordsByWorkout(data.sets);
  return data.workouts
    .filter((w) => w.ended_at && new Date(w.ended_at).getTime() >= from)
    .map((w) => ({
      workoutId: w.id,
      code: w.code?.slice(0, 4) ?? null,
      exercises: new Set(data.sets.filter((s) => s.workout_id === w.id).map((s) => s.exercise_id)).size,
      minutes: Math.min(1440, minutesOf(w)),
      records: (records.get(w.id) ?? []).slice(0, MAX_RECORDS).map((r) => shareRecord(r, share)),
      at: new Date(w.ended_at!).getTime(),
    }));
}

/**
 * Os números de alguém valem para a semana em que o celular dela mandou. Virou a semana ou o mês
 * e ela ainda não abriu o app: conta zero, em vez de repetir a semana passada.
 */
export function current(m: Member, today: Date): Member {
  const sameWeek = m.week === weekId(today);
  const lastWeek = m.week === weekId(addDays(today, -7));
  return {
    ...m,
    days: sameWeek ? m.days : [0, 0, 0, 0, 0, 0, 0],
    weekCount: sameWeek ? m.weekCount : 0,
    monthCount: m.month === monthId(today) ? m.monthCount : 0,
    streak: sameWeek || lastWeek ? m.streak : 0,
  };
}

export interface BoardRow extends Member {
  position: number;
}

/** Placar da semana: mais treinos primeiro; empate divide a posição e fica em ordem de nome. */
export function board(members: Member[], today: Date): BoardRow[] {
  const rows = members.map((m) => current(m, today)).sort((a, b) => b.weekCount - a.weekCount || a.name.localeCompare(b.name));
  return rows.map((m) => ({ ...m, position: 1 + rows.findIndex((x) => x.weekCount === m.weekCount) }));
}

/** Meta do grupo: a soma das metas de cada um. */
export function groupGoal(members: Member[], today: Date): { done: number; goal: number } {
  const rows = members.map((m) => current(m, today));
  return { done: rows.reduce((n, m) => n + m.weekCount, 0), goal: rows.reduce((n, m) => n + m.goal, 0) };
}

/** "Ana Paula Souza" → "Ana S.": dá para separar duas Anas sem mostrar o nome todo. */
export function shortName(full: string | null | undefined): string {
  const parts = (full ?? '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'Sem nome';
  const last = parts.length > 1 ? ` ${[...parts[parts.length - 1]][0].toUpperCase()}.` : '';
  return `${[...parts[0]].slice(0, 20).join('')}${last}`;
}

/** "hoje, 18:20", "ontem, 9:05" ou "20/12, 7:30". */
export function whenLabel(ms: number, now: Date): string {
  const d = new Date(ms);
  const day = sameDay(d, now) ? 'hoje' : sameDay(d, addDays(now, -1)) ? 'ontem' : dayMonth(d);
  return `${day}, ${d.getHours()}:${pad(d.getMinutes())}`;
}

// ---------- convite ----------

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const INVITE_LENGTH = 26;

/** Código do convite, a partir de 26 bytes sorteados (130 bits: não dá para adivinhar). */
export const inviteCode = (random: Uint8Array) => Array.from(random.slice(0, INVITE_LENGTH), (b) => B32[b & 31]).join('');

export const inviteLink = (code: string) => `${INVITE_PAGE}#${code}`;

export const inviteMessage = (groupName: string, code: string) =>
  `Entra no meu grupo no kargo: ${groupName}\n\nToque para participar:\n${inviteLink(code)}`;

/** Acha o convite num link, num QR code lido ou na mensagem inteira colada. */
export function findInvite(text: string): string | null {
  return text.match(/(?:^|[^A-Z2-7])([A-Z2-7]{26})(?![A-Z2-7])/)?.[1] ?? null;
}
