import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, test } from 'node:test';

import type { SQLiteDatabase } from 'expo-sqlite';

import { HEITOR_PROGRAM } from '../data/heitor.ts';
import { decodeProgram, encodeProgram } from '../domain/compartilhar.ts';
import { openTestDatabase } from '../test/sqlite.ts';
import { backupFromPlan } from './backup.ts';
import { importSharedProgram, readSharedProgram } from './compartilhar.ts';
import { addSubstitute, createExercise, listSlots } from './editing.ts';
import { importBackup, initDatabase } from './index.ts';
import { listPrograms, listRoutines } from './queries.ts';

/** Dois celulares: o de quem manda (com a ficha do Heitor) e o de quem recebe (app recém-instalado). */
let sender: SQLiteDatabase;
let receiver: SQLiteDatabase;
let cleanups: (() => void)[];

beforeEach(async () => {
  const a = openTestDatabase();
  const b = openTestDatabase();
  cleanups = [a.cleanup, b.cleanup];
  sender = a.db;
  receiver = b.db;
  await initDatabase(sender);
  await initDatabase(receiver);
  await importBackup(sender, backupFromPlan(HEITOR_PROGRAM, randomUUID, '2026-11-20T00:00:00.000Z'));
});
afterEach(() => cleanups.forEach((c) => c()));

const send = async () => encodeProgram(await readSharedProgram(sender, (await listPrograms(sender))[0].id));
const count = async (db: SQLiteDatabase, sql: string) => (await db.getFirstAsync<{ n: number }>(`SELECT COUNT(*) AS n FROM ${sql}`))!.n;

test('a ficha chega igual no outro celular, sem as cargas', async () => {
  const code = await send();
  const id = await importSharedProgram(receiver, decodeProgram(code));
  const [p] = await listPrograms(receiver);
  assert.equal(p.id, id);
  assert.equal(p.name, HEITOR_PROGRAM.name);
  assert.equal(p.is_active, 1); // não havia nenhuma em uso
  assert.deepEqual((await listRoutines(receiver, id)).map((r) => [r.code, r.slots]), [['A1', 8], ['B', 6], ['A2', 8]]);
  assert.equal(encodeProgram(await readSharedProgram(receiver, id)), code);
  assert.equal(await count(receiver, 'slot WHERE initial_load IS NOT NULL'), 0);
  assert.equal(await count(receiver, 'slot_substitute WHERE initial_load IS NOT NULL'), 0);
});

test('importar de novo cria outra ficha, sem trocar a que está em uso', async () => {
  const shared = decodeProgram(await send());
  const first = await importSharedProgram(receiver, shared);
  await importSharedProgram(receiver, shared);
  const programs = await listPrograms(receiver);
  assert.deepEqual(programs.map((p) => p.name).sort(), [HEITOR_PROGRAM.name, `${HEITOR_PROGRAM.name} (cópia)`]);
  assert.deepEqual(programs.filter((p) => p.is_active).map((p) => p.id), [first]);
});

test('exercício criado por quem mandou é criado uma vez, ou usa o de mesmo nome', async () => {
  const [p] = await listPrograms(sender);
  const [r] = await listRoutines(sender, p.id);
  const slots = await listSlots(sender, r.id);
  const hammer = await createExercise(sender, 'Remada hammer', 'costas', 'maquina');
  const other = await createExercise(sender, 'Puxada da academia', 'costas', 'polia');
  await addSubstitute(sender, slots[0].id, hammer);
  await addSubstitute(sender, slots[1].id, hammer);
  await addSubstitute(sender, slots[1].id, other);
  await createExercise(receiver, 'puxada da academia', 'costas', 'polia');

  const before = await count(receiver, 'exercise');
  await importSharedProgram(receiver, decodeProgram(await send()));
  assert.equal(await count(receiver, 'exercise'), before + 1);
  assert.equal(await count(receiver, `slot_substitute ss JOIN exercise e ON e.id = ss.exercise_id WHERE e.name = 'Remada hammer'`), 2);
});

test('exercício do catálogo que falta no banco antigo é criado', async () => {
  await receiver.runAsync(`DELETE FROM exercise WHERE builtin_key = 'supino-reto-barra'`);
  const slot = { main: { key: 'supino-reto-barra' }, subs: [], sets: 3, repsMin: 8, repsMax: 12, restSec: 90, priority: false };
  await importSharedProgram(receiver, { name: 'X', routines: [{ code: 'A', name: '', weekday: null, slots: [slot] }] });
  assert.equal(await count(receiver, `exercise WHERE builtin_key = 'supino-reto-barra'`), 1);
});
