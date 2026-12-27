import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState, type ReactNode } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';

import { getShare, saveShare } from '../db/grupos.ts';
import { DEFAULT_SHARE, type Share, type SharedRecord } from '../domain/grupos.ts';
import { Card, Label, Muted, Toggle } from './components.tsx';
import { Text } from './text.tsx';
import { colors, fonts } from './theme.ts';

const LETTERS = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D'];
const NAMES = ['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo'];

/** Foto da conta Google; sem foto (ou sem internet), a inicial. */
export function Avatar({ name, photo, mine, size = 40 }: { name: string; photo: string | null; mine?: boolean; size?: number }) {
  const [broken, setBroken] = useState(false);
  const box = { width: size, height: size, borderRadius: size / 2 };
  return (
    <View style={[st.avatar, box, mine && { backgroundColor: colors.acaiBg }]}>
      <Text style={[st.initial, { fontSize: size * 0.38 }, mine && { color: colors.lilac }]}>{[...name][0]?.toUpperCase()}</Text>
      {photo && !broken && <Image source={{ uri: photo }} style={[StyleSheet.absoluteFill, box]} onError={() => setBroken(true)} />}
    </View>
  );
}

/** Segunda a domingo, com os dias treinados em açaí. */
export function WeekDots({ days }: { days: number[] }) {
  const done = NAMES.filter((_, i) => days[i]);
  return (
    <View style={st.days} accessible accessibilityLabel={done.length ? `Treinou ${done.join(', ')}` : 'Nenhum treino na semana'}>
      {LETTERS.map((l, i) => (
        <View key={i} style={[st.day, !!days[i] && { backgroundColor: colors.acai }]}>
          <Text style={[st.dayText, !!days[i] && { color: colors.white }]}>{l}</Text>
        </View>
      ))}
    </View>
  );
}

export function Segments<T extends string>({ items, value, onChange }: { items: { key: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <View style={st.seg}>
      {items.map(({ key, label }) => (
        <Pressable key={key} onPress={() => onChange(key)} style={[st.segItem, value === key && { backgroundColor: colors.acai }]} accessibilityRole="button" accessibilityState={{ selected: value === key }}>
          <Text style={[st.segText, value === key && { color: colors.white }]}>{label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** Título de tela com texto da pessoa (nome do grupo, de alguém), com o ponto em açaí. */
export function NameTitle({ children }: { children: string }) {
  return (
    <Text style={st.title}>
      {children.replace(/\.$/, '')}
      <Text style={{ color: colors.acaiLight }}>.</Text>
    </Text>
  );
}

export function Notice({ children }: { children: ReactNode }) {
  return <Text style={st.notice}>{children}</Text>;
}

export const kg = (load: number) => `${String(load).replace('.', ',')}\u00a0kg`;
export const recordName = (r: SharedRecord) => r.exercise ?? 'Exercício escondido';
export const recordLoad = (r: SharedRecord) => (r.load == null ? 'carga escondida' : kg(r.load));

/** Escolha do que o grupo vê, com um exemplo de como fica. Vale para todos os grupos. */
export function ShareChoice({ name, photo, onChange }: { name: string; photo: string | null; onChange?: () => void }) {
  const db = useSQLiteContext();
  const [share, setShare] = useState<Share | null>(null);
  useEffect(() => {
    getShare(db).then(setShare, () => setShare(DEFAULT_SHARE));
  }, [db]);
  if (!share) return null;
  const change = async (part: Partial<Share>) => {
    const next = { ...share, ...part };
    setShare(next);
    await saveShare(db, next);
    onChange?.();
  };
  return (
    <>
      <Card style={{ gap: 2 }}>
        <Text style={st.name}>Dias em que você treinou</Text>
        <Muted>sempre aparecem, é o placar</Muted>
      </Card>
      <Card style={{ gap: 2 }}>
        <Toggle label="Exercícios dos recordes" value={share.exercises} onChange={(exercises) => change({ exercises })} />
        <Muted>em qual exercício você bateu recorde</Muted>
      </Card>
      <Card style={{ gap: 2 }}>
        <Toggle label="Cargas" value={share.loads} onChange={(loads) => change({ loads })} />
        <Muted>quantos kg você levantou no recorde</Muted>
      </Card>
      <Label>como fica para eles</Label>
      <Card style={st.row}>
        <Avatar name={name} photo={photo} mine />
        <View style={{ flex: 1 }}>
          <Text style={st.name}>{name} bateu recorde{share.exercises ? ' no agachamento livre' : ''}</Text>
          <Muted>{share.loads ? '80 kg' : 'carga escondida'}</Muted>
        </View>
      </Card>
    </>
  );
}

const st = StyleSheet.create({
  avatar: { backgroundColor: colors.card2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  initial: { fontFamily: fonts.textSemi, color: colors.text2 },
  days: { flexDirection: 'row', gap: 4, marginTop: 6 },
  day: { width: 22, height: 22, borderRadius: 7, backgroundColor: colors.card2, alignItems: 'center', justifyContent: 'center' },
  dayText: { fontFamily: fonts.text, fontSize: 11, color: colors.grey },
  seg: { flexDirection: 'row', gap: 4, backgroundColor: colors.card2, borderRadius: 12, padding: 3 },
  segItem: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 9 },
  segText: { fontFamily: fonts.textSemi, fontSize: 13, color: colors.text2 },
  title: { fontFamily: fonts.num, fontSize: 28, letterSpacing: -0.8, color: colors.text },
  notice: { fontFamily: fonts.text, fontSize: 12, color: colors.orange },
  name: { fontFamily: fonts.textSemi, fontSize: 15, color: colors.text },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
});
