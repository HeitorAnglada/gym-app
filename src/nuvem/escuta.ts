/**
 * O único lugar que usa o Firestore completo: só ele avisa na hora em que o documento muda, sem
 * ficar perguntando ao servidor. As gravações continuam no leve.
 */
import { doc, onSnapshot, type Firestore } from 'firebase/firestore';

import { readRoom, type DuoRoom } from './dupla.ts';

/**
 * `change`: a dupla mudou ou a conexão caiu/voltou. null = acabou; null sem conexão = ainda não sabe. `fail`: a escuta parou e
 * precisa ser refeita. Devolve como parar.
 */
export function watchRoom(fs: Firestore, code: string, change: (room: DuoRoom | null, offline: boolean) => void, fail: (e: unknown) => void): () => void {
  return onSnapshot(
    doc(fs, 'duplas', code),
    { includeMetadataChanges: true },
    (d) => {
      change(d.exists() ? readRoom(code, d.data()) : null, d.metadata.fromCache);
    },
    fail,
  );
}
