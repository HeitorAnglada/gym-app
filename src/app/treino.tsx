import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';

import { listSubstitutes, setExerciseStep } from '../db/editing.ts';
import { getSettings, setSetting, type Settings } from '../db/settings.ts';
import {
  addSet, changeRest, currentExercise, endSet, goToExercise, moveOn, nextValues, nudgeRunningRest, removeSet, setNext, startSet, targetOf, toggleSkip,
} from '../db/treino.ts';
import {
  deleteSet, deleteWorkout, exerciseOutlook, exerciseSessions, finishWorkout, loadWorkout, setExerciseNote, swapExercise, updateSet,
  type ExerciseOutlook, type SetRow, type WorkoutData, type WorkoutExerciseRow,
} from '../db/workout.ts';
import { dayMonth } from '../domain/dates.ts';
import { formatLoad, parseLoad, parseStep, STEP_OPTIONS } from '../domain/editing.ts';
import { addLoad } from '../domain/progression.ts';
import { formatClock } from '../domain/rest.ts';
import { afterSet, describeSets, plannedSets, upcoming } from '../domain/session.ts';
import { leaveFriend, sendToFriend } from '../nuvem/agora.ts';
import { askPermission, buzz, cancelRestEnd, clearOngoing, restEndNow, scheduleRestEnd, setupAlerts } from '../ui/alerts.ts';
import { onLiveAction, syncLive } from '../ui/aoVivo.ts';
import { BigButton, Chips, Field, Input, Label, LinkText, Muted, Option, PriorityBar, priorityLabel, Sheet, SheetActions, Stepper, s } from '../ui/components.tsx';
import { DuoStrip } from '../ui/Dupla.tsx';
import { MovementAnimation } from '../ui/MovementAnimation.tsx';
import { MusicBar } from '../ui/MusicBar.tsx';
import { colors, fonts, radius } from '../ui/theme.ts';
import { Text } from '../ui/text.tsx';
import { showDialog } from '../ui/dialog.tsx';

type SheetName = null | 'lista' | 'trocar' | 'menu' | 'nota' | 'descanso' | 'carga' | { set: SetRow; step: number };

interface SwapOption {
  exerciseId: string;
  name: string;
  initialLoad: number | null;
  main: boolean;
  last: string;
}

const range = (a: number, b: number) => (a === b ? `${a}` : `${a}–${b}`);
const elapsed = (fromIso: string | null, now: number) => (fromIso ? Math.max(0, Math.floor((now - new Date(fromIso).getTime()) / 1000)) : 0);

