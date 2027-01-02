import { getRandomValues } from 'expo-crypto';
import { useKeepAwake } from 'expo-keep-awake';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, Share, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { encodeRoutine, saveDuo, startSharedRoutine } from '../db/dupla.ts';
import { getNextRoutine, listRoutines, type RoutineRow } from '../db/queries.ts';
import { getOpenWorkout, startWorkout } from '../db/workout.ts';
import { decodeProgram, exerciseName, ShareError, type SharedRoutine } from '../domain/compartilhar.ts';
import { DUO_PAGE, duoMessage, findDuo } from '../domain/dupla.ts';
import { INVITE_LENGTH, inviteCode } from '../domain/grupos.ts';
import { cloud, cloudError, signIn } from '../nuvem/conta.ts';
import { closeRoom, createRoom, fetchRoom, joinRoom, leaveRoom, startRoom, type DuoRoom } from '../nuvem/dupla.ts';
import { closeOld, openRoom } from '../nuvem/duplaAoVivo.ts';
import { useMeReady } from '../nuvem/useGrupos.ts';
import { BigButton, Card, Chips, Field, Input, Label, LinkText, Muted, ScreenTitle, s } from '../ui/components.tsx';
import { showDialog } from '../ui/dialog.tsx';
import { Avatar, NameTitle, Notice } from '../ui/grupos.tsx';
import { readQrCode } from '../ui/lerQr.ts';
import { QrCode } from '../ui/QrCode.tsx';
import { Text } from '../ui/text.tsx';
import { colors, fonts } from '../ui/theme.ts';

const errorText = (e: unknown) => (e instanceof ShareError ? e.message : cloudError(e));

/**
 * Treinar junto: um chama com o QR code ou o link (kargo://junto?c=CÓDIGO), o outro entra, e a
 * contagem começa o mesmo treino nos dois. `r`: o treino sugerido para quem chama.
 */
