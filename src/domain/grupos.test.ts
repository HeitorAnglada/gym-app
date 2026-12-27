import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { ResumoData } from '../db/resumo.ts';
import { board, current, findInvite, groupGoal, inviteCode, inviteMessage, memberEvents, memberStats, recordsByWorkout, shortName, whenLabel, type Member } from './grupos.ts';

// sábado, 26/12/2026; a semana começou na segunda, 21
const TODAY = new Date(2026, 11, 26, 20, 0);
const at = (m: number, d: number, h = 10) => new Date(2026, m - 1, d, h).toISOString();
const end = (m: number, d: number) => new Date(2026, m - 1, d, 11).toISOString();
const workout = (id: string, m: number, d: number) => ({ id, code: 'A', started_at: at(m, d), ended_at: end(m, d) });
const set = (workout_id: string, m: number, d: number, load: number, exercise_id = 'e1', name = 'Supino') => ({ workout_id, exercise_id, name, started_at: at(m, d), load, reps: 8 });
const DATA = {
  weekGoal: 2,
  workouts: [workout('w1', 11, 30), workout('w2', 12, 15), workout('w3', 12, 17), workout('w4', 12, 22), workout('w5', 12, 24)],
  sets: [set('w1', 11, 30, 40), set('w2', 12, 15, 42), set('w3', 12, 17, 42), set('w4', 12, 22, 45), set('w4', 12, 22, 47.5), set('w5', 12, 24, 20, 'e2', 'Rosca')],
} as unknown as ResumoData;

const member = (uid: string, over: Partial<Member> = {}): Member => ({
  uid, name: uid, photo: null, joinedAt: 0, week: '2026-12-21', days: [1, 0, 0, 0, 0, 0, 0], weekCount: 1, month: '2026-12', monthCount: 4, streak: 3, goal: 3, record: null, ...over,
});

test('recorde é passar a própria maior carga; a primeira vez não conta', () => {
  const r = recordsByWorkout(DATA.sets);
  assert.deepEqual([...r], [['w2', [{ name: 'Supino', load: 42 }]], ['w4', [{ name: 'Supino', load: 47.5 }]]]);
});

test('resumo da pessoa conta os treinos de antes de entrar no grupo', () => {
  const m = memberStats(DATA, TODAY, { exercises: true, loads: false });
  assert.deepEqual(m.days, [0, 1, 0, 1, 0, 0, 0]);
  assert.equal(m.week, '2026-12-21');
  assert.equal(m.weekCount, 2);
  assert.equal(m.monthCount, 4);
  assert.deepEqual(m.record, { exercise: 'Supino', load: null });
  assert.deepEqual(memberStats(DATA, TODAY, { exercises: false, loads: true }).record, { exercise: null, load: 47.5 });
});

test('atividade só tem os treinos depois da entrada no grupo', () => {
  const e = memberEvents(DATA, new Date(2026, 11, 20).getTime(), TODAY, { exercises: true, loads: true });
  assert.deepEqual(e.map((x) => x.workoutId), ['w4', 'w5']);
  assert.deepEqual(e[0], { workoutId: 'w4', code: 'A', exercises: 1, minutes: 60, records: [{ exercise: 'Supino', load: 47.5 }], at: new Date(end(12, 22)).getTime() });
  assert.deepEqual(memberEvents(DATA, 0, new Date(2027, 0, 20), { exercises: true, loads: true }).map((x) => x.workoutId), ['w4', 'w5'], 'velho demais sai');
});

test('quem não abriu o app na semana nova conta zero', () => {
  const monday = new Date(2026, 11, 28, 8);
  const m = current(member('ana'), monday);
  assert.equal(m.weekCount, 0);
  assert.deepEqual(m.days, [0, 0, 0, 0, 0, 0, 0]);
  assert.equal(m.monthCount, 4);
  assert.equal(m.streak, 3, 'a sequência ainda vale na semana seguinte');
  const later = current(member('ana'), new Date(2027, 0, 5));
  assert.equal(later.monthCount, 0);
  assert.equal(later.streak, 0);
});

test('placar: empate divide a posição', () => {
  const rows = board([member('caio'), member('ana', { weekCount: 3 }), member('bia'), member('rafa', { weekCount: 0 })], TODAY);
  assert.deepEqual(rows.map((r) => [r.position, r.uid]), [[1, 'ana'], [2, 'bia'], [2, 'caio'], [4, 'rafa']]);
  assert.deepEqual(groupGoal(rows, TODAY), { done: 5, goal: 12 });
});

test('convite: sorteio, link, mensagem colada e lixo', () => {
  const code = inviteCode(Uint8Array.from({ length: 26 }, (_, i) => i * 37));
  assert.match(code, /^[A-Z2-7]{26}$/);
  assert.equal(findInvite(inviteMessage('GALERA DA ACADEMIA', code)), code);
  assert.equal(findInvite(code), code);
  assert.equal(findInvite('oi'), null);
  assert.equal(findInvite(`https://heitoranglada.github.io/gym-app/#${code}${code}`), null, 'link de ficha não é convite');
});

test('nome curto e hora', () => {
  assert.equal(shortName('Ana Paula Souza'), 'Ana S.');
  assert.equal(shortName('  Bia '), 'Bia');
  assert.equal(shortName(null), 'Sem nome');
  assert.equal(whenLabel(new Date(2026, 11, 26, 18, 5).getTime(), TODAY), 'hoje, 18:05');
  assert.equal(whenLabel(new Date(2026, 11, 25, 9, 40).getTime(), TODAY), 'ontem, 9:40');
});
