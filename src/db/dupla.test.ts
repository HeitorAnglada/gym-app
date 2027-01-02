import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, test } from 'node:test';

import type { SQLiteDatabase } from 'expo-sqlite';

import { HEITOR_PROGRAM } from '../data/heitor.ts';
import { decodeProgram } from '../domain/compartilhar.ts';
import { openTestDatabase } from '../test/sqlite.ts';
import { liveState } from './aoVivo.ts';
import { backupFromPlan } from './backup.ts';
import { importSharedProgram, readSharedProgram } from './compartilhar.ts';
import { encodeRoutine, friendLine, getDuo, myProgress, patchDuo, saveDuo, startSharedRoutine, type Duo } from './dupla.ts';
import { importBackup, initDatabase } from './index.ts';
import { getNextRoutine, listPrograms, listRoutines } from './queries.ts';
import { endSet, startSet } from './treino.ts';
import { finishWorkout, loadWorkout, logSet, startWorkout } from './workout.ts';

/** Quem chama tem a ficha do Heitor; quem entra acabou de instalar o app. */
let host: SQLiteDatabase;
let guest: SQLiteDatabase;
let cleanups: (() => void)[];

beforeEach(async () => {
  const [a, b] = [openTestDatabase(), openTestDatabase()];
  cleanups = [a.cleanup, b.cleanup];
  [host, guest] = [a.db, b.db];
  await initDatabase(host);
  await initDatabase(guest);
  await importBackup(host, backupFromPlan(HEITOR_PROGRAM, randomUUID, '2026-11-20T00:00:00.000Z'));
});
afterEach(() => cleanups.forEach((c) => c()));

async function invite() {
  const [p] = await listPrograms(host);
  const routines = await listRoutines(host, p.id);
  const sent = await encodeRoutine(host, p.id, routines[1].id);
  return { programId: p.id, routineId: routines[1].id, code: sent.code, routine: decodeProgram(sent.ficha).routines[0] };
}
const load = async (db: SQLiteDatabase, id: string) => (await loadWorkout(db, id))!;
async function oneSet(db: SQLiteDatabase, id: string) {
  await startSet(db, await load(db, id));
  await endSet(db, await load(db, id));
}

test('o mesmo treino começa nos dois; para quem não tem a ficha, é avulso e com a própria carga', async () => {
  const { routine, routineId, code } = await invite();
  assert.equal(code, 'B');
  // o amigo já fez o primeiro exercício antes, num treino avulso
  const before = await startSharedRoutine(guest, routine);
  const first = (await load(guest, before)).exercises[0];
  await logSet(guest, first.id, 0, { load: 17.5, reps: first.reps_min }, null, new Date().toISOString(), null, false);
  await finishWorkout(guest, before);

  const mine = await load(host, await startWorkout(host, routineId, false));
  const his = await load(guest, await startSharedRoutine(guest, routine));
  assert.deepEqual(his.exercises.map((e) => [e.builtin_key, e.sets_max, e.reps_min, e.reps_max, e.rest_sec]), mine.exercises.map((e) => [e.builtin_key, e.sets_max, e.reps_min, e.reps_max, e.rest_sec]));
  assert.equal(his.exercises[0].next_load, 17.5);
  assert.equal(his.workout.routine_id, null);
  assert.equal((await listPrograms(guest)).length, 0, 'nenhuma ficha é criada');
});

test('quem já tem a ficha faz o treino dela, e a sequência anda', async () => {
  const { programId, routine } = await invite();
  const copy = await importSharedProgram(guest, await readSharedProgram(host, programId));
  const w = await load(guest, await startSharedRoutine(guest, routine));
  assert.equal(w.workout.program_id, copy);
  assert.equal(w.workout.routine_code, 'B');
  await logSet(guest, w.exercises[0].id, 0, { load: 20, reps: 8 }, null, new Date().toISOString(), null, false);
  await finishWorkout(guest, w.workout.id);
  assert.equal((await getNextRoutine(guest))?.routine?.code, 'A2');
});

test('o andamento vai sem cargas, e a notificação mostra o amigo', async () => {
  const { routine, routineId } = await invite();
  const a = await startWorkout(host, routineId, false);
  const b = await startSharedRoutine(guest, routine);
  const empty = await myProgress(guest, await load(guest, b), false);
  assert.deepEqual([empty.sets, empty.last, empty.end], [0, null, null]);
  await oneSet(guest, b);
  const theirs = await myProgress(guest, await load(guest, b), false);
  assert.equal(theirs.last?.n, 1);
  assert.equal(JSON.stringify(theirs).includes('load'), false);

  assert.equal((await liveState(host, await load(host, a), 3)).friend, null);
  const duo: Duo = { code: 'X', uid: 'h', side: 'a', friend: { uid: 'c', name: 'Caio T.', photo: null }, workoutId: a, startedAt: Date.now(), skew: 0, cheer: false, sent: '', theirs: null };
  await saveDuo(host, duo);
  // as duas mudanças ao mesmo tempo: nenhuma se perde
  await Promise.all([patchDuo(host, 'X', { theirs }), patchDuo(host, 'X', { sent: 'ok' })]);
  const saved = (await getDuo(host))!;
  assert.deepEqual([saved.sent, saved.theirs?.sets], ['ok', 1]);
  assert.equal(friendLine(saved, await load(host, a), Date.now()).myTurn, true);
  const live = await liveState(host, await load(host, a), 3);
  assert.match(live.header, /^série 1 de \d · Caio 1\/\d, sua vez$/);
  assert.match(live.friend!, /^Caio 1\//);

  await finishWorkout(guest, b);
  const done = await myProgress(guest, await load(guest, b), false);
  assert.deepEqual([done.end?.how, done.end?.exercises, done.next], ['fim', 1, null]);
});
