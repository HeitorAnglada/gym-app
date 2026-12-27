/** O que vai para os widgets da tela inicial. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, test } from 'node:test';

import type { SQLiteDatabase } from 'expo-sqlite';

import { HEITOR_PROGRAM } from '../data/heitor.ts';
import { openTestDatabase } from '../test/sqlite.ts';
import { backupFromPlan } from './backup.ts';
import { importBackup, initDatabase, nowIso } from './index.ts';
import { widgetState } from './widgets.ts';
import { deleteWorkout } from './workout.ts';

const NOW = new Date(2026, 11, 26, 21, 0); // sábado
let db: SQLiteDatabase;
let cleanup: () => void;

beforeEach(async () => {
  ({ db, cleanup } = openTestDatabase());
  await initDatabase(db);
  await importBackup(db, backupFromPlan(HEITOR_PROGRAM, randomUUID, '2026-11-20T00:00:00.000Z'));
});
afterEach(() => cleanup());

async function workout(code: string | null, at: Date, status = 'finalizado') {
  const id = randomUUID();
  await db.runAsync(
    `INSERT INTO workout (id, created_at, updated_at, routine_id, started_at, status)
     VALUES (?, ?, ?, (SELECT id FROM routine WHERE code = ?), ?, ?)`,
    id, nowIso(), nowIso(), code, at.toISOString(), status,
  );
  return id;
}

test('sem treinos, manda só a meta da ficha em uso', async () => {
  assert.deepEqual(await widgetState(db, NOW), { days: {}, weekGoal: 3 });
});

test('marca o dia no fuso do aparelho, com a letra do último treino', async () => {
  await workout('A1', new Date(2026, 11, 1, 0, 5));
  await workout('A1', new Date(2026, 11, 22, 7, 0));
  await workout('B', new Date(2026, 11, 22, 19, 0));
  await workout(null, new Date(2026, 11, 26, 23, 50));
  assert.deepEqual((await widgetState(db, NOW)).days, {
    '2026-12-26': { code: null, count: 1 },
    '2026-12-22': { code: 'B', count: 2 },
    '2026-12-01': { code: 'A1', count: 1 },
  });
});

test('treino aberto, descartado ou de antes da semana do dia 1 não aparece', async () => {
  await workout('A1', new Date(2026, 11, 26, 20, 0), 'aberto');
  await deleteWorkout(db, await workout('B', new Date(2026, 11, 25, 20, 0)));
  await workout('A2', new Date(2026, 10, 29, 20, 0)); // domingo
  await workout('A2', new Date(2026, 10, 30, 20, 0)); // segunda da semana do dia 1
  assert.deepEqual(Object.keys((await widgetState(db, NOW)).days), ['2026-11-30']);
});
