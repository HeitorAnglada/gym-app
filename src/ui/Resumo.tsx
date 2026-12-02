/**
 * Resumo do Histórico (aba "resumo"): semana ou mês, com treinos contra a meta, sequência,
 * séries por grupo muscular, recordes, tempo e séries feitas. Tocar num grupo abre /grupo/[id].
 */
import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Svg, { G, Line, Rect, Text as SvgText } from 'react-native-svg';

import { MUSCLE_LABEL } from '../data/catalog.ts';
import { loadResumo, type ResumoData } from '../db/resumo.ts';
import { addDays, dayMonth, MONTH_LONG, sameDay, startOfWeek, WEEKDAY_LONG, WEEKDAY_SHORT } from '../domain/dates.ts';
import { formatLoad } from '../domain/editing.ts';
import {
  formatDecimal, formatDuration, lastWeeks, periodAt, SETS_BAND, streak, summarize, weeksOfMonth, type GroupVolume, type Period, type PeriodKind, type PeriodRecord,
} from '../domain/resumo.ts';
import { Card, EmptyState, Label, Muted, s } from './components.tsx';
import { Text } from './text.tsx';
import { colors, fonts } from './theme.ts';

export const MUSCLE_ORDER = Object.keys(MUSCLE_LABEL);
export const muscleName = (m: string) => (MUSCLE_LABEL as Record<string, string>)[m]?.toLowerCase() ?? m;
const MONTH_SHORT = MONTH_LONG.map((m) => m.slice(0, 3));

function periodLabel(p: Period, today: Date): string {
  if (p.kind === 'mes') return MONTH_LONG[p.from.getMonth()] + (p.from.getFullYear() !== today.getFullYear() ? ` ${p.from.getFullYear()}` : '');
  const end = addDays(p.to, -1);
  const a = p.from.getMonth() === end.getMonth() ? `${p.from.getDate()}` : `${p.from.getDate()} ${MONTH_SHORT[p.from.getMonth()]}`;
  return `${a} – ${end.getDate()} ${MONTH_SHORT[end.getMonth()]}`;
}

export function Resumo() {
  const db = useSQLiteContext();
  const [data, setData] = useState<ResumoData | null>(null);
  const [kind, setKind] = useState<PeriodKind>('semana');
  const [offset, setOffset] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      loadResumo(db).then((d) => {
        if (!alive) return;
        setNowMs(Date.now());
        setData(d);
      });
      return () => {
        alive = false;
      };
    }, [db]),
  );

  if (!data) return null;
  const today = new Date(nowMs);
  if (data.workouts.length === 0) {
    return <EmptyState title="Ainda sem treinos" body="Depois do primeiro treino finalizado aparecem aqui a meta da semana, as séries por grupo muscular e os recordes." />;
  }

  const p = periodAt(kind, today, offset);
  const sum = summarize(data.workouts, data.sets, p, today, data.weekGoal, MUSCLE_ORDER);
  const count = sum.workouts.length;
  const isNow = offset === 0;

  return (
    <View style={{ gap: 12 }}>
      <View style={st.kinds}>
        {(['semana', 'mes'] as const).map((k) => (
          <Pressable key={k} onPress={() => { setKind(k); setOffset(0); }} style={[st.kind, kind === k && st.kindOn]} accessibilityRole="button" accessibilityState={{ selected: kind === k }}>
            <Text style={[st.kindText, kind === k && { color: colors.text }]}>{k === 'semana' ? 'semana' : 'mês'}</Text>
          </Pressable>
        ))}
      </View>
      <View style={st.nav}>
        <Pressable hitSlop={14} onPress={() => setOffset((o) => o - 1)} accessibilityLabel="Período anterior"><Text style={st.arrow}>‹</Text></Pressable>
        <Text style={st.navText}>{periodLabel(p, today)}</Text>
        <Pressable hitSlop={14} disabled={isNow} onPress={() => setOffset((o) => Math.min(0, o + 1))} accessibilityLabel="Próximo período">
          <Text style={[st.arrow, isNow && { opacity: 0.25 }]}>›</Text>
        </Pressable>
      </View>

      <Card highlight style={{ gap: 10 }}>
        <View style={st.cardTop}><Label>treinos</Label><Muted>meta {sum.goal}</Muted></View>
        <Text style={st.big}>{count}<Text style={st.bigSmall}>  de {sum.goal}</Text></Text>
        {kind === 'semana' ? (
          <WeekDays p={p} today={today} workouts={sum.workouts} />
        ) : (
          <View style={st.bar}><View style={[st.barFill, { width: `${Math.min(100, (count / Math.max(1, sum.goal)) * 100)}%` }]} /></View>
        )}
        <Muted>{goalLine(kind, p, today, count, sum.goal, sum.previousCount, data)}</Muted>
      </Card>

      {kind === 'semana' ? <StreakCard data={data} today={today} offset={offset} /> : <MonthWeeks data={data} p={p} goal={data.weekGoal} />}

      <GroupsCard groups={sum.groups} kind={kind} />

      <RecordsCard records={sum.records} kind={kind} />

      <View style={st.minis}>
        <Card style={st.mini}>
          <Label>tempo</Label>
          <Text style={st.miniNum}>{formatDuration(sum.minutes)}</Text>
          <Muted style={st.small}>{count ? `média ${sum.avgMinutes} min` : 'sem treinos'}</Muted>
        </Card>
        <Card style={st.mini}>
          <Label>séries feitas</Label>
          <Text style={st.miniNum}>{sum.done}<Text style={st.miniOf}> / {sum.planned}</Text></Text>
          <View style={st.bar}><View style={[st.barFill, { width: `${sum.planned ? (sum.done / sum.planned) * 100 : 0}%` }]} /></View>
          <Muted style={st.small}>{sum.planned ? `${Math.round((sum.done / sum.planned) * 100)}%` : '–'}{sum.planned > sum.done ? ` · ${sum.planned - sum.done} não feitas` : ''}</Muted>
        </Card>
      </View>
    </View>
  );
}

