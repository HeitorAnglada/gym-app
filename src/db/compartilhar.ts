/** Lê uma ficha do banco para compartilhar e grava a ficha que chegou de outra pessoa. */
import type { SQLiteDatabase } from 'expo-sqlite';

import { CATALOG, DEFAULT_STEP, type Equipment, type ExerciseKind, type MuscleGroup } from '../data/catalog.ts';
import type { SharedExercise, SharedProgram } from '../domain/compartilhar.ts';
import { copyName } from '../domain/editing.ts';
import { newId, nowIso, transaction } from './index.ts';

type Db = SQLiteDatabase;
const alive = 'deleted_at IS NULL';

interface ExerciseRow {
  builtin_key: string | null;
  name: string;
  muscle_group: MuscleGroup;
  equipment: Equipment;
  kind: ExerciseKind;
}

const CATALOG_KEYS = new Set(CATALOG.map((c) => c.key));

const toShared = (e: ExerciseRow): SharedExercise =>
  e.builtin_key && CATALOG_KEYS.has(e.builtin_key)
    ? { key: e.builtin_key }
    : { name: e.name, muscle: e.muscle_group, equipment: e.equipment, kind: e.kind };

/** A ficha com treinos, exercícios e substitutos. Cargas e histórico ficam de fora. */
export async function readSharedProgram(db: Db, programId: string): Promise<SharedProgram> {
  const program = await db.getFirstAsync<{ name: string }>(`SELECT name FROM program WHERE id = ? AND ${alive}`, programId);
  if (!program) throw new Error('Ficha não encontrada.');
  const shared: SharedProgram = { name: program.name, routines: [] };
  const routines = await db.getAllAsync<{ id: string; code: string; name: string; suggested_weekday: number | null }>(
    `SELECT id, code, name, suggested_weekday FROM routine WHERE program_id = ? AND ${alive} ORDER BY sort`, programId,
  );
  for (const r of routines) {
    const slots = await db.getAllAsync<ExerciseRow & { id: string; sets_max: number; reps_min: number; reps_max: number; rest_sec: number; is_priority: number }>(
      `SELECT s.id, s.sets_max, s.reps_min, s.reps_max, s.rest_sec, s.is_priority, e.builtin_key, e.name, e.muscle_group, e.equipment, e.kind
       FROM slot s JOIN exercise e ON e.id = s.main_exercise_id WHERE s.routine_id = ? AND s.${alive} ORDER BY s.sort`, r.id,
    );
    const subs = await db.getAllAsync<ExerciseRow & { slot_id: string }>(
      `SELECT ss.slot_id, e.builtin_key, e.name, e.muscle_group, e.equipment, e.kind
       FROM slot_substitute ss JOIN slot s ON s.id = ss.slot_id JOIN exercise e ON e.id = ss.exercise_id
       WHERE s.routine_id = ? AND s.${alive} AND ss.${alive} ORDER BY ss.sort`, r.id,
    );
    shared.routines.push({
      code: r.code,
      name: r.name,
      weekday: r.suggested_weekday,
      slots: slots.map((s) => ({
        main: toShared(s),
        subs: subs.filter((x) => x.slot_id === s.id).map(toShared),
        sets: s.sets_max,
        repsMin: s.reps_min,
        repsMax: s.reps_max,
        restSec: s.rest_sec,
        priority: !!s.is_priority,
      })),
    });
  }
  return shared;
}

/** Acha aqui o exercício que veio de outra pessoa, ou cria. */
export async function exerciseFinder(tx: Db): Promise<(e: SharedExercise) => Promise<string>> {
  const now = nowIso();
  const exercises = await tx.getAllAsync<{ id: string; builtin_key: string | null; name: string }>(`SELECT id, builtin_key, name FROM exercise WHERE ${alive}`);
  return async (e) => {
    const found = 'key' in e ? exercises.find((x) => x.builtin_key === e.key) : exercises.find((x) => sameName(x.name, e.name));
    if (found) return found.id;
    // exercício novo do catálogo que este banco, criado por uma versão antiga, ainda não tem
    const fromCatalog = 'key' in e ? CATALOG.find((c) => c.key === e.key) : undefined;
    const data = 'key' in e ? fromCatalog : e;
    if (!data) throw new Error('Essa ficha usa um exercício que o seu kargo ainda não tem.');
    const row = { id: newId(), builtin_key: fromCatalog?.key ?? null, name: data.name };
    await tx.runAsync(
      `INSERT INTO exercise (id, created_at, updated_at, builtin_key, name, muscle_group, equipment, kind, step_kg) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      row.id, now, now, row.builtin_key, row.name, data.muscle, data.equipment, data.kind ?? 'carga', DEFAULT_STEP[data.equipment],
    );
    exercises.push(row);
    return row.id;
  };
}

/**
 * Grava a ficha recebida como uma ficha nova, sem mexer nas outras. Só entra em uso sozinha
 * quando não há nenhuma em uso. Exercício criado por quem mandou vira o que já existe aqui com
 * o mesmo nome; se não existe, é criado.
 */
export async function importSharedProgram(db: Db, shared: SharedProgram): Promise<string> {
  const programId = newId();
  const now = nowIso();
  await transaction(db, async (tx) => {
    const existing = await tx.getAllAsync<{ name: string; is_active: number }>(`SELECT name, is_active FROM program WHERE ${alive}`);
    const names = existing.map((p) => p.name);
    const taken = names.some((n) => sameName(n, shared.name));
    const sort = await tx.getFirstAsync<{ m: number | null }>(`SELECT MAX(sort) AS m FROM program`);
    await tx.runAsync(
      `INSERT INTO program (id, created_at, updated_at, name, is_active, start_routine_id, sort) VALUES (?, ?, ?, ?, ?, NULL, ?)`,
      programId, now, now, taken ? copyName(shared.name, names) : shared.name, existing.some((p) => p.is_active) ? 0 : 1, (sort?.m ?? 0) + 1,
    );

    const exerciseId = await exerciseFinder(tx);

    for (const [ri, r] of shared.routines.entries()) {
      const routineId = newId();
      await tx.runAsync(
        `INSERT INTO routine (id, created_at, updated_at, program_id, code, name, suggested_weekday, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        routineId, now, now, programId, r.code, r.name, r.weekday, ri,
      );
      for (const [si, s] of r.slots.entries()) {
        const slotId = newId();
        await tx.runAsync(
          `INSERT INTO slot (id, created_at, updated_at, routine_id, sort, main_exercise_id, sets_min, sets_max, reps_min, reps_max, rest_sec, is_priority, initial_load)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
          slotId, now, now, routineId, si, await exerciseId(s.main), s.sets, s.sets, s.repsMin, s.repsMax, s.restSec, s.priority ? 1 : 0,
        );
        for (const [k, sub] of s.subs.entries()) {
          await tx.runAsync(
            `INSERT INTO slot_substitute (id, created_at, updated_at, slot_id, exercise_id, sort, initial_load) VALUES (?, ?, ?, ?, ?, ?, NULL)`,
            newId(), now, now, slotId, await exerciseId(sub), k,
          );
        }
      }
    }
  });
  return programId;
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
