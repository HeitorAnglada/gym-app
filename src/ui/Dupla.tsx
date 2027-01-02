/** Treino junto na tela de treino (faixa do amigo) e no resumo do fim. */
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { duoOf, friendLine, myProgress, patchDuo, type Duo } from '../db/dupla.ts';
import type { WorkoutData } from '../db/workout.ts';
import { type DuoProgress } from '../domain/dupla.ts';
import { sendToFriend } from '../nuvem/agora.ts';
import { buzz } from './alerts.ts';
import { syncLive } from './aoVivo.ts';
import { Card, Label, LinkText, Muted } from './components.tsx';
import { Avatar, recordLoad, recordName } from './grupos.tsx';
import { Text } from './text.tsx';
import { colors, fonts } from './theme.ts';

/** A dupla deste treino, atualizada enquanto a tela está aberta. null = treino sozinho. */
function useDuo(workoutId: string) {
  const db = useSQLiteContext();
  const [state, setState] = useState<{ duo: Duo; offline: boolean } | null>(null);
  useEffect(() => {
    let on = true;
    let stop = () => {};
    (async () => {
      const duo = await duoOf(db, workoutId);
      if (!duo || !on) return;
      setState({ duo, offline: false });
      // o Firebase só carrega para quem está treinando junto
      const live = await import('../nuvem/duplaAoVivo.ts');
      if (on) stop = live.follow(db, duo, (n) => on && setState(n));
    })().catch(() => {});
    return () => {
      on = false;
      stop();
    };
  }, [db, workoutId]);
  return [state, setState] as const;
}

interface StripProps {
  data: WorkoutData;
  now: number;
  vibrate: boolean;
  /** Nome do amigo quando há dupla, para o menu do treino. */
  onDuo: (name: string | null) => void;
}

/** O amigo agora: última série dele e de quem é a vez no aparelho. */
export function DuoStrip({ data, now, vibrate, onDuo }: StripProps) {
  const db = useSQLiteContext();
  const [state] = useDuo(data.workout.id);
  const [left, setLeft] = useState(false);
  const duo = state?.duo;
  const name = duo?.friend.name ?? null;
  const theirSet = duo?.theirs?.last?.at ?? 0;
  const line = duo ? friendLine(duo, data, now) : null;

  useEffect(() => {
    if (name) onDuo(name);
  }, [name, onDuo]);

  // chegou série do amigo: atualiza a notificação e o relógio, e vibra se o aparelho ficou livre
  const latest = useRef({ data, vibrate });
  useEffect(() => {
    latest.current = { data, vibrate };
  });
  const news = duo?.theirs ? JSON.stringify(duo.theirs) : null;
  useEffect(() => {
    if (!duo || !news) return;
    const { data: d, vibrate: v } = latest.current;
    syncLive(db, d);
    if (v && Date.now() - theirSet < 20_000 && friendLine(duo, d, Date.now()).myTurn) buzz();
    // só quando o amigo muda, não a cada toque meu
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, news]);

  // "Parar de treinar junto" apaga a dupla do banco; a faixa some na próxima mudança do treino
  useEffect(() => {
    if (duo) duoOf(db, data.workout.id).then((d) => setLeft(!d), () => {});
  }, [db, data, duo]);

  if (!duo || !line || left) return null;
  return (
    <View style={[st.strip, line.myTurn && st.turn]} accessible accessibilityLabel={`${line.title}, ${line.detail}`}>
      <Avatar name={duo.friend.name} photo={duo.friend.photo} size={36} />
      <View style={{ flex: 1 }}>
        <Text style={st.name} numberOfLines={1}>{line.title}</Text>
        <Muted style={[st.detail, line.myTurn && !state.offline && { color: colors.green, fontFamily: fonts.textSemi }]}>
          {state.offline ? 'sem internet · seu treino continua normal' : line.detail}
        </Muted>
      </View>
    </View>
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function Column({ name, photo, mine, p }: { name: string; photo: string | null; mine?: boolean; p: DuoProgress | null }) {
  const record = p?.end?.records[0];
  return (
    <Card style={{ flex: 1, gap: 4 }}>
      <Avatar name={name} photo={photo} mine={mine} size={36} />
      <Text style={st.name}>{mine ? 'Você' : name}</Text>
      {p?.end?.how === 'fim' ? (
        <>
          <Text style={st.num}>{p.end.minutes} min</Text>
          <Muted>{plural(p.sets, 'série', 'séries')} · {plural(p.end.exercises, 'exercício', 'exercícios')}</Muted>
          {record && <Muted style={{ color: colors.lilac }}>recorde: {recordName(record)}, {recordLoad(record)}</Muted>}
        </>
      ) : (
        <Muted>{p?.end ? 'saiu do treino' : `ainda treinando · ${plural(p?.sets ?? 0, 'série', 'séries')}`}</Muted>
      )}
    </Card>
  );
}

/** Os dois lado a lado. Se o amigo ainda treina, a coluna dele se completa sozinha. */
export function DuoSummary({ data }: { data: WorkoutData }) {
  const db = useSQLiteContext();
  const [state, setState] = useDuo(data.workout.id);
  const [me, setMe] = useState<DuoProgress | null>(null);
  useEffect(() => {
    myProgress(db, data, false).then(setMe, () => {});
  }, [db, data]);
  if (!state) return null;
  const { duo } = state;
  const cheer = async () => {
    const next = await patchDuo(db, duo.code, { cheer: true });
    if (!next) return;
    setState({ ...state, duo: next });
    sendToFriend(db, data);
  };
  return (
    <>
      <Label>treino junto</Label>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Column name="Você" photo={null} mine p={me} />
        <Column name={duo.friend.name} photo={duo.friend.photo} p={duo.theirs} />
      </View>
      {duo.theirs?.cheer && <Text style={st.name}>{duo.friend.name} mandou força</Text>}
      {duo.cheer ? <Muted>Você mandou força.</Muted> : <LinkText onPress={cheer}>mandar força para {duo.friend.name}</LinkText>}
    </>
  );
}

const st = StyleSheet.create({
  strip: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 12, paddingVertical: 8 },
  turn: { borderColor: colors.acaiLight, backgroundColor: colors.acaiBg },
  name: { fontFamily: fonts.textSemi, fontSize: 14, color: colors.text },
  detail: { fontSize: 12 },
  num: { fontFamily: fonts.num, fontSize: 22, letterSpacing: -0.5, color: colors.text },
});
