/** Treino feito só pelos botões da notificação, com o SQLite de verdade. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, mock, test } from 'node:test';

import type { SQLiteDatabase } from 'expo-sqlite';

import { HEITOR_PROGRAM } from '../data/heitor.ts';
import { openTestDatabase } from '../test/sqlite.ts';
import { liveState, runLiveAction } from './aoVivo.ts';
import { backupFromPlan } from './backup.ts';
import { importBackup, initDatabase } from './index.ts';
import { getNextRoutine } from './queries.ts';
import { finishWorkout, loadWorkout, startWorkout } from './workout.ts';

const T0 = new Date('2026-12-26T21:00:00.000Z').getTime();
let db: SQLiteDatabase;
let cleanup: () => void;
let wid: string;

const tick = (sec: number) => mock.timers.tick(sec * 1000);
async function data() {
  const d = await loadWorkout(db, wid);
  assert.ok(d);
  return d;
}
const state = async () => liveState(db, await data(), 3);

beforeEach(async () => {
  mock.timers.enable({ apis: ['Date'], now: T0 });
  ({ db, cleanup } = openTestDatabase());
  await initDatabase(db);
  await importBackup(db, backupFromPlan(HEITOR_PROGRAM, randomUUID, '2026-11-20T00:00:00.000Z'));
  const next = await getNextRoutine(db);
  assert.ok(next?.routine);
  wid = await startWorkout(db, next.routine.id, false);
});

afterEach(() => {
  cleanup();
  mock.timers.reset();
});

test('do início à série e ao descanso, com relógio, alvo e carga', async () => {
  let s = await state();
  assert.equal(s.title, 'Treino A1');
  assert.equal(s.startedAt, null);
  assert.deepEqual(s.actions.map((a) => a.id), ['serie']);
  const first = (await data()).exercises[0];

  tick(10);
  assert.equal((await runLiveAction(db, 'serie'))?.alert, null);
  s = await state();
  assert.match(s.title, /^Série 1 de \d$/);
  assert.equal(s.startedAt, T0 + 10_000);
  assert.deepEqual(s.actions.map((a) => a.id), ['descanso']);
  const shown = s.text;

  tick(40);
  const r = await runLiveAction(db, 'descanso');
  assert.deepEqual(r?.alert, { left: first.rest_sec, target: first.rest_sec, nextName: first.name });
  const set = (await data()).exercises[0].sets[0];
  assert.ok(shown.includes(`× ${set.reps}`) && shown.endsWith(first.name));
  s = await state();
  assert.equal(s.title, 'Descanso');
  assert.equal(s.overTitle, 'Hora da série');
  assert.equal(s.targetSec, first.rest_sec);
  assert.match(s.header, /^série 2 de/);
  assert.equal(s.expiresAt, T0 + 50_000 + 3 * 3600_000);
});

test('toque repetido ou fora de hora não registra nada; +15s soma no alvo', async () => {
  assert.equal((await runLiveAction(db, 'descanso'))?.alert, undefined);
  await runLiveAction(db, 'serie');
  assert.equal((await runLiveAction(db, 'serie'))?.alert, undefined);
  assert.equal((await runLiveAction(db, 'mais15'))?.alert, undefined);
  tick(30);
  await runLiveAction(db, 'descanso');
  assert.equal((await runLiveAction(db, 'descanso'))?.alert, undefined);
  const d = await data();
  assert.equal(d.exercises[0].sets.length, 1);
  tick(20);
  const nudged = await runLiveAction(db, 'mais15');
  assert.ok(nudged?.alert);
  assert.equal(nudged.alert.target, d.exercises[0].rest_sec + 15);
  assert.equal(nudged.alert.left, d.exercises[0].rest_sec - 5);
});

test('treino inteiro pela notificação: passa de exercício em exercício até acabar', async () => {
  const planned = (await data()).exercises.reduce((n, e) => n + e.sets_max, 0);
  let between = 0;
  for (let i = 0; i < planned; i++) {
    await runLiveAction(db, 'serie');
    tick(30);
    await runLiveAction(db, 'descanso');
    tick(60);
    if ((await state()).header.startsWith('a seguir')) between++;
  }
  const d = await data();
  assert.equal(d.exercises.reduce((n, e) => n + e.sets.length, 0), planned);
  assert.equal(between, d.exercises.length - 1);
  const s = await state();
  assert.equal(s.title, 'Todas as séries feitas');
  assert.deepEqual(s.actions, []);
  assert.equal((await runLiveAction(db, 'serie'))?.alert, undefined);

  await finishWorkout(db, wid);
  assert.equal(await runLiveAction(db, 'serie'), null);
});