function clockLong(sec: number) {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s2 = String(sec % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s2}` : `${m}:${s2}`;
}

export default function Treino() {
  const db = useSQLiteContext();
  const { id } = useLocalSearchParams<{ id: string }>();
  /** undefined = carregando; null = não existe mais (apagado/descartado). */
  const [data, setData] = useState<WorkoutData | null | undefined>(undefined);
  const [outlook, setOutlook] = useState<ExerciseOutlook | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [sheet, setSheet] = useState<SheetName>(null);
  const [swapOptions, setSwapOptions] = useState<SwapOption[]>([]);
  const [noteText, setNoteText] = useState('');
  const [restEdit, setRestEdit] = useState(90);
  const [setEdit, setSetEdit] = useState({ load: 0, reps: 0 });
  const [loadText, setLoadText] = useState('');
  const [stepText, setStepText] = useState('');
  const [showMove, setShowMove] = useState(false);
  /** Nome de quem está treinando junto. */
  const [withFriend, setWithFriend] = useState<string | null>(null);
  /** Descanso (início|alvo) que já teve aviso com a tela aberta. */
  const alerted = useRef<string | null>(null);
  const permission = useRef(false);
  /** Uma ação por vez: o segundo toque enquanto a primeira grava é ignorado. */
  const busy = useRef(false);

  const reload = useCallback(async () => {
    const d = await loadWorkout(db, id);
    setData(d);
    if (d) {
      syncLive(db, d);
      sendToFriend(db, d);
    }
    return d;
  }, [db, id]);

  const act = useCallback(
    async (fn: () => Promise<unknown>) => {
      if (busy.current) return;
      busy.current = true;
      try {
        await fn();
      } catch (e) {
        showDialog('Não consegui salvar', (e as Error).message);
      } finally {
        await reload().catch(() => {});
        busy.current = false;
      }
    },
    [reload],
  );

  useFocusEffect(
    useCallback(() => {
      reload().then((d) => {
        if (d && d.workout.status !== 'aberto') router.replace({ pathname: '/fim/[id]', params: { id: d.workout.id } });
      });
    }, [reload]),
  );

  // relógio da tela
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);

  // ajustes, avisos, tela ligada
  useEffect(() => {
    let left = false;
    let keep = false;
    (async () => {
      const st = await getSettings(db);
      if (left) return;
      setSettings(st);
      // Uma falha aqui (tela ligada ou permissão de aviso) não pode impedir a outra.
      if (st.keepAwake) {
        keep = true;
        await activateKeepAwakeAsync('treino').catch(() => {});
        // saiu da tela enquanto ligava: desliga aqui mesmo
        if (left) deactivateKeepAwake('treino').catch(() => {});
      }
      try {
        await setupAlerts();
        permission.current = await askPermission();
        // a notificação do treino só aparece depois da permissão
        if (permission.current && !left) reload().catch(() => {});
      } catch {
        permission.current = false;
      }
    })();
    return () => {
      left = true;
      if (keep) deactivateKeepAwake('treino').catch(() => {});
    };
  }, [db, reload]);

  const workout = data?.workout;
  const exercises = data?.exercises ?? [];
  const current = data ? currentExercise(data) : null;

  // botões da notificação (tela de bloqueio) também mudam este treino
  useEffect(() => onLiveAction(() => { reload().catch(() => {}); }), [reload]);

  // o que se sabe do exercício atual
  const currentKey = current ? `${current.id}:${current.exercise_id}:${current.sets_min}:${current.reps_max}` : '';
  useEffect(() => {
    if (!current) return;
    let alive = true;
    exerciseOutlook(db, current.exercise_id, targetOf(current), current.step_kg, current.initial_load, current.workout_id).then(
      (o) => alive && setOutlook(o),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, currentKey]);

  // Aviso do fim do descanso com a tela aberta, na hora certa. O agendado (Android) pode
  // atrasar sem a permissão de alarme exato; aqui ele é trocado por um aviso imediato.
  // Só avisa se a tela viu o alvo chegar (até 3 s depois): ao voltar para a tela com o
  // descanso já passado, o aviso agendado já cuidou disso.
  const restElapsed = workout?.phase === 'descanso' ? elapsed(workout.phase_started_at, now) : 0;
  const restTarget = workout?.rest_target_sec ?? 0;
  const restKey = workout?.phase === 'descanso' ? `${workout.phase_started_at}|${restTarget}` : null;
  const nextUpName = current?.name ?? '';
  useEffect(() => {
    if (!restKey || !settings || restTarget <= 0 || restElapsed < restTarget || alerted.current === restKey) return;
    alerted.current = restKey;
    if (restElapsed - restTarget > 3 || AppState.currentState !== 'active') return;
    if (permission.current && (settings.sound || settings.vibrate)) {
      restEndNow(restTarget, nextUpName, { sound: settings.sound, vibrate: settings.vibrate, watch: settings.watch });
    } else if (settings.vibrate) {
      buzz();
    }
  }, [restKey, restElapsed, restTarget, settings, nextUpName]);

  if (data === undefined) return <SafeAreaView style={s.screen} />;
  if (!data || !workout) {
    return (
      <SafeAreaView style={[s.screen, s.pad]}>
        <Text style={st.name}>Treino não encontrado<Text style={{ color: colors.acaiLight }}>.</Text></Text>
        <Muted>Ele foi finalizado ou descartado em outro lugar.</Muted>
        <BigButton title="Voltar ao início" onPress={() => router.replace('/')} />
      </SafeAreaView>
    );
  }

  const total = exercises.length;
  const doneCount = exercises.filter((e) => e.status !== 'pendente').length;
  // em qual exercício está (o mesmo número no rodapé, na lista e no início)
  const position = Math.min(doneCount + (current ? 1 : 0), total);
  const planned = current ? plannedSets(current.sets_min, current.sets_max, current.sets_adjust) : { min: 0, max: 0 };
  const done = current?.sets.length ?? 0;
  const outcome = current ? afterSet(done, planned.min, planned.max) : 'completo';
  const { load: nextLoad, reps: nextReps } = current ? nextValues(current, outlook?.prefill) : { load: 0, reps: 8 };

  const allSets = exercises.flatMap((e) => e.sets.map((x) => ({ ...x, name: e.name, weId: e.id })));
  const lastLogged = allSets.sort((a, b) => (a.set_ended_at ?? '').localeCompare(b.set_ended_at ?? '')).at(-1) ?? null;

  /** Fora da ficha. Num treino avulso, recebido de um amigo, nenhum é. */
  const isExtra = (e: WorkoutExerciseRow) => !e.slot_id && !!workout.routine_id;

  // ---------- ações ----------

  const doStartSet = () =>
    act(async () => {
      if (await startSet(db, data)) await cancelRestEnd();
    });

  /** Registra a série com a carga e as reps da tela. `approx`: fez sem tocar em "Iniciar série". */
  const doEndSet = (approx = false) =>
    act(async () => {
      const rest = await endSet(db, data, approx);
      if (rest && settings && (settings.sound || settings.vibrate)) {
        await scheduleRestEnd(rest.seconds, rest.seconds, rest.nextName, { sound: settings.sound, vibrate: settings.vibrate, watch: settings.watch });
      }
    });

  const doMoveOn = () =>
    act(async () => {
      setSheet(null);
      if (!(await moveOn(db, data))) await cancelRestEnd();
    });

  const changeValue = (load: number, reps: number) => {
    if (!current) return;
    return act(() => setNext(db, current, load, reps));
  };

  const goTo = (we: WorkoutExerciseRow) => {
    if (workout.phase === 'serie') {
      showDialog('Série em andamento', 'Termine a série (Iniciar descanso) antes de trocar de exercício.');
      return;
    }
    setSheet(null);
    return act(() => goToExercise(db, data, we.id));
  };

  const doToggleSkip = (we: WorkoutExerciseRow) => act(() => toggleSkip(db, data, we.id));

  const finish = () => {
    const pending = exercises.filter((e) => e.status === 'pendente' && e.sets.length === 0).length;
    const go = async () => {
      if (busy.current) return;
      busy.current = true;
      try {
        setSheet(null);
        await finishWorkout(db, workout.id);
        await clearOngoing();
        router.replace({ pathname: '/fim/[id]', params: { id: workout.id } });
      } catch (e) {
        showDialog('Não consegui finalizar', (e as Error).message);
      } finally {
        busy.current = false;
      }
    };
    if (pending === 0) return go();
    showDialog('Finalizar treino?', `${pending} ${pending === 1 ? 'exercício ainda não foi feito e vai' : 'exercícios ainda não foram feitos e vão'} como pulado.`, [
      { text: 'Voltar', style: 'cancel' },
      { text: 'Finalizar', onPress: go },
    ]);
  };

  /** Cancela o treino em andamento: apaga tudo dele (nada fica no histórico). */
  const cancelWorkout = () => {
    setSheet(null);
    const sets = allSets.length;
    showDialog(
      'Cancelar este treino?',
      sets > 0
        ? `${sets} ${sets === 1 ? 'série registrada hoje vai ser apagada' : 'séries registradas hoje vão ser apagadas'}. Nada deste treino fica no histórico.`
        : 'Nada deste treino fica no histórico.',
      [
        { text: 'Voltar', style: 'cancel' },
        {
          text: 'Cancelar treino',
          style: 'destructive',
          onPress: async () => {
            if (busy.current) return;
            busy.current = true;
            try {
              leaveFriend(db, workout.id);
              await deleteWorkout(db, workout.id);
              await cancelRestEnd().catch(() => {});
              await clearOngoing();
              router.replace('/');
            } catch (e) {
              showDialog('Não consegui cancelar', (e as Error).message);
            } finally {
              busy.current = false;
            }
          },
        },
      ],
    );
  };

  const openSwap = async () => {
    if (!current) return;
    if (current.sets.length > 0) {
      showDialog('Já tem série feita', 'Para trocar, use a lista do treino e adicione o outro exercício como extra.');
      return;
    }
    if (workout.phase === 'serie') {
      showDialog('Série em andamento', 'Termine a série (Iniciar descanso) antes de trocar o exercício.');
      return;
    }
    const opts: SwapOption[] = [];
    if (current.slot_id && current.main_exercise_id) {
      const main = await db.getFirstAsync<{ name: string; initial_load: number | null }>(
        `SELECT e.name, s.initial_load FROM slot s JOIN exercise e ON e.id = s.main_exercise_id WHERE s.id = ?`, current.slot_id,
      );
      if (main) opts.push({ exerciseId: current.main_exercise_id, name: main.name, initialLoad: main.initial_load, main: true, last: '' });
      for (const sub of await listSubstitutes(db, current.slot_id)) {
        opts.push({ exerciseId: sub.exercise_id, name: sub.name, initialLoad: sub.initial_load, main: false, last: '' });
      }
    }
    for (const o of opts) {
      const [last] = await exerciseSessions(db, o.exerciseId, { limit: 1, excludeWorkoutId: workout.id });
      o.last = last ? `último ${describeSets(last.sets)} · ${dayMonth(new Date(last.date))}` : 'nunca feito';
    }
    setSwapOptions(opts);
    setSheet('trocar');
  };

  const doSwap = (o: SwapOption) => {
    if (!current) return;
    setSheet(null);
    return act(() => swapExercise(db, current, o.exerciseId, o.initialLoad));
  };

  /** Apaga uma série já registrada (o exercício volta a pendente se ficar abaixo do mínimo). */
  const doDeleteSet = (set: SetRow) => {
    setSheet(null);
    return act(() => deleteSet(db, set.id));
  };

  /** Some com o convite da barra de música; volta por Ajustes. */
  const hideMusic = () => {
    setSettings((st0) => st0 && { ...st0, spotify: false });
    setSetting(db, 'spotify', false).catch(() => {});
    showDialog('Barra escondida', 'Para conectar a música depois, vá em Ajustes › música.');
  };

  // ---------- tela ----------

  const isRest = workout.phase === 'descanso';
  const over = isRest && restTarget > 0 && restElapsed >= restTarget;
  const savedSet = lastLogged;
  const sameExercise = savedSet && current && savedSet.weId === current.id;
  /** Tela entre exercícios: acabou um, o da tela ainda não tem série (e não está em série). */
  const between = !!current && workout.phase !== 'serie' && done === 0 && allSets.length > 0;
  const queue = current ? upcoming(exercises, current.id) : [];
  const finished = savedSet ? exercises.find((e) => e.id === savedSet.weId) : undefined;
  const alertOpts = settings && (settings.sound || settings.vibrate) ? { sound: settings.sound, vibrate: settings.vibrate, watch: settings.watch } : null;

  const doNudge = (delta: number) =>
    act(async () => {
      const r = await nudgeRunningRest(db, data, delta);
      if (r && alertOpts) await scheduleRestEnd(r.left, r.target, current?.name ?? '', alertOpts);
    });

  const editSaved = () => {
    if (!savedSet || !current) return;
    setSetEdit({ load: savedSet.load, reps: savedSet.reps });
    setSheet({ set: savedSet, step: exercises.find((e) => e.id === savedSet.weId)?.step_kg ?? current.step_kg });
  };

  const lastLine = current && outlook && (
    <View style={[st.last, between && { backgroundColor: colors.card2 }]}>
      <Text style={st.lastText}>
        {outlook.last ? <>última vez ({dayMonth(new Date(outlook.last.date))}): <Text style={st.lastStrong}>{describeSets(outlook.last.sets)}</Text></> : current.initial_load != null ? <>primeira vez · carga inicial <Text style={st.lastStrong}>{formatLoad(current.initial_load)} kg</Text></> : 'primeira vez com este exercício'}
      </Text>
    </View>
  );
  const nextSetLine = (
    <View style={[st.last, between && { backgroundColor: colors.card2 }]}>
      <Text style={st.lastText}>
        série {done + 1} vai com <Text style={st.lastStrong}>{nextLoad ? `${formatLoad(nextLoad)} kg × ${nextReps}` : `${nextReps} reps`}</Text> · ajuste ao iniciar
      </Text>
    </View>
  );
  const actions = current && (
    <>
      <View style={st.actions}>
        <ActionButton icon="⇄" title="trocar exercício" onPress={openSwap} dim={done > 0} />
        <ActionButton icon={showMove ? '■' : '▶'} title={showMove ? 'esconder movimento' : 'ver movimento'} onPress={() => setShowMove((v) => !v)} active={showMove} />
      </View>
      {showMove && <MovementAnimation name={current.name} muscle={current.muscle_group} builtinKey={current.builtin_key} />}
    </>
  );
  const hints = current && (
    <>
      {outlook?.prefill.increased && done === 0 && (
        <Text style={[st.chip, { color: colors.green, backgroundColor: colors.greenBg }]}>⬆ subir carga · bateu {current.reps_max} em tudo</Text>
      )}
      {outlook?.stalled && !outlook.prefill.increased && done === 0 && (
        <Text style={[st.chip, { color: colors.yellow, backgroundColor: colors.yellowBg }]}>3 treinos sem progresso · tente +1 rep ou +1 passo</Text>
      )}
      {current.note ? <Muted style={{ fontSize: 12 }}>obs.: {current.note}</Muted> : null}
    </>
  );
  const meta = current && (
    <Muted>
      {range(planned.min, planned.max)} × {range(current.reps_min, current.reps_max)} · descanso {formatClock(current.rest_sec)}
      {outlook ? ` · feito ${outlook.timesDone}×` : ''}
      {isExtra(current) ? ' · extra' : ''}
    </Muted>
  );

  return (
    <SafeAreaView style={s.screen}>
      <View style={st.wrap}>
        <View style={st.top}>
          <Pressable hitSlop={6} onPress={() => setSheet('lista')} accessibilityLabel="Lista de exercícios do treino" style={({ pressed }) => [st.pill, pressed && { opacity: 0.8 }]}>
            <Text style={st.pillIcon}>≡</Text>
            <Text style={st.pillText}>lista · {position} de {total}</Text>
          </Pressable>
          <Text style={st.clock}>{clockLong(elapsed(workout.started_at, now))}</Text>
          <Pressable hitSlop={6} onPress={() => setSheet('menu')} accessibilityLabel="Opções do treino" style={({ pressed }) => [st.pill, pressed && { opacity: 0.8 }]}>
            <Text style={st.pillIcon}>⋯</Text>
            <Text style={st.pillText}>opções</Text>
          </Pressable>
        </View>

        <DuoStrip data={data} now={now} vibrate={!!settings?.vibrate} onDuo={setWithFriend} />

        <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 12 }} showsVerticalScrollIndicator={false}>
          {!current ? (
            <View style={{ gap: 8, paddingTop: 24 }}>
              <Text style={st.name}>Tudo feito<Text style={{ color: colors.acaiLight }}>.</Text></Text>
              <Muted>Todos os exercícios estão feitos ou pulados. Finalize pela lista, ou toque num exercício para fazer mais.</Muted>
            </View>
          ) : between ? (
            <>
              {/* ---------- entre exercícios ---------- */}
              {savedSet && finished && (
                <View style={st.doneCard}>
                  <View style={st.doneCheck}><Text style={st.statusText}>✓</Text></View>
                  <View style={{ flex: 1 }}>
                    <Text style={st.doneName} numberOfLines={1}>{finished.name}</Text>
                    <Muted style={{ fontSize: 12 }}>{describeSets(finished.sets)}</Muted>
                  </View>
                  <LinkText onPress={editSaved}>editar</LinkText>
                </View>
              )}
              {isRest && <RestBar elapsedSec={restElapsed} target={restTarget} over={over} onNudge={doNudge} />}

              <Label>a seguir</Label>
              <View style={st.nextCard}>
                <View style={!!current.is_priority && { paddingLeft: 14 }}>
                  <PriorityBar on={current.is_priority} style={{ left: 0, top: 5, bottom: 5 }} />
                  <Text style={st.name} accessibilityLabel={priorityLabel(current.name, current.is_priority)}>{current.name}</Text>
                </View>
                {meta}
                {lastLine}
                {nextSetLine}
                {hints}
                {actions}
              </View>

              {queue.length > 0 && (
                <>
                  <Label>ou escolha outro</Label>
                  <View style={{ gap: 6 }}>
                    {queue.map((e) => <QueueRow key={e.id} we={e} extra={isExtra(e)} onPress={() => goTo(e)} />)}
                  </View>
                </>
              )}
            </>
          ) : (
            <>
              {/* ---------- exercício em andamento ---------- */}
              <View style={!!current.is_priority && { paddingLeft: 14 }}>
                <PriorityBar on={current.is_priority} style={{ left: 0, top: 5, bottom: 5 }} />
                <Text style={st.name} accessibilityLabel={priorityLabel(current.name, current.is_priority)}>{current.name}</Text>
              </View>
              <View style={{ marginTop: -6 }}>{meta}</View>
              {lastLine}
              {actions}
              {hints}

              <Dots done={done} min={planned.min} max={planned.max} label={isRest ? 'descansando' : outcome === 'completo' ? 'completo' : `série ${done + 1} de ${planned.min === planned.max ? planned.min : `${planned.min}–${planned.max}`}${done >= planned.min ? ' (opcional)' : ''}`} />

              {isRest ? (
                <>
                  <RestRing elapsedSec={restElapsed} target={restTarget} over={over} />
                  <View style={st.nudgeRow}>
                    <NudgeButton title="−15s" onPress={() => doNudge(-15)} />
                    <NudgeButton title="+15s" onPress={() => doNudge(15)} />
                  </View>
                  {savedSet && (
                    <View style={st.saved}>
                      <Muted>{sameExercise ? `série ${savedSet.idx + 1}` : `acabou ${savedSet.name}`}</Muted>
                      <Text style={st.savedVal}>{savedSet.load ? `${formatLoad(savedSet.load)} kg ` : ''}× {savedSet.reps}</Text>
                      <LinkText onPress={editSaved}>editar</LinkText>
                    </View>
                  )}
                  {nextSetLine}
                </>
              ) : (
                <>
                  {workout.phase === 'serie' && <SetClock sec={elapsed(workout.phase_started_at, now)} />}
                  <BigStepper
                    value={formatLoad(nextLoad)}
                    unit="kg"
                    label={`passo ${formatLoad(current.step_kg)} kg · toque para mudar`}
                    onPressValue={() => {
                      setLoadText(formatLoad(nextLoad));
                      setStepText(formatLoad(current.step_kg));
                      setSheet('carga');
                    }}
                    onMinus={() => changeValue(addLoad(nextLoad, -current.step_kg), nextReps)}
                    onPlus={() => changeValue(addLoad(nextLoad, current.step_kg), nextReps)}
                  />
                  <BigStepper
                    value={String(nextReps)}
                    unit="reps"
                    label="repetições"
                    onMinus={() => changeValue(nextLoad, nextReps - 1)}
                    onPlus={() => changeValue(nextLoad, nextReps + 1)}
                  />
                </>
              )}
              {done > 0 && done >= planned.min && workout.phase !== 'serie' && (
                <LinkText onPress={doMoveOn}>
                  {outcome === 'completo' ? 'exercício completo · ir para o próximo' : 'pular série opcional e ir para o próximo'}
                </LinkText>
              )}

              {queue.length > 0 && workout.phase !== 'serie' && (
                <View style={{ gap: 6, marginTop: 4 }}>
                  <Label>a seguir</Label>
                  {queue.slice(0, 3).map((e) => <QueueRow key={e.id} we={e} extra={isExtra(e)} onPress={() => goTo(e)} />)}
                  {queue.length > 3 && <LinkText onPress={() => setSheet('lista')}>ver todos ({total})</LinkText>}
                </View>
              )}
              {queue.length > 0 && workout.phase === 'serie' && <Muted style={{ fontSize: 12 }}>depois: {queue[0].name}</Muted>}
            </>
          )}
        </ScrollView>

        <MusicBar enabled={!!settings?.spotify} onHide={hideMusic} />

        {current ? (
          workout.phase === 'serie' ? (
            <BigButton title="Iniciar descanso" onPress={() => doEndSet()} />
          ) : (
            <>
              <BigButton variant={isRest ? 'light' : 'acai'} title="Iniciar série" onPress={doStartSet} />
              {isRest && (
                <Pressable onPress={() => doEndSet(true)} hitSlop={6} style={{ alignSelf: 'center' }}>
                  <Muted style={{ fontSize: 12 }}>já fiz a série sem iniciar · registrar</Muted>
                </Pressable>
              )}
            </>
          )
        ) : (
          <BigButton title="Finalizar treino" onPress={finish} />
        )}
      </View>

      {/* lista do treino */}
      <Sheet visible={sheet === 'lista'} onClose={() => setSheet(null)} title={`Treino ${workout.routine_code ?? ''} · ${position} de ${total}`} subtitle="toque para ir · segure para pular">
        {exercises.map((e) => {
          const p = plannedSets(e.sets_min, e.sets_max, e.sets_adjust);
          const isCur = e.id === current?.id;
          const detail = e.status === 'pulado' ? 'pulado' : e.status === 'feito' ? `${e.sets.length} séries` : isCur || e.sets.length > 0 ? `${e.sets.length} de ${p.min}` : `${range(p.min, p.max)} × ${range(e.reps_min, e.reps_max)}`;
          return (
            <Pressable key={e.id} onPress={() => goTo(e)} onLongPress={() => doToggleSkip(e)} delayLongPress={350}>
              <View style={[st.row, isCur && st.rowCur]}>
                <PriorityBar on={e.is_priority} style={{ left: 0 }} />
                <View style={[st.status, e.status === 'feito' && st.statusOk, isCur && st.statusCur]}>
                  <Text style={st.statusText}>{e.status === 'feito' ? '✓' : e.status === 'pulado' ? '–' : ''}</Text>
                </View>
                <Text style={[st.rowName, e.status === 'pulado' && { color: colors.grey, textDecorationLine: 'line-through' }]} numberOfLines={1} accessibilityLabel={priorityLabel(e.name, e.is_priority)}>
                  {isExtra(e) ? '+ ' : ''}{e.name}
                </Text>
                <Muted style={{ fontSize: 12 }}>{detail}</Muted>
              </View>
            </Pressable>
          );
        })}
        <SheetActions
          cancel="+ extra"
          confirm="Finalizar"
          onCancel={() => {
            setSheet(null);
            if (workout.phase === 'serie') {
              showDialog('Série em andamento', 'Termine a série (Iniciar descanso) antes de adicionar um exercício.');
              return;
            }
            router.push({ pathname: '/escolher-exercicio', params: { modo: 'extra', treino: workout.id } });
          }}
          onConfirm={finish}
        />
        <Pressable onPress={cancelWorkout} style={{ alignSelf: 'center', paddingTop: 6 }} hitSlop={10}>
          <Text style={st.cancelLink}>cancelar treino</Text>
        </Pressable>
      </Sheet>

      {/* trocar exercício */}
      <Sheet visible={sheet === 'trocar'} onClose={() => setSheet(null)} title="Trocar por" subtitle={current?.slot_id ? `só neste treino · ${workout.routine_code ?? ''}` : 'só neste treino'}>
        {swapOptions.map((o) => (
          <Option key={o.exerciseId} title={o.name} detail={`${o.main ? 'principal · ' : ''}${o.last}`} selected={o.exerciseId === current?.exercise_id} onPress={() => doSwap(o)} />
        ))}
        <SheetActions
          cancel="+ outro (só hoje)"
          confirm="Editar lista"
          onCancel={() => { setSheet(null); if (current) router.push({ pathname: '/escolher-exercicio', params: { modo: 'trocar', we: current.id } }); }}
          onConfirm={() => { setSheet(null); if (current?.slot_id) router.push({ pathname: '/ficha/exercicio/[id]', params: { id: current.slot_id } }); }}
        />
      </Sheet>

      {/* menu ⋯ */}
      <Sheet visible={sheet === 'menu'} onClose={() => setSheet(null)} title={current?.name ?? `Treino ${workout.routine_code ?? ''}`}>
        {current && (
          <>
            <Option title="+ adicionar série" onPress={() => { setSheet(null); act(() => addSet(db, current)); }} />
            <Option title="− remover série" detail={planned.max <= Math.max(1, done) ? 'já fez todas as séries planejadas' : undefined} onPress={() => { setSheet(null); act(() => removeSet(db, current)); }} />
            <Option title="Observação" detail={current.note ?? undefined} onPress={() => { setNoteText(current.note ?? ''); setSheet('nota'); }} />
            <Option title="Mudar descanso" detail={`agora ${formatClock(current.rest_sec)} · só neste treino`} onPress={() => { setRestEdit(current.rest_sec); setSheet('descanso'); }} />
            <Option title="Pular exercício" onPress={() => { setSheet(null); doToggleSkip(current); }} />
            <Option title="Ver histórico do exercício" onPress={() => { setSheet(null); router.push({ pathname: '/exercicio/[id]', params: { id: current.exercise_id } }); }} />
          </>
        )}
        <Label>treino</Label>
        {withFriend && <Option title="Parar de treinar junto" detail={`o seu treino continua, sem ${withFriend}`} onPress={() => { setSheet(null); setWithFriend(null); leaveFriend(db, workout.id).then(reload); }} />}
        <Option title="Finalizar treino" detail="o que já fez fica no histórico" onPress={() => { setSheet(null); finish(); }} />
        <Option title="Cancelar treino" detail="apaga este treino, nada fica no histórico" danger onPress={cancelWorkout} />
      </Sheet>

      <Sheet visible={sheet === 'carga'} onClose={() => setSheet(null)} title="Carga e passo" subtitle={current?.name}>
        <Field label="carga desta série (kg)">
          <Input value={loadText} onChangeText={setLoadText} keyboardType="decimal-pad" placeholder="ex.: 22,5" selectTextOnFocus error={parseLoad(loadText) === 'invalid'} />
        </Field>
        <Field label="passo do − e +">
          <Chips items={STEP_OPTIONS} value={parseStep(stepText) as (typeof STEP_OPTIONS)[number] | null} label={(v) => `${formatLoad(v)} kg`} onChange={(v) => setStepText(formatLoad(v))} />
          <Input value={stepText} onChangeText={setStepText} keyboardType="decimal-pad" placeholder="outro passo, ex.: 1,5" error={!!stepText.trim() && parseStep(stepText) == null} />
        </Field>
        <Muted style={{ fontSize: 12 }}>O passo fica salvo neste exercício e vale nos próximos treinos.</Muted>
        <SheetActions
          confirm="Salvar"
          disabled={parseLoad(loadText) === 'invalid' || parseStep(stepText) == null}
          onCancel={() => setSheet(null)}
          onConfirm={() => {
            const load = parseLoad(loadText);
            const step = parseStep(stepText);
            setSheet(null);
            if (!current || load === 'invalid' || step == null) return;
            act(async () => {
              if (step !== current.step_kg) await setExerciseStep(db, current.exercise_id, step);
              if ((load ?? 0) !== nextLoad) await setNext(db, current, load ?? 0, nextReps);
            });
          }}
        />
      </Sheet>

      <Sheet visible={sheet === 'nota'} onClose={() => setSheet(null)} title="Observação" subtitle={current?.name}>
        <Input value={noteText} onChangeText={setNoteText} placeholder="ex.: banco no 3, pegada aberta" autoFocus multiline maxLength={200} />
        <SheetActions confirm="Salvar" onCancel={() => setSheet(null)} onConfirm={() => { setSheet(null); if (current) act(() => setExerciseNote(db, current.id, noteText)); }} />
      </Sheet>

      <Sheet visible={sheet === 'descanso'} onClose={() => setSheet(null)} title="Descanso" subtitle="só neste treino">
        <Stepper value={formatClock(restEdit)} onMinus={() => setRestEdit((v) => Math.max(15, v - 15))} onPlus={() => setRestEdit((v) => Math.min(600, v + 15))} />
        <Muted style={{ fontSize: 12 }}>Para mudar de vez, ajuste no treino da ficha ou na página do exercício.</Muted>
        <SheetActions
          confirm="Salvar"
          onCancel={() => setSheet(null)}
          onConfirm={() => {
            setSheet(null);
            if (!current) return;
            act(async () => {
              const left = await changeRest(db, data, current, restEdit);
              if (left != null && settings && (settings.sound || settings.vibrate)) {
                await scheduleRestEnd(left, restEdit, current.name, { sound: settings.sound, vibrate: settings.vibrate, watch: settings.watch });
              }
            });
          }}
        />
      </Sheet>

      <Sheet visible={typeof sheet === 'object' && sheet !== null} onClose={() => setSheet(null)} title="Editar série">
        <Field label="carga (kg)">
          <Stepper
            value={formatLoad(setEdit.load)}
            onMinus={() => setSetEdit((v) => ({ ...v, load: addLoad(v.load, -(typeof sheet === 'object' && sheet ? sheet.step : 2.5)) }))}
            onPlus={() => setSetEdit((v) => ({ ...v, load: addLoad(v.load, typeof sheet === 'object' && sheet ? sheet.step : 2.5) }))}
          />
        </Field>
        <Field label="repetições">
          <Stepper value={String(setEdit.reps)} onMinus={() => setSetEdit((v) => ({ ...v, reps: Math.max(0, v.reps - 1) }))} onPlus={() => setSetEdit((v) => ({ ...v, reps: v.reps + 1 }))} />
        </Field>
        <SheetActions
          cancel="Apagar série"
          confirm="Salvar"
          onCancel={() => { if (typeof sheet === 'object' && sheet) doDeleteSet(sheet.set); }}
          onConfirm={() => {
            if (typeof sheet === 'object' && sheet) {
              const setId = sheet.set.id;
              setSheet(null);
              act(() => updateSet(db, setId, setEdit.load, setEdit.reps));
            }
          }}
        />
      </Sheet>
    </SafeAreaView>
  );
}

function Dots({ done, min, max, label }: { done: number; min: number; max: number; label: string }) {
  return (
    <View style={st.dotsRow}>
      {Array.from({ length: max }, (_, i) => (
        <View key={i} style={[st.dot, i < done && st.dotOn, i >= min && i >= done && st.dotOptional]} />
      ))}
      <Muted style={{ marginLeft: 6 }}>{label}</Muted>
    </View>
  );
}

function BigStepper({ value, unit, label, onMinus, onPlus, onPressValue }: { value: string; unit: string; label: string; onMinus: () => void; onPlus: () => void; onPressValue?: () => void }) {
  return (
    <View style={st.big}>
      <Pressable onPress={onMinus} style={st.bigBtn} accessibilityLabel={`Menos ${unit}`}>
        <Text style={st.bigSign}>−</Text>
      </Pressable>
      <Pressable style={{ flex: 1, alignItems: 'center' }} onPress={onPressValue} disabled={!onPressValue} accessibilityLabel={onPressValue ? `${value} ${unit}, ${label}` : undefined}>
        <Text style={st.bigVal}>
          {value}<Text style={st.bigUnit}> {unit}</Text>
        </Text>
        <Text style={[st.bigLabel, onPressValue && { color: colors.lilac }]}>{label}</Text>
      </Pressable>
      <Pressable onPress={onPlus} style={st.bigBtn} accessibilityLabel={`Mais ${unit}`}>
        <Text style={st.bigSign}>+</Text>
      </Pressable>
    </View>
  );
}

/** Relógio grande da série em andamento: o que mais importa na tela enquanto a série roda. */
function SetClock({ sec }: { sec: number }) {
  const blink = sec % 2 === 0;
  return (
    <View style={st.setClock} accessibilityLabel={`Série em andamento, ${formatClock(sec)}`}>
      <View style={st.setClockHead}>
        <View style={[st.setClockDot, { opacity: blink ? 1 : 0.3 }]} />
        <Text style={st.setClockLabel}>série em andamento</Text>
      </View>
      <Text style={st.setClockVal}>{formatClock(sec)}</Text>
    </View>
  );
}

/** Botão de ação do exercício (trocar, ver movimento): grande o bastante para o dedo no meio do treino. */
function ActionButton({ icon, title, onPress, active, dim }: { icon: string; title: string; onPress: () => void; active?: boolean; dim?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [st.action, active && st.actionActive, (pressed || dim) && { opacity: dim ? 0.45 : 0.8 }]}
    >
      <Text style={st.actionIcon}>{icon}</Text>
      <Text style={st.actionText} numberOfLines={1}>{title}</Text>
    </Pressable>
  );
}

function NudgeButton({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${title.startsWith('−') ? 'Menos' : 'Mais'} 15 segundos de descanso`} onPress={onPress} style={({ pressed }) => [st.nudge, pressed && { opacity: 0.8 }]}>
      <Text style={st.nudgeText}>{title}</Text>
    </Pressable>
  );
}

