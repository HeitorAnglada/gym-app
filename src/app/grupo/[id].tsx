import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Svg, { G, Line, Rect, Text as SvgText } from 'react-native-svg';
import { SafeAreaView } from 'react-native-safe-area-context';

import { loadResumo, type ResumoData } from '../../db/resumo.ts';
import { addDays, dayMonth } from '../../domain/dates.ts';
import { formatLoad } from '../../domain/editing.ts';
import { formatDecimal, groupBests, groupExercises, groupWeeks, SETS_BAND } from '../../domain/resumo.ts';
import { Card, Label, LinkText, Muted, s } from '../../ui/components.tsx';
import { muscleName } from '../../ui/Resumo.tsx';
import { Text } from '../../ui/text.tsx';
import { colors, fonts } from '../../ui/theme.ts';

const WEEKS = 8;

/** Um grupo muscular no resumo: séries por semana, de quais exercícios vêm e os recordes. */
export default function Grupo() {
  const db = useSQLiteContext();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [data, setData] = useState<ResumoData | null>(null);
  const [w, setW] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useFocusEffect(
    useCallback(() => {
      loadResumo(db).then((d) => {
        setNowMs(Date.now());
        setData(d);
      });
    }, [db]),
  );

  const today = new Date(nowMs);
  const weeks = data ? groupWeeks(data.sets, id, today, WEEKS) : [];
  const past = weeks.slice(0, -1).filter((x) => x.count > 0);
  const avg = past.length ? past.reduce((sum, x) => sum + x.count, 0) / past.length : 0;
  const from4 = addDays(weeks[0]?.monday ?? today, (WEEKS - 4) * 7);
  const exercises = data ? groupExercises(data.sets, id, from4) : [];
  const bests = data ? groupBests(data.sets, id).slice(0, 5) : [];

  const h = 150, l = 26, r = 4, top = 10, bottom = 22;
  const max = Math.max(SETS_BAND.max + 2, ...weeks.map((x) => x.count + 2));
  const Y = (v: number) => top + (h - top - bottom) * (1 - v / max);
  const cw = (w - l - r) / WEEKS;

  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={s.pad}>
        <View><LinkText onPress={() => router.back()}>‹ resumo</LinkText></View>
        <Text style={st.title}>{muscleName(id)}<Text style={{ color: colors.acaiLight }}>.</Text></Text>

        <Card style={{ gap: 10 }}>
          <View style={st.cardTop}><Label>séries por semana</Label><Muted>{WEEKS} semanas</Muted></View>
          <View onLayout={(e) => setW(Math.round(e.nativeEvent.layout.width))}>
            {w > 0 && data && (
              <Svg width={w} height={h}>
                <Rect x={l} y={Y(SETS_BAND.max)} width={w - l - r} height={Y(SETS_BAND.min) - Y(SETS_BAND.max)} fill={colors.acaiLight} fillOpacity={0.12} />
                {[0, SETS_BAND.min, SETS_BAND.max].map((v) => (
                  <G key={v}>
                    <Line x1={l} x2={w - r} y1={Y(v)} y2={Y(v)} stroke={colors.line} strokeWidth={1} />
                    <SvgText fontFamily={fonts.text} x={l - 5} y={Y(v) + 3} fill={colors.grey} fontSize={10} textAnchor="end">{v}</SvgText>
                  </G>
                ))}
                {weeks.map((x, i) => {
                  const cx = l + cw * i + cw / 2;
                  const bw = Math.min(20, cw * 0.6);
                  const last = i === WEEKS - 1;
                  return (
                    <G key={i}>
                      {x.count > 0 ? (
                        <Rect x={cx - bw / 2} y={Y(x.count)} width={bw} height={Y(0) - Y(x.count)} rx={4} fill={last ? colors.acai : x.count >= SETS_BAND.min ? colors.acaiLight : colors.orange} />
                      ) : (
                        <Rect x={cx - bw / 2} y={Y(0) - 3} width={bw} height={3} rx={1.5} fill={colors.line} />
                      )}
                      <SvgText fontFamily={fonts.text} x={cx} y={h - 6} fill={colors.grey} fontSize={9} textAnchor="middle">{last ? 'agora' : dayMonth(x.monday).slice(0, 5)}</SvgText>
                    </G>
                  );
                })}
              </Svg>
            )}
          </View>
          <Muted>
            {past.length === 0
              ? 'Ainda sem séries deste grupo nas últimas semanas.'
              : `Média de ${formatDecimal(avg)} séries nas semanas em que treinou. ${avg < SETS_BAND.min ? `Abaixo da faixa de ${SETS_BAND.min}–${SETS_BAND.max}.` : avg > SETS_BAND.max ? `Acima da faixa de ${SETS_BAND.min}–${SETS_BAND.max}.` : `Dentro da faixa de ${SETS_BAND.min}–${SETS_BAND.max}.`}`}
          </Muted>
        </Card>

        <Card style={{ gap: 8 }}>
          <View style={st.cardTop}><Label>de onde vem</Label><Muted>últimas 4 semanas</Muted></View>
          {exercises.length === 0 ? (
            <Muted>Nenhuma série nas últimas 4 semanas.</Muted>
          ) : (
            exercises.map((e) => (
              <Pressable key={e.exercise_id} style={st.row} onPress={() => router.push({ pathname: '/exercicio/[id]', params: { id: e.exercise_id } })}>
                <Text style={st.rowName} numberOfLines={1}>{e.name}</Text>
                <Text style={st.rowNum}>{e.sets} {e.sets === 1 ? 'série' : 'séries'}</Text>
              </Pressable>
            ))
          )}
        </Card>

        {bests.length > 0 && (
          <Card style={{ gap: 4 }}>
            <Label>recordes</Label>
            {bests.map((b, i) => (
              <Pressable key={b.exercise_id} style={[st.rec, i > 0 && st.recLine]} onPress={() => router.push({ pathname: '/exercicio/[id]', params: { id: b.exercise_id } })}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={st.recName} numberOfLines={1}>{b.name}</Text>
                  <Muted style={st.small}>{dayMonth(new Date(b.started_at))}</Muted>
                </View>
                <Text style={st.recLoad}>{formatLoad(b.load)} kg × {b.reps}</Text>
              </Pressable>
            ))}
          </Card>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  title: { fontFamily: fonts.num, fontSize: 30, letterSpacing: -0.9, color: colors.text },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  rowName: { flex: 1, fontFamily: fonts.text, fontSize: 13, color: colors.text2 },
  rowNum: { fontFamily: fonts.textSemi, fontSize: 13, color: colors.text, fontVariant: ['tabular-nums'] },
  rec: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  recLine: { borderTopWidth: 1, borderTopColor: colors.line },
  recName: { fontFamily: fonts.textSemi, fontSize: 13, color: colors.text },
  recLoad: { fontFamily: fonts.num, fontSize: 14, color: colors.lilac, fontVariant: ['tabular-nums'] },
  small: { fontSize: 11, color: colors.grey },
});
