/** Treino junto no celular: com quem é, e o mesmo treino começando nos dois. */
import type { SQLiteDatabase } from 'expo-sqlite';

import { encodeProgram, type SharedRoutine } from '../domain/compartilhar.ts';
import { duoLine, type DuoLine, type DuoMine, type DuoPerson, type DuoProgress, type DuoSide } from '../domain/dupla.ts';
import { memberEvents } from '../domain/grupos.ts';
import { plannedSets } from '../domain/session.ts';
import { exerciseFinder, readSharedProgram } from './compartilhar.ts';
import { getShare, readJson, writeJson } from './grupos.ts';
import { transaction } from './index.ts';
import { listPrograms, listRoutines } from './queries.ts';
import { loadResumo } from './resumo.ts';
import { currentExercise } from './treino.ts';
import { createWorkout, getOpenWorkout, startWorkout, type StartSlot, type WorkoutData, type WorkoutExerciseRow } from './workout.ts';

type Db = SQLiteDatabase;

export interface Duo {
  code: string;
  uid: string;
  side: DuoSide;
  friend: DuoPerson;
  workoutId: string;
  startedAt: number;
  /** Hora do servidor menos a deste celular, em ms: os dois relógios podem não bater. */
  skew: number;
  cheer: boolean;
  /** Assinatura do último andamento que mandei, para não gravar a mesma coisa de novo. */
  sent: string;
  /** O último que chegou do amigo, já na hora deste celular. */
  theirs: DuoProgress | null;
}

const KEY = 'dupla';

export const getDuo = (db: Db) => readJson<Duo>(db, KEY);

/** Uma mudança por vez: a série que chega e a que sai mexem no mesmo registro. */
let queue: Promise<unknown> = Promise.resolve();
function inLine<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
}

export const saveDuo = (db: Db, duo: Duo | null) => inLine(() => writeJson(db, KEY, duo));

/** A dupla deste treino, ou null. */
export async function duoOf(db: Db, workoutId: string): Promise<Duo | null> {
  const duo = await getDuo(db);
  return duo?.workoutId === workoutId ? duo : null;
}

/** Muda a dupla guardada, se ainda for a mesma. */
export function patchDuo(db: Db, code: string, change: Partial<Duo>): Promise<Duo | null> {
  return inLine(async () => {
    const duo = await getDuo(db);
    if (duo?.code !== code) return null;
    const next = { ...duo, ...change };
    await writeJson(db, KEY, next);
    return next;
  });
}

// ---------- começar ----------

/** Um treino da ficha em código, para o outro celular. */
export async function encodeRoutine(db: Db, programId: string, routineId: string): Promise<{ code: string; ficha: string }> {
  const program = await readSharedProgram(db, programId);
  const index = (await listRoutines(db, programId)).findIndex((r) => r.id === routineId);
  const routine = program.routines[index];
  if (!routine) throw new Error('Treino não encontrado.');
  return { code: routine.code, ficha: encodeProgram({ name: program.name, routines: [routine] }) };
}

const sameExercises = (a: SharedRoutine, b: SharedRoutine) => JSON.stringify(a.slots.map((s) => s.main)) === JSON.stringify(b.slots.map((s) => s.main));

/** O treino recebido já existe aqui (a ficha foi compartilhada antes)? A ficha em uso vem primeiro. */
async function findRoutine(db: Db, routine: SharedRoutine): Promise<string | null> {
  const programs = (await listPrograms(db)).sort((a, b) => b.is_active - a.is_active);
  for (const p of programs) {
    const index = (await readSharedProgram(db, p.id)).routines.findIndex((r) => sameExercises(r, routine));
    if (index >= 0) return (await listRoutines(db, p.id))[index].id;
  }
  return null;
}

/**
 * Começa o treino que veio de quem chamou. Se a pessoa tem o mesmo treino, é o dela que começa
 * (conta na sequência e leva os substitutos); senão o treino é avulso e as fichas não mudam.
 */
export async function startSharedRoutine(db: Db, routine: SharedRoutine): Promise<string> {
  const open = await getOpenWorkout(db);
  if (open) return open.id;
  const mine = await findRoutine(db, routine);
  if (mine) return startWorkout(db, mine, false);
  const slots: StartSlot[] = [];
  await transaction(db, async (tx) => {
    const exerciseId = await exerciseFinder(tx);
    for (const s of routine.slots) {
      slots.push({
        slot_id: null, exercise_id: await exerciseId(s.main), sets_min: s.sets, sets_max: s.sets,
        reps_min: s.repsMin, reps_max: s.repsMax, rest_sec: s.restSec, initial_load: null,
      });
    }
  });
  return createWorkout(db, { programId: null, routineId: null, priorityOnly: false }, slots);
}

// ---------- durante ----------

const exerciseKey = (e: WorkoutExerciseRow) => (e.builtin_key ?? `nome:${e.name.trim().toLowerCase()}`).slice(0, 70);
const label = (e: WorkoutExerciseRow) => e.name.trim().slice(0, 60);

function lastSet(data: WorkoutData) {
  let best: { e: WorkoutExerciseRow; at: number } | null = null;
  for (const e of data.exercises) {
    for (const s of e.sets) {
      const at = s.set_ended_at ? new Date(s.set_ended_at).getTime() : 0;
      if (!best || at > best.at) best = { e, at };
    }
  }
  return best;
}

/** O que o amigo vê do meu treino. */
export async function myProgress(db: Db, data: WorkoutData, cheer: boolean): Promise<DuoProgress> {
  const last = lastSet(data);
  const sets = data.exercises.reduce((n, e) => n + e.sets.length, 0);
  const progress: DuoProgress = {
    sets,
    last: last && {
      key: exerciseKey(last.e), name: label(last.e), n: last.e.sets.length, at: last.at,
      of: Math.max(last.e.sets.length, plannedSets(last.e.sets_min, last.e.sets_max, last.e.sets_adjust).max),
    },
    next: null,
    end: null,
    cheer,
  };
  if (data.workout.status === 'aberto') {
    const current = currentExercise(data);
    return { ...progress, next: current && label(current) };
  }
  const event = memberEvents(await loadResumo(db), 0, new Date(), await getShare(db)).find((e) => e.workoutId === data.workout.id);
  return { ...progress, end: { how: 'fim', exercises: event?.exercises ?? 0, minutes: event?.minutes ?? 0, records: event?.records ?? [] } };
}

function mine(data: WorkoutData): DuoMine {
  const current = currentExercise(data);
  const last = lastSet(data);
  return { key: current && exerciseKey(current), inSet: data.workout.phase === 'serie', lastAt: last?.at ?? null, lastKey: last && exerciseKey(last.e) };
}

export const friendLine = (duo: Duo, data: WorkoutData, now: number): DuoLine => duoLine(duo.friend.name, duo.theirs, mine(data), now);