/** Um exercício da fila: toque para ir para ele. */
function QueueRow({ we, extra, onPress }: { we: WorkoutExerciseRow; extra: boolean; onPress: () => void }) {
  const p = plannedSets(we.sets_min, we.sets_max, we.sets_adjust);
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [st.queue, pressed && { backgroundColor: colors.card2 }]}>
      <PriorityBar on={we.is_priority} style={{ left: 5 }} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={st.queueName} numberOfLines={1} accessibilityLabel={priorityLabel(we.name, we.is_priority)}>{extra ? '+ ' : ''}{we.name}</Text>
        <Muted style={{ fontSize: 12 }}>{we.sets.length > 0 ? `${we.sets.length} de ${p.min} feitas` : `${range(p.min, p.max)} × ${range(we.reps_min, we.reps_max)}`}</Muted>
      </View>
      <Text style={st.queueGo}>ir ›</Text>
    </Pressable>
  );
}

/** Descanso compacto da tela entre exercícios: barra, tempo e −15s / +15s. */
function RestBar({ elapsedSec, target, over, onNudge }: { elapsedSec: number; target: number; over: boolean; onNudge: (delta: number) => void }) {
  const p = target > 0 ? Math.min(1, elapsedSec / target) : 0;
  return (
    <View style={st.restBar}>
      <View style={{ flex: 1, gap: 6 }}>
        <Text style={st.restBarLabel}>
          descanso <Text style={[st.restBarVal, over && { color: colors.orange }]}>{formatClock(elapsedSec)}</Text>
          <Text style={st.restBarOf}> de {formatClock(target)}</Text>
        </Text>
        <View style={st.restTrack}>
          <View style={[st.restFill, { width: `${p * 100}%`, backgroundColor: over ? colors.orange : colors.acaiLight }]} />
        </View>
      </View>
      <NudgeButton title="−15s" onPress={() => onNudge(-15)} />
      <NudgeButton title="+15s" onPress={() => onNudge(15)} />
    </View>
  );
}

