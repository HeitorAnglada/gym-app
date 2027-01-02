import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { BackHandler, ScrollView, StyleSheet, View, useWindowDimensions, type ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import { setSetting } from '../db/settings.ts';
import { BigButton, LinkText, Muted, s } from '../ui/components.tsx';
import { Icon } from '../ui/icons.tsx';
import { Text } from '../ui/text.tsx';
import { colors, fonts, radius } from '../ui/theme.ts';

interface Page {
  title: string;
  /** Pontuação do título, em açaí. */
  mark: '.' | '?';
  body: string;
  art: ReactNode;
}

const PAGES: Page[] = [
  {
    title: 'monte sua ficha',
    mark: '.',
    body: 'A ficha guarda os seus treinos: A, B, C… O kargo sabe qual é o próximo e deixa ele pronto na aba Treinar.',
    art: <FichaArt />,
  },
  {
    title: 'um botão só',
    mark: '.',
    body: 'Toque em Iniciar série quando começar e em Iniciar descanso quando terminar. O celular avisa quando o descanso acaba.',
    art: <ButtonArt />,
  },
  {
    title: 'a carga certa',
    mark: '.',
    body: 'Acerte o peso e as repetições no − e no +. No próximo treino eles já vêm preenchidos. Fez o máximo de repetições em todas as séries? O kargo sobe a carga.',
    art: <LoadArt />,
  },
  {
    title: 'aparelho ocupado',
    mark: '?',
    body: 'Troque por um substituto ou abra a lista e faça outro exercício antes. Em opções dá para pular e mudar o descanso.',
    art: <SwapArt />,
  },
  {
    title: 'veja sua evolução',
    mark: '.',
    body: 'O treino funciona sem conta e sem internet. Tudo fica neste celular, então salve um backup de vez em quando.',
    art: <TabsArt />,
  },
];

/** Tutorial: abre sozinho no primeiro uso (ver `tutorialSeen`) e fica em Ajustes › ajuda. */
export default function Tutorial() {
  const db = useSQLiteContext();
  const { width } = useWindowDimensions();
  const scroll = useRef<ScrollViewInstance>(null);
  const [page, setPage] = useState(0);
  const leaving = useRef(false);
  const last = page === PAGES.length - 1;

  const go = useCallback((to: number) => {
    setPage(to);
    scroll.current?.scrollTo({ x: to * width, animated: true });
  }, [width]);

  const leave = useCallback(async () => {
    if (leaving.current) return;
    leaving.current = true;
    // grava antes de sair: a aba Treinar lê isto ao voltar e abriria o tutorial de novo
    await setSetting(db, 'tutorialSeen', true).catch(() => {});
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, [db]);

  // Voltar do Android: uma página de cada vez; na primeira, sai.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (page > 0) go(page - 1);
      else leave();
      return true;
    });
    return () => sub.remove();
  }, [page, go, leave]);

  return (
    <SafeAreaView style={s.screen}>
      <View style={st.top}>
        <Text style={st.brand}>
          k<Text style={{ color: colors.grey }}>arg</Text>o
        </Text>
        {!last && <LinkText muted onPress={leave}>pular</LinkText>}
      </View>

      <ScrollView
        ref={scroll}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => setPage(Math.min(PAGES.length - 1, Math.max(0, Math.round(e.nativeEvent.contentOffset.x / width))))}
        style={{ flex: 1 }}
      >
        {PAGES.map((p, i) => (
          <ScrollView
            key={p.title}
            style={{ width }}
            contentContainerStyle={st.page}
            showsVerticalScrollIndicator={false}
            accessibilityElementsHidden={i !== page}
            importantForAccessibility={i === page ? 'auto' : 'no-hide-descendants'}
          >
            {/* desenho: só ilustra o que o texto diz */}
            <View style={st.art} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              {p.art}
            </View>
            <View style={st.text}>
              <Text style={s.title} accessibilityRole="header">
                {p.title}
                <Text style={{ color: colors.acaiLight }}>{p.mark}</Text>
              </Text>
              <Text style={st.body}>{p.body}</Text>
            </View>
          </ScrollView>
        ))}
      </ScrollView>

      <View style={st.foot}>
        <View style={st.dots} accessible accessibilityLabel={`Página ${page + 1} de ${PAGES.length}`}>
          {PAGES.map((p, i) => <View key={p.title} style={[st.dot, i === page && st.dotOn]} />)}
        </View>
        <BigButton title={last ? 'Pronto' : 'Continuar'} onPress={() => (last ? leave() : go(page + 1))} />
      </View>
    </SafeAreaView>
  );
}

// ---------- desenhos: pedaços das telas de verdade, em versão simples ----------

function FichaArt() {
  const routines = [['A', 'Peito e tríceps'], ['B', 'Costas e bíceps'], ['C', 'Pernas']];
  return routines.map(([code, name], i) => (
    <View key={code} style={[st.row, i === 0 && { borderColor: colors.acaiLight }]}>
      <View style={[st.tile, i > 0 && { backgroundColor: colors.card2 }]}>
        <Text style={[st.tileText, i > 0 && { color: colors.text2 }]}>{code}</Text>
      </View>
      <Text style={[st.rowName, { flex: 1 }]}>{name}</Text>
      {i === 0 && <Text style={st.accent}>próximo</Text>}
    </View>
  ));
}

