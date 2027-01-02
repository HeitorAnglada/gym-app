/** A dupla durante o treino: manda as minhas séries e recebe as do amigo, sem ninguém esperar. */
import type { SQLiteDatabase } from 'expo-sqlite';
import { getFirestore } from 'firebase/firestore';

import { duoOf, getDuo, myProgress, patchDuo, saveDuo, type Duo } from '../db/dupla.ts';
import type { WorkoutData } from '../db/workout.ts';
import { duoSignature, type DuoProgress } from '../domain/dupla.ts';
import { cloud, cloudApp, currentMe } from './conta.ts';
import { closeRoom, sendProgress, type DuoRoom, type SentProgress } from './dupla.ts';
import { watchRoom } from './escuta.ts';
import { isDenied } from './grupos.ts';

const RETRY_MS = 20_000;
/** Internet de academia pode prender o pedido: desiste e tenta de novo com o mais novo. */
const TIMEOUT_MS = 12_000;

// ---------- mandar ----------

let waiting: { db: SQLiteDatabase; duo: Duo; progress: DuoProgress } | null = null;
let sending: Promise<void> | null = null;

const timeout = () => new Promise<never>((_, reject) => setTimeout(() => reject(new Error('sem resposta')), TIMEOUT_MS));

async function drain() {
  while (waiting) {
    const item = waiting;
    waiting = null;
    const signature = duoSignature(item.progress);
    // de novo do banco: um envio que acabou agora pode ter mandado isto mesmo
    if (((await getDuo(item.db)) ?? item.duo).sent === signature) continue;
    try {
      await currentMe(); // com o app recém-aberto, espera a conta carregar
      await Promise.race([sendProgress(cloud, item.duo.code, item.duo.side, item.progress), timeout()]);
      await patchDuo(item.db, item.duo.code, { sent: signature });
    } catch (e) {
      if (isDenied(e)) continue; // a dupla acabou
      waiting ??= item;
      return;
    }
  }
}

/** Manda o que ficou parado por falta de internet. */
export function flush(): Promise<void> {
  sending ??= drain().finally(() => {
    sending = null;
  });
  return sending;
}

/** Chamar depois de cada mudança no treino: só vira gravação quando uma série terminou ou o treino acabou. */
export async function publish(db: SQLiteDatabase, data: WorkoutData): Promise<void> {
  const duo = await duoOf(db, data.workout.id);
  if (!duo) return;
  const progress = await myProgress(db, data, duo.cheer);
  // antes da primeira série não há o que contar
  if (!progress.sets && !progress.end && !duo.sent) return;
  waiting = { db, duo, progress };
  await flush();
}

/** Cancelou o treino ou parou de treinar junto: avisa o amigo e esquece a dupla. */
export async function leave(db: SQLiteDatabase, workoutId: string): Promise<void> {
  const duo = await duoOf(db, workoutId);
  if (!duo) return;
  await saveDuo(db, null);
  waiting = { db, duo, progress: { sets: 0, last: null, next: null, end: { how: 'saiu', exercises: 0, minutes: 0, records: [] }, cheer: false } };
  await flush();
}

/** Encerra a dupla guardada. Quem chamou apaga o documento; sem internet, fica para a próxima. */
export async function closeOld(db: SQLiteDatabase): Promise<void> {
  const duo = await getDuo(db);
  if (!duo) return;
  const me = await currentMe();
  if (duo.side === 'a' && me?.uid === duo.uid) await closeRoom(cloud, duo.code);
  await saveDuo(db, null);
}

// ---------- receber ----------

/** Passa as horas do amigo para o relógio deste celular. */
function toMyClock(p: SentProgress, skew: number): DuoProgress {
  const { sent: sentAt, saved, ...rest } = p;
  return { ...rest, last: rest.last && { ...rest.last, at: rest.last.at + (saved - sentAt) - skew } };
}

export const openRoom = (code: string, change: (room: DuoRoom | null, offline: boolean) => void, fail: (e: unknown) => void) =>
  watchRoom(getFirestore(cloudApp), code, change, fail);

export interface DuoNews {
  duo: Duo;
  offline: boolean;
}

/** Escuta o amigo enquanto a tela está aberta e guarda o último andamento. Devolve como parar. */
export function follow(db: SQLiteDatabase, start: Duo, news: (n: DuoNews) => void): () => void {
  let on = true;
  let stop = () => {};
  let seen = '';
  const listen = async () => {
    await currentMe();
    if (!on) return;
    stop = openRoom(
      start.code,
      async (room, offline) => {
        const theirs = room?.[start.side === 'a' ? 'b' : 'a'];
        const fresh = theirs ? duoSignature(theirs) : seen;
        // as minhas próprias gravações também chegam aqui
        const duo = theirs && fresh !== seen ? await patchDuo(db, start.code, { theirs: toMyClock(theirs, start.skew) }) : await getDuo(db);
        seen = fresh;
        if (on && duo?.code === start.code) news({ duo, offline });
      },
      (e) => {
        stop();
        stop = () => {};
        if (on && !isDenied(e)) setTimeout(() => on && listen(), RETRY_MS);
      },
    );
  };
  listen().catch(() => {});
  const retry = setInterval(() => waiting && flush(), RETRY_MS);
  return () => {
    on = false;
    stop();
    clearInterval(retry);
  };
}