function RestRing({ elapsedSec, target, over }: { elapsedSec: number; target: number; over: boolean }) {
  const r = 44;
  const c = 2 * Math.PI * r;
  const p = target > 0 ? Math.min(1, elapsedSec / target) : 0;
  const color = over ? colors.orange : colors.acaiLight;
  return (
    <View style={st.ring}>
      <Svg width={200} height={200} viewBox="-50 -50 100 100">
        <Circle r={r} fill="none" stroke={colors.line} strokeWidth={5} />
        <Circle r={r} fill="none" stroke={color} strokeWidth={5} strokeDasharray={`${c * p} ${c}`} strokeLinecap="round" transform="rotate(-90)" />
      </Svg>
      <View style={st.ringText}>
        <Text style={[st.ringVal, over && { color: colors.orange }]}>{formatClock(elapsedSec)}</Text>
        <Text style={st.ringOf}>de {formatClock(target)}</Text>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { flex: 1, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 8, gap: 10 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  clock: { flex: 1, textAlign: 'center', fontFamily: fonts.num, fontSize: 14, color: colors.text, fontVariant: ['tabular-nums'] },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: colors.acaiBg, borderColor: colors.acai, borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, minHeight: 42 },
  pillIcon: { color: colors.lilac, fontSize: 18, lineHeight: 20 },
  pillText: { fontFamily: fonts.textSemi, color: colors.lilac, fontSize: 14 },
  actions: { flexDirection: 'row', gap: 8 },
  action: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 48, borderRadius: radius.md, backgroundColor: colors.card, borderColor: colors.line, borderWidth: 1, paddingHorizontal: 10 },
  actionActive: { backgroundColor: colors.acaiBg, borderColor: colors.acai },
  actionIcon: { color: colors.lilac, fontSize: 15 },
  actionText: { fontFamily: fonts.textSemi, fontSize: 14, color: colors.lilac },
  nudgeRow: { flexDirection: 'row', justifyContent: 'center', gap: 12, marginTop: -4 },
  nudge: { minWidth: 72, minHeight: 44, borderRadius: 999, backgroundColor: colors.card2, borderColor: colors.line, borderWidth: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  nudgeText: { fontFamily: fonts.num, fontSize: 15, color: colors.text, fontVariant: ['tabular-nums'] },
  queue: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.md, backgroundColor: colors.card, borderColor: colors.line, borderWidth: 1 },
  queueName: { fontFamily: fonts.textSemi, fontSize: 15, color: colors.text },
  queueGo: { fontFamily: fonts.textSemi, fontSize: 14, color: colors.lilac },
  doneCard: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 4 },
  doneCheck: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.acai, alignItems: 'center', justifyContent: 'center' },
  doneName: { fontFamily: fonts.textSemi, fontSize: 14, color: colors.text },
  restBar: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.card, borderRadius: radius.lg, paddingHorizontal: 14, paddingVertical: 12 },
  restBarLabel: { fontFamily: fonts.text, fontSize: 13, color: colors.text2 },
  restBarVal: { fontFamily: fonts.num, fontSize: 22, color: colors.text, fontVariant: ['tabular-nums'] },
  restBarOf: { fontFamily: fonts.text, fontSize: 13, color: colors.grey },
  restTrack: { height: 6, borderRadius: 3, backgroundColor: colors.line, overflow: 'hidden' },
  restFill: { height: 6, borderRadius: 3 },
  nextCard: { gap: 10, backgroundColor: colors.card, borderColor: colors.acai, borderWidth: 1, borderRadius: radius.lg, padding: 14, marginTop: -4 },
  name: { fontFamily: fonts.num, fontSize: 28, letterSpacing: -0.8, color: colors.text },
  last: { backgroundColor: colors.card, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 8 },
  lastText: { fontFamily: fonts.text, fontSize: 13, color: colors.text2 },
  lastStrong: { fontFamily: fonts.num, color: colors.text },
  chip: { alignSelf: 'flex-start', fontFamily: fonts.textSemi, fontSize: 12, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 5, overflow: 'hidden' },
  dotsRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: colors.acaiLight },
  dotOn: { backgroundColor: colors.acaiLight },
  dotOptional: { borderStyle: 'dashed', borderColor: colors.grey },
  big: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.card, borderColor: colors.line, borderWidth: 1, borderRadius: radius.lg, padding: 8 },
  bigBtn: { width: 64, height: 64, borderRadius: 16, backgroundColor: colors.card2, alignItems: 'center', justifyContent: 'center' },
  bigSign: { fontFamily: fonts.textSemi, fontSize: 30, color: colors.text },
  bigVal: { fontFamily: fonts.num, fontSize: 40, letterSpacing: -1, color: colors.text, fontVariant: ['tabular-nums'] },
  bigUnit: { fontFamily: fonts.text, fontSize: 14, color: colors.grey, letterSpacing: 0 },
  bigLabel: { fontFamily: fonts.text, fontSize: 11, color: colors.grey },
  setClock: { alignItems: 'center', backgroundColor: colors.acaiBg, borderColor: colors.acaiLight, borderWidth: 1, borderRadius: radius.lg, paddingVertical: 14, gap: 2 },
  setClockHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  setClockDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.lilac },
  setClockLabel: { fontFamily: fonts.textSemi, fontSize: 12, letterSpacing: 1.6, textTransform: 'uppercase', color: colors.lilac },
  setClockVal: { fontFamily: fonts.num, fontSize: 72, letterSpacing: -2, color: colors.white, fontVariant: ['tabular-nums'] },
  cancelLink: { fontFamily: fonts.textSemi, fontSize: 13, color: colors.orange },
  ring: { alignSelf: 'center', width: 200, height: 200, alignItems: 'center', justifyContent: 'center' },
  ringText: { position: 'absolute', alignItems: 'center' },
  ringVal: { fontFamily: fonts.num, fontSize: 44, letterSpacing: -1, color: colors.text, fontVariant: ['tabular-nums'] },
  ringOf: { fontFamily: fonts.text, fontSize: 13, color: colors.grey },
  saved: { flexDirection: 'row', alignItems: 'center', gap: 10, justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: colors.line, paddingVertical: 8 },
  savedVal: { flex: 1, textAlign: 'right', fontFamily: fonts.num, fontSize: 16, color: colors.text },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 8, borderRadius: 10 },
  rowCur: { backgroundColor: colors.acaiBg },
  rowName: { flex: 1, fontFamily: fonts.textSemi, fontSize: 14, color: colors.text },
  status: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  statusOk: { backgroundColor: colors.acai, borderColor: colors.acai },
  statusCur: { borderColor: colors.lilac },
  statusText: { color: colors.white, fontSize: 11, fontFamily: fonts.textBold },
});
