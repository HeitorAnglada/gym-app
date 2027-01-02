/** Notificação do treino com tempo e botões (módulo nativo modules/kargo-treino, só Android). */
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

import { liveState, runLiveAction, type LiveAction } from '../db/aoVivo.ts';
import { DATABASE_NAME } from '../db/index.ts';
import { getSettings } from '../db/settings.ts';
import { loadWorkout, type WorkoutData } from '../db/workout.ts';
import { sendToFriend } from '../nuvem/agora.ts';
import { cancelRestEnd, scheduleRestEnd, setupAlerts, showOngoing } from './alerts.ts';
import { liveNative, liveOrder } from './aoVivoNative.ts';

export const LIVE_TASK = 'kargo-treino';

const listeners = new Set<() => void>();

/** Avisa a tela de treino, se estiver aberta, que um botão da notificação mudou o treino. */
export function onLiveAction(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Deixa a notificação igual ao treino. Chamar depois de cada mudança. Nunca lança erro. */
export async function syncLive(db: SQLiteDatabase, data: WorkoutData): Promise<void> {
  if (data.workout.status !== 'aberto') return;
  try {
    if (!liveNative) {
      if (data.workout.routine_code) await showOngoing(`Treino ${data.workout.routine_code} em andamento`, 'Toque para voltar ao treino');
      return;
    }
    const order = ++liveOrder.last;
    const { autoFinishHours } = await getSettings(db);
    const state = await liveState(db, data, autoFinishHours);
    if (order === liveOrder.last) await liveNative.show(JSON.stringify(state));
  } catch {
    // a notificação é um extra: o treino segue sem ela
  }
}

let connection: Promise<SQLiteDatabase> | null = null;
let queue: Promise<void> = Promise.resolve();
let sending: Promise<void> = Promise.resolve();

/** Um botão por vez, na ordem dos toques. */
export function handleLiveAction(action: LiveAction): Promise<void> {
  queue = queue.then(() => run(action)).catch(() => {});
  // com o app fechado, o Android encerra a tarefa quando ela termina: espera o envio ao amigo
  return queue.then(() => sending);
}

async function run(action: LiveAction) {
  connection ??= openDatabaseAsync(DATABASE_NAME);
  const db = await connection.catch((e) => {
    connection = null;
    throw e;
  });
  const result = await runLiveAction(db, action);
  if (!result) {
    await liveNative?.hide();
    return;
  }
  // a notificação primeiro, para o toque responder na hora
  const data = await loadWorkout(db, result.workoutId);
  if (data) {
    await syncLive(db, data);
    sending = sendToFriend(db, data);
  }
  listeners.forEach((l) => l());
  const { alert } = result;
  if (alert === null) await cancelRestEnd();
  else if (alert) {
    const { sound, vibrate } = await getSettings(db);
    if (sound || vibrate) {
      await setupAlerts();
      await scheduleRestEnd(alert.left, alert.target, alert.nextName, { sound, vibrate });
    }
  }
}
