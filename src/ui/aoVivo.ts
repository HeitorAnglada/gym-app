/** Notificação do treino com tempo e botões (módulo nativo modules/kargo-treino, só Android). */
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

import { liveState, runLiveAction, type LiveAction, type LiveValues } from '../db/aoVivo.ts';
import { DATABASE_NAME } from '../db/index.ts';
import { getSettings } from '../db/settings.ts';
import { loadWorkout, type WorkoutData } from '../db/workout.ts';
import { sendToFriend } from '../nuvem/agora.ts';
import { cancelRestEnd, restChannel, scheduleRestEnd, setupAlerts, showOngoing } from './alerts.ts';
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
    const { autoFinishHours, watch, sound, vibrate } = await getSettings(db);
    // o aviso do relógio usa os canais criados aqui
    if (watch) await setupAlerts();
    const state = await liveState(db, data, autoFinishHours);
    state.watch = watch ? { alertChannel: sound || vibrate ? restChannel(sound, vibrate) : null } : null;
    if (order === liveOrder.last) await liveNative.show(JSON.stringify(state));
  } catch {
    // a notificação é um extra: o treino segue sem ela
  }
}

let connection: Promise<SQLiteDatabase> | null = null;
let queue: Promise<void> = Promise.resolve();
let sending: Promise<void> = Promise.resolve();

/** Um botão por vez, na ordem dos toques. `data`: LiveValues em JSON, só na ação "valores". */
export function handleLiveAction(action: LiveAction, data?: string): Promise<void> {
  queue = queue.then(() => run(action, data ? (JSON.parse(data) as LiveValues) : undefined)).catch(() => {});
  // com o app fechado, o Android encerra a tarefa quando ela termina: espera o envio ao amigo
  return queue.then(() => sending);
}

async function run(action: LiveAction, values?: LiveValues) {
  connection ??= openDatabaseAsync(DATABASE_NAME);
  const db = await connection.catch((e) => {
    connection = null;
    throw e;
  });
  const result = await runLiveAction(db, action, values);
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
    const { sound, vibrate, watch } = await getSettings(db);
    if (sound || vibrate) {
      await setupAlerts();
      await scheduleRestEnd(alert.left, alert.target, alert.nextName, { sound, vibrate, watch });
    }
  }
}
