/** Dados do resumo do Histórico: todos os treinos finalizados e as séries deles. */
import type { SQLiteDatabase } from 'expo-sqlite';

import { DEFAULT_WEEK_GOAL, type ResumoSet, type ResumoWorkout } from '../domain/resumo.ts';
import { plannedSets } from '../domain/session.ts';

const alive = 'deleted_at IS NULL';

export interface ResumoData {
  workouts: ResumoWorkout[];
  sets: ResumoSet[];
  /** Treinos da ficha em uso (a meta da semana). */
  weekGoal: number;
}

/** Quantos treinos tem a ficha em uso. */
export async function loadWeekGoal(db: SQLiteDatabase): Promise<number> {
  const goal = await db.getFirstAsync<{ n: number }>(`
    SELECT COUNT(*) AS n FROM routine r JOIN program p ON p.id = r.program_id
    WHERE p.is_active = 1 AND p.${alive} AND r.${alive}`);
  return goal?.n || DEFAULT_WEEK_GOAL;
}

export async function loadResumo(db: SQLiteDatabase): Promise<ResumoData> {
  const ws = await db.getAllAsync<{ id: string; code: string | null; started_at: string; ended_at: string | null }>(`
    SELECT w.id, r.code, w.started_at, w.ended_at
    FROM workout w LEFT JOIN routine r ON r.id = w.routine_id
    WHERE w.status = 'finalizado' AND w.${alive}
    ORDER BY w.started_at`);

  const wes = await db.getAllAsync<{ workout_id: string; sets_min: number | null; sets_max: number | null; sets_adjust: number; status: string; done: number }>(`
    SELECT we.workout_id, we.sets_min, we.sets_max, we.sets_adjust, we.status,
      (SELECT COUNT(*) FROM set_log sl WHERE sl.workout_exercise_id = we.id AND sl.${alive}) AS done
    FROM workout_exercise we JOIN workout w ON w.id = we.workout_id
    WHERE we.${alive} AND w.status = 'finalizado' AND w.${alive}`);

  const sets = await db.getAllAsync<ResumoSet>(`
    SELECT w.id AS workout_id, w.started_at, e.id AS exercise_id, e.name, e.muscle_group AS muscle, sl.load, sl.reps
    FROM set_log sl
      JOIN workout_exercise we ON we.id = sl.workout_exercise_id
      JOIN workout w ON w.id = we.workout_id
      JOIN exercise e ON e.id = we.exercise_id
    WHERE sl.${alive} AND we.${alive} AND w.status = 'finalizado' AND w.${alive}
    ORDER BY w.started_at, we.sort, sl.idx`);

  const planned = new Map<string, { planned: number; done: number }>();
  for (const we of wes) {
    const p = planned.get(we.workout_id) ?? { planned: 0, done: 0 };
    // Extra sem ficha conta o que foi feito; o resto, o previsto (pulado conta como não feito).
    const max = we.sets_max != null ? plannedSets(we.sets_min ?? we.sets_max, we.sets_max, we.sets_adjust).max : we.done;
    p.planned += Math.max(max, we.done);
    p.done += we.done;
    planned.set(we.workout_id, p);
  }

  return {
    workouts: ws.map((w) => ({ ...w, planned: planned.get(w.id)?.planned ?? 0, done: planned.get(w.id)?.done ?? 0 })),
    sets,
    weekGoal: await loadWeekGoal(db),
  };
}
