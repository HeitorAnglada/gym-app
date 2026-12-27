import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useMemo, useState } from 'react';
import { Share, useWindowDimensions, View } from 'react-native';

import { readSharedProgram } from '../db/compartilhar.ts';
import { encodeProgram, shareMessage, type SharedProgram } from '../domain/compartilhar.ts';
import { BigButton, Muted, Sheet } from './components.tsx';
import { showDialog } from './dialog.tsx';
import { QrCode, qrPath } from './QrCode.tsx';

/** Gaveta "Compartilhar ficha": QR code para quem está do lado e link para mandar por mensagem. */
export function ShareProgramSheet({ programId, visible, onClose }: { programId: string; visible: boolean; onClose: () => void }) {
  const db = useSQLiteContext();
  const { width } = useWindowDimensions();
  const [shared, setShared] = useState<{ program: SharedProgram; code: string } | null>(null);

  useEffect(() => {
    if (!visible) return;
    readSharedProgram(db, programId)
      .then((program) => setShared({ program, code: encodeProgram(program) }))
      .catch((e: Error) => {
        onClose();
        showDialog('Não consegui compartilhar', e.message);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lê a ficha uma vez a cada abertura
  }, [visible, programId, db]);

  const hasQr = useMemo(() => !!shared && !!qrPath(shared.code), [shared]);

  return (
    <Sheet visible={visible} onClose={onClose} title="Compartilhar ficha" subtitle={shared?.program.name}>
      {shared && (
        <>
          {hasQr && (
            <View style={{ alignItems: 'center', gap: 10, paddingVertical: 4 }}>
              <QrCode code={shared.code} size={Math.min(width - 48, 320)} />
              <Muted style={{ fontSize: 12, textAlign: 'center' }}>No outro celular: kargo › Fichas › + ficha › Importar de alguém.</Muted>
            </View>
          )}
          <BigButton title="Mandar o link" onPress={() => Share.share({ message: shareMessage(shared.program, shared.code) }).catch(() => {})} />
          <Muted style={{ fontSize: 12, textAlign: 'center' }}>
            Vão os treinos, exercícios, substitutos, séries, reps e descansos. Suas cargas e seu histórico não vão.
          </Muted>
        </>
      )}
    </Sheet>
  );
}
