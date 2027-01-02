import type { SQLiteDatabase } from 'expo-sqlite';

import { duoOf, getDuo } from '../db/dupla.ts';
import { hasGroups } from '../db/grupos.ts';
import type { WorkoutData } from '../db/workout.ts';
import { DUO_STALE_HOURS } from '../domain/dupla.ts';

/**
 * Sincroniza sem ninguém esperar. Quem não participa de grupo nem chega a carregar o Firebase,
 * e uma falha (sem internet, por exemplo) fica para a próxima vez.
 */
export async function syncInBackground(db: SQLiteDatabase) {
  try {
    if (!(await hasGroups(db))) return;
    const [{ cloud, currentMe }, { syncGroups }] = await Promise.all([import('./conta.ts'), import('./sync.ts')]);
    const me = await currentMe();
    if (me) await syncGroups(db, cloud, me);
  } catch {
    // tenta de novo na próxima abertura do app
  }
}

/** A dupla só carrega o Firebase para quem está treinando junto. Nunca lança erro. */
const withDuo = async (db: SQLiteDatabase, workoutId: string, run: (live: typeof import('./duplaAoVivo.ts')) => Promise<void>) => {
  try {
    if (await duoOf(db, workoutId)) await run(await import('./duplaAoVivo.ts'));
  } catch {
    // o treino segue sem a dupla
  }
};

/** Mostra ao amigo a série que acabou. */
export const sendToFriend = (db: SQLiteDatabase, data: WorkoutData) => withDuo(db, data.workout.id, (live) => live.publish(db, data));

/** O treino foi cancelado, ou a pessoa parou de treinar junto. */
export const leaveFriend = (db: SQLiteDatabase, workoutId: string) => withDuo(db, workoutId, (live) => live.leave(db, workoutId));

/** Dupla de um treino antigo: some do servidor. */
export async function dropOldDuo(db: SQLiteDatabase) {
  try {
    const duo = await getDuo(db);
    if (duo && Date.now() - duo.startedAt > DUO_STALE_HOURS * 3600_000) await (await import('./duplaAoVivo.ts')).closeOld(db);
  } catch {
    // tenta de novo na próxima abertura do app
  }
}