function goalLine(kind: PeriodKind, p: Period, today: Date, count: number, goal: number, prev: number, data: ResumoData): string {
  if (kind === 'semana') {
    const isCurrent = today >= p.from && today < p.to;
    if (count >= goal) return isCurrent ? 'Meta da semana batida.' : 'Meta batida nessa semana.';
    if (!isCurrent) return `Faltou ${goal - count} para a meta.`;
    const daysLeft = Math.round((p.to.getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / 86400000);
    const left = goal - count;
    return `Falta${left > 1 ? 'm' : ''} ${left}. ${daysLeft > 1 ? `Restam ${daysLeft} dias, contando hoje.` : 'Hoje é o último dia da semana.'}`;
  }
  const weeks = weeksOfMonth(data.workouts, p).filter((w) => (w.to.getTime() - w.from.getTime()) / 86400000 >= 7 && w.to <= addDays(today, 1));
  const hit = weeks.filter((w) => w.count >= data.weekGoal).length;
  const prevName = MONTH_LONG[(p.from.getMonth() + 11) % 12];
  return `${weeks.length ? `${hit} de ${weeks.length} semanas completas batendo a meta. ` : ''}${prevName.replace(/^./, (c) => c.toUpperCase())}: ${prev} ${prev === 1 ? 'treino' : 'treinos'}.`;
}

function WeekDays({ p, today, workouts }: { p: Period; today: Date; workouts: { started_at: string; code: string | null }[] }) {
  return (
    <View style={st.week}>
      {Array.from({ length: 7 }, (_, i) => {
        const d = addDays(p.from, i);
        const done = workouts.filter((w) => sameDay(new Date(w.started_at), d));
        const isToday = sameDay(d, today);
        return (
          <View key={i} style={st.day}>
            <View style={[st.dayBox, done.length > 0 && { backgroundColor: colors.acai }, isToday && st.today]}>
              <Text style={[st.dayText, done.length > 0 && { color: colors.white }]}>{done.length ? (done[0].code ?? '✓') : ''}</Text>
            </View>
            <Text style={st.dayLabel}>{WEEKDAY_SHORT[d.getDay()]}</Text>
          </View>
        );
      })}
    </View>
  );
}

function StreakCard({ data, today, offset }: { data: ResumoData; today: Date; offset: number }) {
  const ref = addDays(today, offset * 7);
  const st8 = streak(data.workouts.filter((w) => new Date(w.started_at) < addDays(startOfWeek(ref), 7)), ref, data.weekGoal);
  const weeks = lastWeeks(data.workouts, ref, 8);
  const goal = Math.max(1, data.weekGoal);
  return (
    <Card style={{ gap: 10 }}>
      <View style={st.cardTop}><Label>sequência</Label><Muted>semanas com {goal}+</Muted></View>
      <Text style={st.big}>{st8.current}<Text style={st.bigSmall}>  {st8.current === 1 ? 'semana' : 'semanas'}</Text></Text>
      <View style={st.seq}>
        {weeks.map((w, i) => {
          const last = i === weeks.length - 1;
          const ok = w.count >= goal;
          return (
            <View key={i} style={st.seqItem}>
              <View style={[st.seqBox, ok ? { backgroundColor: colors.acaiLight } : last && offset === 0 ? st.seqOpen : st.seqMiss]}>
                {last && offset === 0 && !ok && <View style={[st.seqPart, { height: `${(w.count / goal) * 100}%` }]} />}
              </View>
              <Text style={st.seqLabel}>{last && offset === 0 ? 'agora' : dayMonth(w.monday).replace(/^0/, '').replace('/0', '/')}</Text>
            </View>
          );
        })}
      </View>
      <Muted>
        {st8.best > st8.current ? `Recorde: ${st8.best} semanas seguidas.` : st8.current > 1 ? 'É a sua maior sequência.' : 'Bata a meta em semanas seguidas para a sequência crescer.'}
      </Muted>
    </Card>
  );
}

function useWidth(): [number, (e: LayoutChangeEvent) => void] {
  const [w, setW] = useState(0);
  return [w, (e) => setW(Math.round(e.nativeEvent.layout.width))];
}

function MonthWeeks({ data, p, goal }: { data: ResumoData; p: Period; goal: number }) {
  const [w, onLayout] = useWidth();
  const weeks = weeksOfMonth(data.workouts, p);
  const max = Math.max(goal + 1, ...weeks.map((x) => x.count));
  const h = 120, l = 46, r = 4, top = 14, bottom = 22;
  const Y = (v: number) => top + (h - top - bottom) * (1 - v / max);
  const cw = (w - l - r) / Math.max(1, weeks.length);
  return (
    <Card>
      <Label>treinos por semana</Label>
      <View onLayout={onLayout}>
        {w > 0 && (
          <Svg width={w} height={h}>
            <Line x1={l} x2={w - r} y1={Y(0)} y2={Y(0)} stroke={colors.line} strokeWidth={1} />
            <Line x1={l} x2={w - r} y1={Y(goal)} y2={Y(goal)} stroke={colors.lilac} strokeOpacity={0.6} strokeWidth={1} strokeDasharray="3 3" />
            <SvgText fontFamily={fonts.text} x={l - 6} y={Y(goal) + 3} fill={colors.grey} fontSize={10} textAnchor="end">meta {goal}</SvgText>
            {weeks.map((x, i) => {
              const cx = l + cw * i + cw / 2;
              const bw = Math.min(28, cw * 0.6);
              const full = (x.to.getTime() - x.from.getTime()) / 86400000 >= 7;
              const label = `${x.from.getDate()}${full || addDays(x.to, -1).getDate() !== x.from.getDate() ? `–${addDays(x.to, -1).getDate()}` : ''}`;
              return (
                <G key={i}>
                  {x.count > 0 ? (
                    <Rect x={cx - bw / 2} y={Y(x.count)} width={bw} height={Y(0) - Y(x.count)} rx={5} fill={x.count >= goal ? colors.acaiLight : full ? colors.orange : colors.acai} />
                  ) : (
                    <Rect x={cx - bw / 2} y={Y(0) - 3} width={bw} height={3} rx={1.5} fill={colors.line} />
                  )}
                  {x.count > 0 && <SvgText fontFamily={fonts.text} x={cx} y={Y(x.count) - 4} fill={colors.text} fontSize={11} textAnchor="middle">{x.count}</SvgText>}
                  <SvgText fontFamily={fonts.text} x={cx} y={h - 6} fill={colors.grey} fontSize={10} textAnchor="middle">{label}</SvgText>
                </G>
              );
            })}
          </Svg>
        )}
      </View>
    </Card>
  );
}

/** Barra de séries com a faixa de referência e o risquinho do período anterior. */
export function SetsBar({ value, previous, max }: { value: number; previous?: number; max: number }) {
  const pct = (v: number) => `${Math.min(100, (v / max) * 100)}%` as const;
  return (
    <View style={st.track}>
      <View style={[st.band, { left: pct(SETS_BAND.min), width: `${((SETS_BAND.max - SETS_BAND.min) / max) * 100}%` }]} />
      <View style={[st.fill, { width: pct(value), backgroundColor: value < SETS_BAND.min ? colors.orange : colors.acaiLight }]} />
      {previous != null && previous > 0 && <View style={[st.tick, { left: pct(previous) }]} />}
    </View>
  );
}

function GroupsCard({ groups, kind }: { groups: GroupVolume[]; kind: PeriodKind }) {
  const max = Math.max(24, ...groups.map((g) => Math.ceil(Math.max(g.sets, g.previous) + 2)));
  return (
    <Card style={{ gap: 10 }}>
      <View style={st.cardTop}><Label>{kind === 'semana' ? 'séries por grupo' : 'séries por semana · média'}</Label></View>
      {groups.length === 0 ? (
        <Muted>Nenhuma série neste período.</Muted>
      ) : (
        groups.map((g) => (
          <Pressable key={g.muscle} onPress={() => router.push({ pathname: '/grupo/[id]', params: { id: g.muscle } })} style={st.groupRow} accessibilityRole="button" accessibilityLabel={`${muscleName(g.muscle)}, ${formatDecimal(g.sets)} séries`}>
            <Text style={st.groupName} numberOfLines={1}>{muscleName(g.muscle)}</Text>
            <View style={{ flex: 1 }}><SetsBar value={g.sets} previous={g.previous} max={max} /></View>
            <Text style={st.groupNum}>{formatDecimal(g.sets)}</Text>
          </Pressable>
        ))
      )}
      <View style={st.legend}>
        <View style={st.legendItem}><View style={st.legendBand} /><Muted style={st.small}>faixa {SETS_BAND.min}–{SETS_BAND.max}</Muted></View>
        <View style={st.legendItem}><View style={st.legendTick} /><Muted style={st.small}>{kind === 'semana' ? 'semana anterior' : 'mês anterior'}</Muted></View>
      </View>
      <Muted style={st.small}>Séries feitas, contadas no grupo principal de cada exercício. Toque num grupo para ver as últimas semanas.</Muted>
    </Card>
  );
}

function RecordsCard({ records, kind }: { records: PeriodRecord[]; kind: PeriodKind }) {
  const [all, setAll] = useState(false);
  const shown = all ? records : records.slice(0, 5);
  return (
    <Card style={{ gap: 4 }}>
      <View style={st.cardTop}><Label>{kind === 'semana' ? 'recordes da semana' : 'recordes do mês'}</Label><Muted>{records.length || ''}</Muted></View>
      {records.length === 0 ? (
        <Muted>Nenhuma carga nova neste período.</Muted>
      ) : (
        shown.map((r, i) => {
          const d = new Date(r.started_at);
          return (
            <Pressable key={r.exercise_id} onPress={() => router.push({ pathname: '/exercicio/[id]', params: { id: r.exercise_id } })} style={[st.rec, i > 0 && st.recLine]}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={st.recName} numberOfLines={1}>{r.name}</Text>
                <Muted style={st.small}>{kind === 'semana' ? WEEKDAY_LONG[d.getDay()] : dayMonth(d)}</Muted>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={st.recLoad}>{formatLoad(r.load)} kg × {r.reps}</Text>
                <Text style={st.recDelta}>+{formatLoad(r.delta)} kg</Text>
              </View>
            </Pressable>
          );
        })
      )}
      {records.length > 5 && (
        <Pressable onPress={() => setAll((v) => !v)} hitSlop={8} style={{ paddingTop: 6 }}>
          <Text style={s.link}>{all ? 'mostrar menos' : `ver mais ${records.length - 5}`}</Text>
        </Pressable>
      )}
    </Card>
  );
}

const st = StyleSheet.create({
  kinds: { flexDirection: 'row', gap: 6 },
  kind: { flex: 1, borderWidth: 1, borderColor: colors.line, borderRadius: 10, paddingVertical: 7, alignItems: 'center' },
  kindOn: { backgroundColor: colors.card2 },
  kindText: { fontFamily: fonts.textSemi, fontSize: 13, color: colors.text2 },
  nav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 },
  navText: { fontFamily: fonts.textSemi, fontSize: 14, color: colors.text },
  arrow: { fontFamily: fonts.num, fontSize: 22, color: colors.lilac, paddingHorizontal: 6 },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  big: { fontFamily: fonts.num, fontSize: 46, letterSpacing: -1.4, color: colors.text, lineHeight: 50, fontVariant: ['tabular-nums'] },
  bigSmall: { fontFamily: fonts.num, fontSize: 18, letterSpacing: 0, color: colors.text2 },
  bar: { height: 6, borderRadius: 3, backgroundColor: colors.card2, overflow: 'hidden' },
  barFill: { height: '100%', backgroundColor: colors.acaiLight },
  week: { flexDirection: 'row', gap: 6 },
  day: { flex: 1, alignItems: 'center', gap: 4 },
  dayBox: { width: '100%', maxWidth: 38, aspectRatio: 1, borderRadius: 10, backgroundColor: colors.card2, alignItems: 'center', justifyContent: 'center' },
  dayText: { fontFamily: fonts.num, fontSize: 12, color: colors.text2 },
  today: { borderWidth: 2, borderColor: colors.lilac },
  dayLabel: { fontFamily: fonts.text, fontSize: 11, color: colors.grey },
  seq: { flexDirection: 'row', gap: 5 },
  seqItem: { flex: 1, alignItems: 'center', gap: 4 },
  seqBox: { width: '100%', height: 24, borderRadius: 6, overflow: 'hidden', justifyContent: 'flex-end' },
  seqMiss: { borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#444' },
  seqOpen: { borderWidth: 1.5, borderColor: colors.lilac, backgroundColor: colors.acaiBg },
  seqPart: { width: '100%', backgroundColor: colors.acai },
  seqLabel: { fontFamily: fonts.text, fontSize: 9, color: colors.grey },
  groupRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 3 },
  groupName: { width: 84, fontFamily: fonts.text, fontSize: 12, color: colors.text2 },
  groupNum: { width: 30, textAlign: 'right', fontFamily: fonts.num, fontSize: 13, color: colors.text, fontVariant: ['tabular-nums'] },
  track: { height: 12, borderRadius: 4, backgroundColor: colors.card2 },
  band: { position: 'absolute', top: 0, bottom: 0, backgroundColor: 'rgba(155,85,204,0.14)', borderLeftWidth: 1, borderRightWidth: 1, borderColor: 'rgba(210,155,245,0.35)' },
  fill: { position: 'absolute', left: 0, top: 2, bottom: 2, borderRadius: 3 },
  tick: { position: 'absolute', top: -3, bottom: -3, width: 2, marginLeft: -1, borderRadius: 1, backgroundColor: colors.text2 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendBand: { width: 12, height: 8, borderRadius: 2, backgroundColor: 'rgba(155,85,204,0.25)', borderWidth: 1, borderColor: 'rgba(210,155,245,0.45)' },
  legendTick: { width: 2, height: 10, borderRadius: 1, backgroundColor: colors.text2 },
  small: { fontSize: 11, color: colors.grey },
  rec: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
  recLine: { borderTopWidth: 1, borderTopColor: colors.line },
  recName: { fontFamily: fonts.textSemi, fontSize: 13, color: colors.text },
  recLoad: { fontFamily: fonts.num, fontSize: 14, color: colors.lilac, fontVariant: ['tabular-nums'] },
  recDelta: { fontFamily: fonts.text, fontSize: 11, color: colors.green },
  minis: { flexDirection: 'row', gap: 10 },
  mini: { flex: 1, padding: 14, gap: 4 },
  miniNum: { fontFamily: fonts.num, fontSize: 26, letterSpacing: -0.6, color: colors.text, fontVariant: ['tabular-nums'] },
  miniOf: { fontSize: 13, color: colors.text2, letterSpacing: 0 },
});
