import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  elapsedWeeks, formatDuration, groupVolumes, groupWeeks, lastWeeks, periodAt, periodGoal, periodRecords, previousPeriod, streak, summarize, weeksOfMonth,
  type ResumoSet, type ResumoWorkout,
} from './resumo.ts';

// Datas locais: quarta, 2 de dezembro de 2026, às 19h.
const TODAY = new Date(2026, 11, 2, 19, 0);
const at = (m: number, d: number, h = 18) => new Date(2026, m, d, h).toISOString();
let n = 0;
const wo = (iso: string, o: Partial<ResumoWorkout> = {}): ResumoWorkout => ({
  id: `w${++n}`, code: 'A1', started_at: iso, ended_at: new Date(new Date(iso).getTime() + 60 * 60000).toISOString(), planned: 20, done: 18, ...o,
});
const set = (iso: string, ex: string, muscle: string, load: number, reps = 8): ResumoSet => ({ workout_id: 'x', started_at: iso, exercise_id: ex, name: ex, muscle, load, reps });

/** Três treinos por semana (seg, qua, sex) a partir da segunda dada, por `weeks` semanas. */
function threeAWeek(month: number, monday: number, weeks: number): ResumoWorkout[] {
  const out: ResumoWorkout[] = [];
  for (let i = 0; i < weeks; i++) for (const d of [0, 2, 4]) out.push(wo(new Date(2026, month, monday + i * 7 + d, 18).toISOString()));
  return out;
}

describe('períodos', () => {
  test('semana começa na segunda e mês é o do dia', () => {
    const w = periodAt('semana', TODAY);
    assert.equal(w.from.getDate(), 30);
    assert.equal(w.from.getMonth(), 10);
    assert.equal(w.to.getDate(), 7);
    const m = periodAt('mes', TODAY, -1);
    assert.equal(m.from.getMonth(), 10);
    assert.equal(m.to.getMonth(), 11);
    assert.equal(previousPeriod(m).from.getMonth(), 9);
  });

  test('meta do mês proporcional aos dias: 3 por semana em novembro dá 13', () => {
    assert.equal(periodGoal(periodAt('mes', TODAY, -1), 3), 13);
    assert.equal(periodGoal(periodAt('semana', TODAY), 3), 3);
  });

  test('mês atual conta só os dias até hoje para a média semanal', () => {
    assert.equal(elapsedWeeks(periodAt('mes', TODAY), TODAY), 2 / 7);
    assert.equal(elapsedWeeks(periodAt('mes', TODAY, -1), TODAY), 30 / 7);
  });
});

describe('sequência', () => {
  test('semanas seguidas batendo a meta; a semana atual não quebra antes de acabar', () => {
    // 5 semanas completas (26/10 a 23/11) e 1 treino nesta semana
    const ws = [...threeAWeek(9, 26, 5), wo(at(10, 30))];
    const s = streak(ws, TODAY, 3);
    assert.equal(s.current, 5);
    assert.equal(s.thisWeekDone, false);
  });

  test('a semana atual entra quando já bateu', () => {
    const ws = [...threeAWeek(10, 16, 2), wo(at(10, 30)), wo(at(11, 1)), wo(at(11, 2))];
    assert.equal(streak(ws, TODAY, 3).current, 3);
  });

  test('uma semana abaixo quebra a sequência e o recorde fica', () => {
    const ws = [...threeAWeek(9, 5, 4), wo(at(10, 2)), ...threeAWeek(10, 9, 3)];
    const s = streak(ws, TODAY, 3);
    assert.equal(s.current, 3);
    assert.equal(s.best, 4);
  });

  test('sem treinos', () => {
    assert.deepEqual(streak([], TODAY, 3), { current: 0, best: 0, thisWeekDone: false });
  });

  test('lastWeeks termina na semana atual', () => {
    const w = lastWeeks([wo(at(10, 30)), wo(at(10, 25))], TODAY, 3);
    assert.deepEqual(w.map((x) => x.count), [0, 1, 1]);
  });
});

describe('mês por semanas', () => {
  test('novembro de 2026: 1 dia (dom), 4 semanas cheias e a segunda 30', () => {
    const ws = [...threeAWeek(10, 2, 4), wo(at(10, 30))];
    const weeks = weeksOfMonth(ws, periodAt('mes', TODAY, -1));
    assert.deepEqual(weeks.map((x) => x.count), [0, 3, 3, 3, 3, 1]);
    assert.equal(weeks[0].from.getDate(), 1);
    assert.equal(weeks[5].from.getDate(), 30);
  });
});

describe('séries por grupo', () => {
  test('semana compara com a semana anterior; mês vira média por semana', () => {
    const sets = [
      ...Array.from({ length: 14 }, () => set(at(10, 30), 'supino', 'peito', 50)),
      ...Array.from({ length: 12 }, () => set(at(10, 24), 'supino', 'peito', 50)),
      ...Array.from({ length: 7 }, () => set(at(10, 27), 'rdl', 'posterior', 24)),
    ];
    const g = groupVolumes(sets, periodAt('semana', TODAY), TODAY, ['peito', 'posterior']);
    assert.deepEqual(g, [{ muscle: 'peito', sets: 14, previous: 12 + 0 }, { muscle: 'posterior', sets: 0, previous: 7 }]);

    const m = groupVolumes(sets, periodAt('mes', TODAY, -1), TODAY, ['peito', 'posterior']);
    // novembro (30 dias) tem as 26 séries de peito: 12 do dia 24 e 14 do dia 30
    assert.equal(m[0].sets, Math.round((26 / (30 / 7)) * 10) / 10);
  });

  test('groupWeeks conta séries por semana do grupo', () => {
    const sets = [set(at(10, 24), 'rdl', 'posterior', 24), set(at(10, 24), 'rdl', 'posterior', 24), set(at(10, 30), 'supino', 'peito', 50)];
    assert.deepEqual(groupWeeks(sets, 'posterior', TODAY, 2).map((x) => x.count), [2, 0]);
  });
});

describe('recordes do período', () => {
  test('passou a maior carga de antes; primeira vez não conta', () => {
    const sets = [
      set(at(9, 20), 'supino', 'peito', 47.5, 8),
      set(at(10, 23), 'supino', 'peito', 50, 6),
      set(at(10, 23), 'supino', 'peito', 50, 7),
      set(at(10, 25), 'flexora', 'posterior', 50),
      set(at(10, 6), 'novo', 'core', 20),
      set(at(9, 10), 'igual', 'ombro', 8),
      set(at(10, 10), 'igual', 'ombro', 8, 15),
    ];
    const p = periodAt('mes', TODAY, -1);
    const r = periodRecords(sets, p.from, p.to);
    assert.equal(r.length, 1);
    assert.equal(r[0].exercise_id, 'supino');
    assert.equal(r[0].reps, 7);
    assert.equal(r[0].delta, 2.5);
  });
});

describe('summarize', () => {
  test('tempo, média e séries feitas do período', () => {
    const ws = [wo(at(10, 30), { planned: 27, done: 26 }), wo(at(11, 2), { planned: 26, done: 24, ended_at: new Date(new Date(at(11, 2)).getTime() + 64 * 60000).toISOString() })];
    const s = summarize(ws, [], periodAt('semana', TODAY), TODAY, 3, []);
    assert.equal(s.workouts.length, 2);
    assert.equal(s.minutes, 124);
    assert.equal(s.avgMinutes, 62);
    assert.equal(s.planned, 53);
    assert.equal(s.done, 50);
    assert.equal(formatDuration(s.minutes), '2h04');
    assert.equal(formatDuration(45), '45 min');
  });
});
