import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { board, groupGoal, whenLabel, type Member } from '../../domain/grupos.ts';
import { cloud, cloudError } from '../../nuvem/conta.ts';
import { leaveGroup, setLike, type GroupEvent } from '../../nuvem/grupos.ts';
import { rememberGroups } from '../../nuvem/sync.ts';
import { forgetGroups, useGroup, type GroupData } from '../../nuvem/useGrupos.ts';
import { Card, EmptyState, LinkText, Muted, Option, Sheet, s } from '../../ui/components.tsx';
import { showDialog } from '../../ui/dialog.tsx';
import { Avatar, kg, NameTitle, Notice, recordName, Segments, WeekDots } from '../../ui/grupos.tsx';
import { Text } from '../../ui/text.tsx';
import { colors, fonts } from '../../ui/theme.ts';

type Tab = 'semana' | 'atividade' | 'recordes';
const TABS: { key: Tab; label: string }[] = [
  { key: 'semana', label: 'semana' },
  { key: 'atividade', label: 'atividade' },
  { key: 'recordes', label: 'recordes' },
];

export default function Turma() {
  const db = useSQLiteContext();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { me, data, gone, error, loading, pulling, refresh, patch } = useGroup(id);
  const [tab, setTab] = useState<Tab>('semana');
  const [menu, setMenu] = useState(false);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/grupos'));

  const leave = () => {
    setMenu(false);
    if (!me || !data) return;
    const last = data.members.length === 1;
    showDialog(
      last ? 'Acabar com o grupo?' : 'Sair do grupo?',
      last ? 'Você é a única pessoa aqui. Saindo, o grupo deixa de existir.' : 'Você some do placar e da atividade. Para voltar, vai precisar de outro convite.',
      [
        { text: 'Cancelar', style: 'cancel' },
        {
          text: 'Sair',
          style: 'destructive',
          onPress: async () => {
            try {
              await leaveGroup(cloud, me.uid, id);
              await rememberGroups(db, me.uid, (list) => list.filter((g) => g.id !== id));
              forgetGroups(id);
              back();
            } catch (e) {
              showDialog('Não consegui sair do grupo', cloudError(e));
            }
          },
        },
      ],
    );
  };

  const like = async (e: GroupEvent) => {
    if (!me) return;
    const on = !e.likes.includes(me.uid);
    const apply = (value: boolean) =>
      patch((d) => ({
        ...d,
        events: d.events.map((x) => (x.id === e.id ? { ...x, likes: value ? [...x.likes.filter((u) => u !== me.uid), me.uid] : x.likes.filter((u) => u !== me.uid) } : x)),
      }));
    apply(on);
    try {
      await setLike(cloud, me.uid, id, e.id, on);
    } catch (err) {
      apply(!on);
      showDialog('Não consegui mandar força', cloudError(err));
    }
  };

  const open = (uid: string) => router.push({ pathname: '/turma/pessoa', params: { g: id, u: uid } });

  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={s.pad} refreshControl={<RefreshControl refreshing={pulling} onRefresh={refresh} tintColor={colors.lilac} colors={[colors.acai]} />}>
        <View style={st.top}>
          <LinkText onPress={back}>‹ grupos</LinkText>
          {data && !gone && (
            <View style={{ flexDirection: 'row', gap: 20 }}>
              <LinkText onPress={() => router.push({ pathname: '/turma/convidar', params: { g: id } })}>convidar</LinkText>
              <LinkText onPress={() => setMenu(true)}>mais</LinkText>
            </View>
          )}
        </View>
        {gone ? (
          <EmptyState title="Você não está mais neste grupo" body="O grupo acabou ou quem criou tirou você. Para voltar, peça um convite novo." />
        ) : me === null ? (
          <EmptyState title="Entre com a sua conta" body="Volte para Grupos e entre com o Google para ver este grupo." />
        ) : !data ? (
          error ? <Notice>{error}</Notice> : <Muted>carregando…</Muted>
        ) : (
          <>
            <NameTitle>{data.group.name}</NameTitle>
            {error && <Notice>{loading ? '' : `${error} Mostrando o que veio da última vez.`}</Notice>}
            <Segments items={TABS} value={tab} onChange={setTab} />
            {tab === 'semana' && <Week data={data} uid={me!.uid} onOpen={open} />}
            {tab === 'atividade' && <Activity data={data} uid={me!.uid} onLike={like} />}
            {tab === 'recordes' && <Records members={data.members} uid={me!.uid} onOpen={open} />}
          </>
        )}
      </ScrollView>
      <Sheet visible={menu} onClose={() => setMenu(false)} title={data?.group.name ?? ''}>
        <Option title="O que o grupo vê" detail="Escolha se os exercícios e as cargas aparecem" onPress={() => { setMenu(false); router.push('/turma/voce'); }} />
        <Option title="Sair do grupo" detail="Apaga você do placar e da atividade" danger onPress={leave} />
      </Sheet>
    </SafeAreaView>
  );
}

function daysLeft(now: Date) {
  const left = (7 - now.getDay()) % 7;
  return left === 0 ? 'acaba hoje' : left === 1 ? 'acaba amanhã' : `faltam ${left} dias`;
}

