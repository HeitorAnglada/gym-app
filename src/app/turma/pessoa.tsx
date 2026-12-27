import { router, useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MONTH_LONG } from '../../domain/dates.ts';
import { current } from '../../domain/grupos.ts';
import { cloud, cloudError, useMe } from '../../nuvem/conta.ts';
import { removeMember } from '../../nuvem/grupos.ts';
import { cachedGroup, forgetGroups } from '../../nuvem/useGrupos.ts';
import { AddButton, Card, EmptyState, Label, LinkText, Muted, s } from '../../ui/components.tsx';
import { showDialog } from '../../ui/dialog.tsx';
import { Avatar, NameTitle, recordLoad, recordName, WeekDots } from '../../ui/grupos.tsx';
import { Text } from '../../ui/text.tsx';
import { colors, fonts } from '../../ui/theme.ts';

/** O resumo de uma pessoa do grupo (ou o próprio, do jeito que os outros veem). */
export default function Pessoa() {
  const { g, u } = useLocalSearchParams<{ g: string; u: string }>();
  const me = useMe();
  const data = cachedGroup(g);
  const found = data?.members.find((m) => m.uid === u);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/grupos'));

  if (!data || !found) {
    return (
      <SafeAreaView style={s.screen}>
        <View style={s.pad}>
          <LinkText onPress={back}>‹ voltar</LinkText>
          <EmptyState title="Não achei essa pessoa" body="Ela pode ter saído do grupo." />
        </View>
      </SafeAreaView>
    );
  }
  const now = new Date();
  const p = current(found, now);
  const mine = me?.uid === u;
  const since = new Date(p.joinedAt);
  const year = since.getFullYear() === now.getFullYear() ? '' : ` de ${since.getFullYear()}`;

  const remove = () =>
    showDialog(`Tirar ${p.name} do grupo?`, 'Some do placar e da atividade, e o convite atual deixa de valer.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Tirar',
        style: 'destructive',
        onPress: async () => {
          try {
            await removeMember(cloud, data.group, u);
            forgetGroups(g);
            back();
          } catch (e) {
            showDialog('Não consegui tirar', cloudError(e));
          }
        },
      },
    ]);

  const numbers: [number, string][] = [
    [p.weekCount, p.weekCount === 1 ? 'treino na semana' : 'treinos na semana'],
    [p.monthCount, p.monthCount === 1 ? 'treino no mês' : 'treinos no mês'],
    [p.streak, p.streak === 1 ? 'semana seguida' : 'semanas seguidas'],
  ];
  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={s.pad}>
        <LinkText onPress={back}>‹ {data.group.name}</LinkText>
        <View style={st.row}>
          <Avatar name={p.name} photo={p.photo} mine={mine} size={64} />
          <View style={{ flex: 1 }}>
            <NameTitle>{p.name}</NameTitle>
            <Muted>{mine ? 'é assim que o grupo vê você' : `no grupo desde ${MONTH_LONG[since.getMonth()]}${year}`}</Muted>
          </View>
        </View>
        <Card>
          <Text style={st.name}>Esta semana</Text>
          <WeekDots days={p.days} />
        </Card>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {numbers.map(([n, label]) => (
            <Card key={label} style={{ flex: 1, padding: 12, gap: 2 }}>
              <Text style={st.num}>{n}</Text>
              <Muted>{label}</Muted>
            </Card>
          ))}
        </View>
        <Label>último recorde</Label>
        <Card style={{ gap: 2 }}>
          <Text style={st.name}>{p.record ? recordName(p.record) : 'Nenhum ainda'}</Text>
          {p.record && <Muted>{recordLoad(p.record)}</Muted>}
        </Card>
        {mine && <AddButton title="Mudar o que o grupo vê" onPress={() => router.push('/turma/voce')} />}
        {!mine && data.group.ownerId === me?.uid && <AddButton title="Tirar do grupo" onPress={remove} />}
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { fontFamily: fonts.textSemi, fontSize: 15, color: colors.text },
  num: { fontFamily: fonts.num, fontSize: 24, color: colors.text },
});
