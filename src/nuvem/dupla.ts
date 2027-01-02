/**
 * Treino junto no Firestore. Um documento só por dupla, duplas/{código}: quem chamou, quem
 * entrou, o treino e o andamento de cada um (`a` e `b`). Com tudo junto, cada série custa uma
 * gravação e uma leitura por celular, e as regras não precisam ler outro documento.
 */
import { deleteDoc, doc, getDoc, serverTimestamp, setDoc, Timestamp, updateDoc, type Firestore } from 'firebase/firestore/lite';

import { DUO_HOURS, type DuoPerson, type DuoProgress, type DuoSide } from '../domain/dupla.ts';
import { GroupError, isDenied, type Me } from './grupos.ts';

/** O andamento como está no servidor: `sent` é a hora do celular que mandou e `saved`, a do servidor. */
export type SentProgress = DuoProgress & { sent: number; saved: number };

export interface DuoRoom {
  code: string;
  host: DuoPerson;
  guest: DuoPerson | null;
  /** Nome curto do treino (A1). */
  treino: string;
  /** O treino, no código de domain/compartilhar.ts. */
  ficha: string;
  expires: number;
  /** Hora do servidor em que quem chamou tocou em começar. */
  started: number | null;
  a: SentProgress | null;
  b: SentProgress | null;
}

// o SDK completo (ao vivo) e o leve têm cada um a sua classe Timestamp
const ms = (v: unknown) => (v as { toMillis?: () => number } | null)?.toMillis?.() ?? 0;
const person = ({ uid, name, photo }: Me): DuoPerson => ({ uid, name, photo });

export function readRoom(code: string, v: Record<string, unknown>): DuoRoom {
  const progress = (p: unknown) => (p ? ({ ...(p as object), saved: ms((p as { saved: unknown }).saved) } as SentProgress) : null);
  return {
    code, host: v.host as DuoPerson, guest: (v.guest as DuoPerson | null) ?? null, treino: String(v.treino), ficha: String(v.ficha),
    expires: ms(v.expires), started: v.started ? ms(v.started) : null, a: progress(v.a), b: progress(v.b),
  };
}

const roomDoc = (fs: Firestore, code: string) => doc(fs, 'duplas', code);

export async function createRoom(fs: Firestore, me: Me, code: string, treino: string, ficha: string) {
  await setDoc(roomDoc(fs, code), {
    host: person(me), guest: null, treino, ficha, createdAt: serverTimestamp(),
    expires: Timestamp.fromMillis(Date.now() + DUO_HOURS * 3600_000), started: null, a: null, b: null,
  });
}

export async function fetchRoom(fs: Firestore, code: string): Promise<DuoRoom> {
  const gone = new GroupError('Esse convite não vale mais. Peça para a pessoa chamar de novo.');
  try {
    const d = await getDoc(roomDoc(fs, code));
    if (!d.exists()) throw gone;
    return readRoom(code, d.data());
  } catch (e) {
    throw isDenied(e) ? gone : e;
  }
}

export async function joinRoom(fs: Firestore, me: Me, code: string) {
  try {
    await updateDoc(roomDoc(fs, code), { guest: person(me) });
  } catch (e) {
    throw isDenied(e) ? new GroupError('Esse treino já começou ou já tem outra pessoa. Peça para chamar de novo.') : e;
  }
}

/** Quem entrou desiste antes de começar. */
export const leaveRoom = (fs: Firestore, code: string) => updateDoc(roomDoc(fs, code), { guest: null });

export const startRoom = (fs: Firestore, code: string) => updateDoc(roomDoc(fs, code), { started: serverTimestamp() });

/** Só quem chamou. */
export const closeRoom = (fs: Firestore, code: string) => deleteDoc(roomDoc(fs, code));

export const sendProgress = (fs: Firestore, code: string, side: DuoSide, p: DuoProgress, sent = Date.now()) =>
  updateDoc(roomDoc(fs, code), { [side]: { ...p, sent, saved: serverTimestamp() } });