export default function Junto() {
  useKeepAwake();
  const db = useSQLiteContext();
  const { c, r } = useLocalSearchParams<{ c?: string; r?: string }>();
  const { width } = useWindowDimensions();
  const { ready, me } = useMeReady();
  const [program, setProgram] = useState<{ id: string; routines: RoutineRow[] } | null>(null);
  const [picked, setPicked] = useState(r ?? null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Convite lido, antes de entrar. */
  const [invite, setInvite] = useState<{ room: DuoRoom; routine: SharedRoutine } | null>(null);
  /** Código da dupla em que estou, como quem chamou ou quem entrou. */
  const [joined, setJoined] = useState<{ code: string; side: 'a' | 'b' } | null>(null);
  const [room, setRoom] = useState<DuoRoom | null>(null);
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    getNextRoutine(db).then(async (n) => {
      if (!n) return;
      const routines = (await listRoutines(db, n.program.id)).filter((x) => x.slots > 0);
      setProgram({ id: n.program.id, routines });
      setPicked((p) => p ?? n.routine?.id ?? routines[0]?.id ?? null);
    });
  }, [db]);

  const back = () => (router.canGoBack() ? router.back() : router.replace('/'));

  // ---------- convite recebido ----------

  const open = useCallback(
    async (code: string) => {
      setBusy(true);
      setError(null);
      try {
        const found = await fetchRoom(cloud, code);
        const routine = decodeProgram(found.ficha).routines[0];
        if (!routine) throw new ShareError('Não consegui ler esse treino.');
        setInvite({ room: found, routine });
      } catch (e) {
        setError(errorText(e));
      } finally {
        setBusy(false);
      }
    },
    [],
  );

  // link tocado, também com a tela já aberta
  const opened = useRef<string | null>(null);
  const uid = me?.uid;
  useEffect(() => {
    if (!c || !uid || opened.current === c) return;
    opened.current = c;
    open(c);
  }, [c, uid, open]);

  const scan = async () => {
    try {
      const value = await readQrCode();
      if (!value) return;
      const code = findDuo(value);
      if (code) open(code);
      else showDialog('Esse QR code não é de um treino junto', 'No outro celular: kargo, Treinar junto, Chamar um amigo.');
    } catch {
      showDialog('Não consegui abrir o leitor', 'Peça para a pessoa mandar o link e cole a mensagem aqui.');
    }
  };

  // ---------- entrar na dupla ----------

  const run = async (title: string, task: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await task();
    } catch (e) {
      showDialog(title, errorText(e));
    } finally {
      setBusy(false);
    }
  };

  /** Um treino aberto não pode virar o treino junto. */
  const free = async () => {
    if (!(await getOpenWorkout(db))) return true;
    showDialog('Você já tem um treino aberto', 'Finalize ou descarte o treino no Início antes de treinar junto.');
    return false;
  };

  const call = () =>
    run('Não consegui chamar', async () => {
      if (!me || !program || !picked || !(await free())) return;
      await closeOld(db);
      const code = inviteCode(getRandomValues(new Uint8Array(INVITE_LENGTH)));
      const routine = await encodeRoutine(db, program.id, picked);
      await createRoom(cloud, me, code, routine.code.slice(0, 20), routine.ficha);
      setJoined({ code, side: 'a' });
    });

  const enter = () =>
    run('Não consegui entrar', async () => {
      if (!me || !invite || !(await free())) return;
      if (invite.room.host.uid === me.uid) return showDialog('Esse convite é seu', 'Mostre o QR code para a outra pessoa.');
      await closeOld(db);
      // voltou depois de o app fechar: já está dentro
      if (invite.room.guest?.uid !== me.uid) await joinRoom(cloud, me, invite.room.code);
      setRoom(invite.room);
      setJoined({ code: invite.room.code, side: 'b' });
    });

  // ---------- na sala ----------

  const begun = useRef(false);
  /** Vi a sala antes de começar: a contagem é dos dois e a hora do servidor serve de referência. */
  const sawWaiting = useRef(false);
  const [skew, setSkew] = useState(0);

  useEffect(() => {
    if (!joined) return;
    let stop = () => {};
    let on = true;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const listen = () => {
      stop = openRoom(
        joined.code,
        (next, offline) => {
          if (!on || begun.current) return;
          if (!next) {
            if (offline) return;
            setJoined(null);
            setInvite(null);
            setRoom(null);
            showDialog('O convite foi cancelado', 'Peça para a pessoa chamar de novo.');
            return;
          }
          setRoom(next);
          if (next.started == null) {
            sawWaiting.current = true;
          } else {
            begun.current = true;
            if (sawWaiting.current) setSkew(next.started - Date.now());
            setCount(sawWaiting.current ? 3 : 0);
          }
        },
        () => {
          stop();
          if (on) retry = setTimeout(listen, 5000);
        },
      );
    };
    listen();
    return () => {
      on = false;
      stop();
      clearTimeout(retry);
      // saiu antes de começar: quem chamou desfaz o convite, quem entrou libera a vaga
      if (!begun.current) (joined.side === 'a' ? closeRoom(cloud, joined.code) : leaveRoom(cloud, joined.code)).catch(() => {});
    };
  }, [joined]);

  useEffect(() => {
    if (!count) return;
    const t = setTimeout(() => setCount(count - 1), 1000);
    return () => clearTimeout(t);
  }, [count]);

  const starting = useRef(false);
  useEffect(() => {
    if (count !== 0 || !joined || !room?.guest || !me || starting.current) return;
    starting.current = true;
    (async () => {
      const host = joined.side === 'a';
      const id = host ? await startWorkout(db, picked!, false) : await startSharedRoutine(db, decodeProgram(room.ficha).routines[0]);
      await saveDuo(db, {
        code: room.code, uid: me.uid, side: joined.side, friend: host ? room.guest! : room.host, workoutId: id,
        startedAt: Date.now(), skew, cheer: false, sent: '', theirs: null,
      });
      router.replace({ pathname: '/treino', params: { id } });
    })().catch((e) => {
      showDialog('Não consegui começar', (e as Error).message);
      router.replace('/');
    });
  }, [count, joined, room, me, db, picked, skew]);

  const start = () => run('Não consegui começar', () => startRoom(cloud, joined!.code));

  // ---------- tela ----------

  const routine = program?.routines.find((x) => x.id === picked);

  if (count !== null) {
    return (
      <SafeAreaView style={[s.screen, { alignItems: 'center', justifyContent: 'center' }]}>
        <Muted>começando junto</Muted>
        <Text style={st.count} accessibilityLiveRegion="assertive">{count || 'já'}</Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={[s.pad, { flexGrow: 1 }]} keyboardShouldPersistTaps="handled">
        <LinkText onPress={back}>{joined ? '‹ desistir' : '‹ início'}</LinkText>
        {!ready ? (
          <Muted>abrindo…</Muted>
        ) : !me ? (
          <>
            <ScreenTitle>treinar junto</ScreenTitle>
            <Muted>Você e um amigo começam o mesmo treino na mesma hora, cada um com a sua carga, e um vê as séries do outro.</Muted>
            <Muted>Para ligar os dois celulares, entre com a sua conta Google. O amigo vê o seu nome e a foto; o e-mail, não.</Muted>
            <View style={{ flex: 1 }} />
            <BigButton title={busy ? 'Entrando…' : 'Entrar com Google'} variant="light" disabled={busy} onPress={() => run('Não consegui entrar com o Google', async () => { await signIn(); })} />
          </>
        ) : joined && room?.guest ? (
          <>
            <ScreenTitle>treino em dupla</ScreenTitle>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {[room.host, room.guest].map((p) => (
                <Card key={p.uid} style={st.person}>
                  <Avatar name={p.name} photo={p.photo} mine={p.uid === me.uid} size={64} />
                  <Text style={st.name} numberOfLines={1}>{p.uid === me.uid ? 'Você' : p.name}</Text>
                  <Text style={st.ready}>pronto</Text>
                </Card>
              ))}
            </View>
            <Muted>Os dois fazem o treino {room.treino}, cada um com a sua carga.</Muted>
            <View style={{ flex: 1 }} />
            {joined.side === 'a' ? (
              <BigButton title="Começar junto" disabled={busy} onPress={start} />
            ) : (
              <Muted style={{ textAlign: 'center' }}>{room.host.name} começa o treino para os dois.</Muted>
            )}
          </>
        ) : joined ? (
          joined.side === 'b' ? (
            <Muted>entrando…</Muted>
          ) : (
            <>
              <ScreenTitle>chame um amigo</ScreenTitle>
              <View style={{ alignItems: 'center', gap: 12, paddingVertical: 8 }}>
                <QrCode code={joined.code} page={DUO_PAGE} size={Math.min(width - 96, 260)} label="QR code do treino junto" />
                <Muted style={{ textAlign: 'center' }}>No outro celular: kargo, Treinar junto, Ler convite.</Muted>
              </View>
              <BigButton title="Mandar o link" variant="light" onPress={() => Share.share({ message: duoMessage(room?.treino ?? routine?.code ?? '', joined.code) }).catch(() => {})} />
              <Muted style={{ textAlign: 'center' }}>Esperando alguém entrar. Deixe esta tela aberta.</Muted>
            </>
          )
        ) : invite ? (
          <>
            <View>
              <Muted>{invite.room.host.name} chamou você para treinar</Muted>
              <NameTitle>{invite.room.treino}</NameTitle>
            </View>
            <Card style={{ gap: 6 }}>
              {invite.routine.slots.map((slot, i) => (
                <View key={i} style={st.row}>
                  <Text style={st.exercise}>{exerciseName(slot.main)}</Text>
                  <Text style={st.range}>{slot.sets} × {slot.repsMin === slot.repsMax ? slot.repsMin : `${slot.repsMin}–${slot.repsMax}`}</Text>
                </View>
              ))}
            </Card>
            <Muted style={{ fontSize: 12 }}>As cargas vêm do seu histórico. As suas fichas não mudam.</Muted>
            <View style={{ flex: 1 }} />
            <BigButton title={busy ? 'Entrando…' : 'Entrar no treino'} disabled={busy} onPress={enter} />
            <LinkText muted onPress={() => setInvite(null)}>ler outro convite</LinkText>
          </>
        ) : (
          <>
            <ScreenTitle>treinar junto</ScreenTitle>
            <Muted>Os dois começam o mesmo treino na mesma hora, cada um com a sua carga, e um vê as séries do outro.</Muted>
            {error && <Notice>{error}</Notice>}
            {program && program.routines.length > 0 && (
              <>
                <Label>qual treino</Label>
                <Chips items={program.routines.map((x) => x.id)} value={picked} label={(id) => program.routines.find((x) => x.id === id)?.code ?? ''} onChange={setPicked} />
                <BigButton title="Chamar um amigo" disabled={busy || !routine} onPress={call} />
              </>
            )}
            <Label>seu amigo já chamou?</Label>
            <BigButton title="Ler convite" variant="light" disabled={busy} onPress={scan} />
            <Field label="ou cole a mensagem">
              <Input
                value={text}
                onChangeText={(v) => {
                  setText(v);
                  const code = findDuo(v);
                  if (code) open(code);
                }}
                autoCapitalize="none"
                autoCorrect={false}
                placeholder="Bora treinar junto no kargo? …"
                error={!!text.trim() && !findDuo(text)}
              />
            </Field>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  count: { fontFamily: fonts.num, fontSize: 140, lineHeight: 160, letterSpacing: -4, color: colors.text },
  person: { flex: 1, alignItems: 'center', gap: 6 },
  name: { fontFamily: fonts.textSemi, fontSize: 15, color: colors.text },
  ready: { fontFamily: fonts.textSemi, fontSize: 13, color: colors.green },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  exercise: { flex: 1, fontFamily: fonts.text, fontSize: 13, color: colors.text },
  range: { fontFamily: fonts.num, fontSize: 13, color: colors.text2 },
});