function Week({ data, uid, onOpen }: { data: GroupData; uid: string; onOpen: (uid: string) => void }) {
  const now = new Date();
  const { done, goal } = groupGoal(data.members, now);
  return (
    <>
      {goal > 0 && (
        <Card style={{ gap: 4 }}>
          <Text style={st.name}>Meta do grupo</Text>
          <Muted>{done} de {goal} treinos · {daysLeft(now)}</Muted>
          <View style={st.goal}>
            <View style={[st.goalOn, { width: `${Math.min(100, (done / goal) * 100)}%` }]} />
          </View>
        </Card>
      )}
      {board(data.members, now).map((m) => (
        <Pressable key={m.uid} onPress={() => onOpen(m.uid)} accessibilityRole="button">
          <Card highlight={m.uid === uid} style={{ ...st.row, padding: 14 }}>
            <Text style={st.pos}>{m.position}</Text>
            <View style={{ flex: 1 }}>
              <Text style={st.name} numberOfLines={1}>{m.uid === uid ? 'Você' : m.name}</Text>
              <WeekDots days={m.days} />
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={st.score}>{m.weekCount}</Text>
              <Muted>{m.weekCount === 1 ? 'treino' : 'treinos'}</Muted>
            </View>
          </Card>
        </Pressable>
      ))}
    </>
  );
}

const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`);

function Activity({ data, uid, onLike }: { data: GroupData; uid: string; onLike: (e: GroupEvent) => void }) {
  const now = new Date();
  const people = new Map(data.members.map((m) => [m.uid, m]));
  const events = data.events.filter((e) => people.has(e.uid));
  if (!events.length) return <EmptyState title="Nada por aqui ainda" body="Cada treino terminado por alguém do grupo aparece aqui, com os recordes." />;
  return events.map((e) => {
    const who = people.get(e.uid)!;
    const mine = e.uid === uid;
    const liked = e.likes.includes(uid);
    const likes = e.likes.filter((u) => u !== uid && people.has(u)).map((u) => people.get(u)!.name);
    return (
      <Card key={e.id} style={{ ...st.row, alignItems: 'flex-start' }}>
        <Avatar name={who.name} photo={who.photo} mine={mine} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={st.name}>{mine ? 'Você' : who.name} terminou {e.code ? `o treino ${e.code}` : 'um treino'}</Text>
          <Muted>{whenLabel(e.at, now)} · {e.exercises} {e.exercises === 1 ? 'exercício' : 'exercícios'} · {e.minutes} min</Muted>
          {e.records.map((r, i) => (
            <Text key={i} style={st.record}>
              {r.exercise ? `Recorde: ${r.exercise}` : 'Bateu um recorde'}{r.load != null ? ` · ${kg(r.load)}` : ''}
            </Text>
          ))}
          {likes.length > 0 && <Muted>{list(likes)} {likes.length === 1 ? 'mandou' : 'mandaram'} força</Muted>}
          {!mine && (
            <Pressable onPress={() => onLike(e)} hitSlop={6} style={[st.like, liked && { backgroundColor: colors.acaiBg }]} accessibilityRole="button" accessibilityState={{ selected: liked }}>
              <Text style={[st.likeText, liked && { color: colors.lilac }]}>{liked ? 'Você mandou força' : 'Mandar força'}</Text>
            </Pressable>
          )}
        </View>
      </Card>
    );
  });
}

function Records({ members, uid, onOpen }: { members: Member[]; uid: string; onOpen: (uid: string) => void }) {
  const rows = members.filter((m) => m.record).sort((a, b) => a.name.localeCompare(b.name));
  if (!rows.length) return <EmptyState title="Nenhum recorde ainda" body="Quando alguém passar a própria maior carga num exercício, aparece aqui." />;
  return (
    <>
      <Muted>O último recorde de cada pessoa.</Muted>
      {rows.map((m) => (
        <Pressable key={m.uid} onPress={() => onOpen(m.uid)} accessibilityRole="button">
          <Card style={st.row}>
            <Avatar name={m.name} photo={m.photo} mine={m.uid === uid} />
            <View style={{ flex: 1 }}>
              <Text style={st.name}>{recordName(m.record!)}</Text>
              <Muted>{m.uid === uid ? 'Você' : m.name}</Muted>
            </View>
            {m.record!.load != null ? <Text style={st.load}>{kg(m.record!.load)}</Text> : <Muted>escondida</Muted>}
          </Card>
        </Pressable>
      ))}
    </>
  );
}

const st = StyleSheet.create({
  top: { flexDirection: 'row', justifyContent: 'space-between' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { fontFamily: fonts.textSemi, fontSize: 15, color: colors.text },
  pos: { width: 20, textAlign: 'center', fontFamily: fonts.num, fontSize: 16, color: colors.grey },
  score: { fontFamily: fonts.num, fontSize: 26, color: colors.text, fontVariant: ['tabular-nums'] },
  load: { fontFamily: fonts.num, fontSize: 17, color: colors.text },
  goal: { height: 10, borderRadius: 5, backgroundColor: colors.card2, overflow: 'hidden', marginTop: 6 },
  goalOn: { height: 10, borderRadius: 5, backgroundColor: colors.acaiLight },
  record: { fontFamily: fonts.text, fontSize: 13, color: colors.lilac },
  like: { alignSelf: 'flex-start', marginTop: 8, paddingHorizontal: 12, paddingVertical: 9, borderRadius: 99, backgroundColor: colors.card2 },
  likeText: { fontFamily: fonts.textSemi, fontSize: 13, color: colors.text2 },
});