function ButtonArt() {
  const c = 2 * Math.PI * 44;
  return (
    <View style={{ flexDirection: 'row', gap: 12 }}>
      <View style={st.half}>
        <View style={st.clockBox}>
          <Text style={st.clock}>0:38</Text>
          <Muted style={st.small}>na série</Muted>
        </View>
        <View style={[st.button, { backgroundColor: colors.acai }]}>
          <Text style={[st.buttonText, { color: colors.white }]}>Iniciar descanso</Text>
        </View>
      </View>
      <View style={st.half}>
        <View style={st.clockBox}>
          <Svg width={124} height={124} viewBox="-50 -50 100 100" style={StyleSheet.absoluteFill}>
            <Circle r={44} fill="none" stroke={colors.line} strokeWidth={5} />
            <Circle r={44} fill="none" stroke={colors.acaiLight} strokeWidth={5} strokeDasharray={`${c * 0.7} ${c}`} strokeLinecap="round" transform="rotate(-90)" />
          </Svg>
          <Text style={st.clock}>1:03</Text>
          <Muted style={st.small}>de 1:30</Muted>
        </View>
        <View style={[st.button, { backgroundColor: colors.text }]}>
          <Text style={[st.buttonText, { color: colors.bg }]}>Iniciar série</Text>
        </View>
      </View>
    </View>
  );
}

function LoadArt() {
  return [['22,5', 'kg'], ['12', 'reps']].map(([value, unit]) => (
    <View key={unit} style={st.stepper}>
      <View style={st.step}><Text style={st.sign}>−</Text></View>
      <Text style={st.value}>{value}<Text style={st.unit}> {unit}</Text></Text>
      <View style={st.step}><Text style={st.sign}>+</Text></View>
    </View>
  ));
}

function SwapArt() {
  return (
    <>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <View style={st.pill}><Text style={st.accent}>≡  lista · 2 de 6</Text></View>
        <View style={st.pill}><Text style={st.accent}>⋯  opções</Text></View>
      </View>
      <View style={[st.row, { flexDirection: 'column', alignItems: 'stretch', gap: 12 }]}>
        <Text style={st.exercise}>Supino reto com barra</Text>
        <View style={st.swap}><Text style={st.accent}>⇄  trocar exercício</Text></View>
      </View>
    </>
  );
}

function TabsArt() {
  const tabs = [
    ['historico', 'Histórico', 'os dias que você treinou e o resumo'],
    ['exercicios', 'Exercícios', 'a carga de cada exercício ao longo do tempo'],
    ['grupos', 'Grupos', 'o progresso dos seus amigos, se você quiser'],
    ['ajustes', 'Ajustes', 'backup e este tutorial'],
  ] as const;
  return tabs.map(([icon, title, detail]) => (
    <View key={icon} style={st.row}>
      <View style={st.tile}><Icon name={icon} color={colors.lilac} /></View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={st.rowName}>{title}</Text>
        <Muted style={st.small}>{detail}</Muted>
      </View>
    </View>
  ));
}

const st = StyleSheet.create({
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 12, minHeight: 44 },
  brand: { fontFamily: fonts.brand, fontSize: 20, color: colors.text, letterSpacing: -0.5 },
  page: { flexGrow: 1, paddingHorizontal: 20, paddingVertical: 16, gap: 24 },
  art: { flexGrow: 1, gap: 10, justifyContent: 'center' },
  /** altura mínima: o título fica no mesmo lugar em todas as páginas */
  text: { gap: 10, minHeight: 170 },
  body: { fontFamily: fonts.text, fontSize: 16, lineHeight: 24, color: colors.text2 },
  foot: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12, gap: 18 },
  dots: { flexDirection: 'row', alignSelf: 'center', gap: 8 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.line },
  dotOn: { width: 24, backgroundColor: colors.acaiLight },

  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card },
  rowName: { fontFamily: fonts.textSemi, fontSize: 15, color: colors.text },
  tile: { width: 44, height: 44, borderRadius: 12, backgroundColor: colors.acaiBg, alignItems: 'center', justifyContent: 'center' },
  tileText: { fontFamily: fonts.num, fontSize: 18, color: colors.lilac },
  accent: { fontFamily: fonts.textSemi, fontSize: 13, color: colors.lilac },
  small: { fontSize: 12 },
  half: { flex: 1, alignItems: 'center', gap: 18 },
  clockBox: { width: 124, height: 124, alignItems: 'center', justifyContent: 'center' },
  clock: { fontFamily: fonts.num, fontSize: 32, letterSpacing: -0.8, color: colors.text, fontVariant: ['tabular-nums'] },
  button: { alignSelf: 'stretch', minHeight: 48, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  buttonText: { fontFamily: fonts.textBold, fontSize: 14, textAlign: 'center' },
  stepper: { flexDirection: 'row', alignItems: 'center', padding: 8, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card },
  step: { width: 60, height: 60, borderRadius: 16, backgroundColor: colors.card2, alignItems: 'center', justifyContent: 'center' },
  sign: { fontFamily: fonts.textSemi, fontSize: 28, color: colors.text },
  value: { flex: 1, textAlign: 'center', fontFamily: fonts.num, fontSize: 38, letterSpacing: -1, color: colors.text },
  unit: { fontFamily: fonts.text, fontSize: 14, letterSpacing: 0, color: colors.grey },
  pill: { borderRadius: 999, borderWidth: 1, borderColor: colors.acai, backgroundColor: colors.acaiBg, paddingHorizontal: 14, paddingVertical: 11 },
  exercise: { fontFamily: fonts.num, fontSize: 22, letterSpacing: -0.5, color: colors.text },
  swap: { minHeight: 48, borderRadius: radius.md, borderWidth: 1, borderColor: colors.acai, backgroundColor: colors.acaiBg, alignItems: 'center', justifyContent: 'center' },
});
