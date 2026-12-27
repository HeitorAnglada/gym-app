import { router } from 'expo-router';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { board } from '../../domain/grupos.ts';
import { useMyGroups, type GroupData } from '../../nuvem/useGrupos.ts';
import { BigButton, Card, EmptyState, LinkText, Muted, ScreenTitle, s } from '../../ui/components.tsx';
import { Avatar, Notice } from '../../ui/grupos.tsx';
import { Text } from '../../ui/text.tsx';
import { colors, fonts } from '../../ui/theme.ts';

function summary({ members }: GroupData, uid: string) {
  const people = `${members.length} ${members.length === 1 ? 'pessoa' : 'pessoas'}`;
  const mine = board(members, new Date()).find((r) => r.uid === uid);
  return mine && members.length > 1 && mine.weekCount > 0 ? `${people} · você está em ${mine.position}º na semana` : people;
}

export default function Grupos() {
  const { me, groups, error, loading, pulling, refresh } = useMyGroups();
  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <ScrollView
        contentContainerStyle={[s.pad, { flexGrow: 1 }]}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={refresh} enabled={!!me} tintColor={colors.lilac} colors={[colors.acai]} />}
      >
        <View style={st.top}>
          <ScreenTitle>grupos</ScreenTitle>
          {me && <LinkText onPress={() => router.push('/turma/voce')}>sua conta</LinkText>}
        </View>
        {error && <Notice>{error}</Notice>}
        {groups?.map(({ ref, data }) => (
          <Pressable key={ref.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/turma/[id]', params: { id: ref.id } })}>
            <Card style={{ gap: 10 }}>
              <View style={st.row}>
                <View style={{ flex: 1 }}>
                  <Text style={st.name}>{data?.group.name ?? ref.name}</Text>
                  {(data || loading) && <Muted>{data ? summary(data, me!.uid) : 'carregando…'}</Muted>}
                </View>
                <Text style={{ color: colors.grey, fontSize: 18 }}>›</Text>
              </View>
              {data && (
                <View style={{ flexDirection: 'row', gap: 4 }}>
                  {data.members.slice(0, 7).map((m) => (
                    <Avatar key={m.uid} name={m.name} photo={m.photo} mine={m.uid === me!.uid} size={36} />
                  ))}
                </View>
              )}
            </Card>
          </Pressable>
        ))}
        {(me === null || (groups?.length === 0 && !loading && !error)) && (
          <EmptyState title="Treine com os amigos" body="Num grupo, cada um vê quantos treinos os outros fizeram na semana, os recordes e pode mandar força. Só entra quem recebe o convite." />
        )}
        <View style={{ flex: 1 }} />
        <BigButton title="Criar grupo" onPress={() => router.push('/turma/nova')} />
        <BigButton title="Ler convite" variant="light" onPress={() => router.push('/entrar')} />
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  name: { fontFamily: fonts.textSemi, fontSize: 16, color: colors.text },
});
