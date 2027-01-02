import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { CATALOG } from '../data/catalog.ts';
import { importSharedProgram } from '../db/compartilhar.ts';
import { decodeProgram, findCode, ShareError, type SharedExercise, type SharedProgram } from '../domain/compartilhar.ts';
import { BigButton, Card, Field, Input, LinkText, Muted, PriorityBar, priorityLabel, ScreenTitle, s } from '../ui/components.tsx';
import { showDialog } from '../ui/dialog.tsx';
import { readQrCode } from '../ui/lerQr.ts';
import { Text } from '../ui/text.tsx';
import { colors, fonts } from '../ui/theme.ts';

const NAME_BY_KEY = new Map(CATALOG.map((c) => [c.key, c.name]));
const exerciseName = (e: SharedExercise) => ('key' in e ? (NAME_BY_KEY.get(e.key) ?? e.key) : e.name);

function read(text: string): { program: SharedProgram | null; error: string | null } {
  if (!text.trim()) return { program: null, error: null };
  const code = findCode(text);
  if (!code) return { program: null, error: 'Não achei uma ficha do kargo aí. Cole a mensagem inteira, com o link.' };
  try {
    return { program: decodeProgram(code), error: null };
  } catch (e) {
    return { program: null, error: e instanceof ShareError ? e.message : 'Não consegui ler essa ficha.' };
  }
}

/**
 * Recebe a ficha de outra pessoa: pelo link (kargo://importar?f=CÓDIGO), lendo o QR code ou
 * colando a mensagem. Mostra o que vem antes de gravar qualquer coisa.
 */
export default function Importar() {
  const db = useSQLiteContext();
  const { f } = useLocalSearchParams<{ f?: string }>();
  const [text, setText] = useState(f ?? '');
  const [busy, setBusy] = useState(false);

  // Outro link tocado com esta tela já aberta.
  const [lastLink, setLastLink] = useState(f);
  if (f !== lastLink) {
    setLastLink(f);
    setText(f ?? '');
  }

  const { program, error } = useMemo(() => read(text), [text]);

  const leave = () => (router.canGoBack() ? router.back() : router.replace('/fichas'));

  const scan = async () => {
    try {
      const value = await readQrCode();
      if (value) setText(value);
    } catch {
      showDialog('Não consegui abrir o leitor', 'Peça para a pessoa mandar o link e cole a mensagem aqui.');
    }
  };

  const add = async () => {
    if (!program) return;
    setBusy(true);
    try {
      const id = await importSharedProgram(db, program);
      router.replace({ pathname: '/pasta/[id]', params: { id } });
    } catch (e) {
      showDialog('Não consegui importar', (e as Error).message);
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={s.pad} keyboardShouldPersistTaps="handled">
        <LinkText onPress={leave}>‹ fichas</LinkText>
        {program ? (
          <>
            <Muted>ficha recebida</Muted>
            <Text style={st.title}>
              {program.name}
              <Text style={{ color: colors.acaiLight }}>.</Text>
            </Text>
            {program.routines.map((r, i) => (
              <Card key={i} style={{ gap: 6 }}>
                <Text style={st.routine}>
                  <Text style={{ color: colors.lilac }}>{r.code}</Text>
                  {r.name ? `  ${r.name}` : ''}
                </Text>
                {r.slots.map((slot, k) => (
                  <View key={k} style={st.row}>
                    <PriorityBar on={slot.priority} style={{ top: 1, bottom: 1 }} />
                    <Text style={st.exercise} accessibilityLabel={priorityLabel(exerciseName(slot.main), slot.priority)}>{exerciseName(slot.main)}</Text>
                    <Text style={st.range}>{slot.sets} × {slot.repsMin === slot.repsMax ? slot.repsMin : `${slot.repsMin}–${slot.repsMax}`}</Text>
                  </View>
                ))}
                {r.slots.length === 0 && <Muted>sem exercícios</Muted>}
              </Card>
            ))}
            <Muted style={{ fontSize: 12 }}>Entra como uma ficha nova. As suas fichas, cargas e o seu histórico não mudam.</Muted>
          </>
        ) : (
          <>
            <ScreenTitle>importar ficha</ScreenTitle>
            <Muted>Leia o QR code no celular da outra pessoa ou cole a mensagem que ela mandou.</Muted>
            <BigButton title="Ler QR code" onPress={scan} />
            <Field label="ou cole a mensagem">
              <Input value={text} onChangeText={setText} multiline autoCapitalize="none" autoCorrect={false} placeholder="Minha ficha no kargo: …" style={{ minHeight: 96, maxHeight: 200, textAlignVertical: 'top' }} error={!!error} />
            </Field>
            {error && <Text style={st.error}>{error}</Text>}
          </>
        )}
      </ScrollView>
      {program && (
        <View style={st.foot}>
          <BigButton title="Adicionar às minhas fichas" onPress={add} disabled={busy} />
        </View>
      )}
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  title: { fontFamily: fonts.num, fontSize: 26, letterSpacing: -0.7, color: colors.text },
  routine: { fontFamily: fonts.num, fontSize: 16, color: colors.text },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  exercise: { flex: 1, fontFamily: fonts.text, fontSize: 13, color: colors.text },
  range: { fontFamily: fonts.num, fontSize: 13, color: colors.text2 },
  foot: { paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: 1, borderTopColor: colors.line },
  error: { fontFamily: fonts.text, fontSize: 12, color: colors.orange },
});
