import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { getGroupsState } from '../db/grupos.ts';
import { findDuo } from '../domain/dupla.ts';
import { findInvite } from '../domain/grupos.ts';
import { cloud, cloudError, signIn } from '../nuvem/conta.ts';
import { fetchGroup, fetchInvite, joinGroup, type Invite } from '../nuvem/grupos.ts';
import { myStats, rememberGroups } from '../nuvem/sync.ts';
import { forgetGroups, useMeReady } from '../nuvem/useGrupos.ts';
import { BigButton, Field, Input, Label, LinkText, Muted, ScreenTitle, s } from '../ui/components.tsx';
import { showDialog } from '../ui/dialog.tsx';
import { NameTitle, Notice, ShareChoice } from '../ui/grupos.tsx';
import { readQrCode } from '../ui/lerQr.ts';

/** Recebe um convite de grupo: pelo link (kargo://entrar?c=CÓDIGO), pelo QR code ou colando a mensagem. */
export default function Entrar() {
  const db = useSQLiteContext();
  const { c } = useLocalSearchParams<{ c?: string }>();
  const { ready, me } = useMeReady();
  const [text, setText] = useState(c ?? '');
  const [invite, setInvite] = useState<Invite | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [tries, setTries] = useState(0);
  const [busy, setBusy] = useState(false);

  // Outro link tocado com esta tela já aberta.
  const [lastLink, setLastLink] = useState(c);
  if (c !== lastLink) {
    setLastLink(c);
    setText(c ?? '');
  }

  const code = findInvite(text);
  useEffect(() => {
    if (!code) return;
    let on = true;
    fetchInvite(cloud, code).then(
      (i) => on && (setInvite(i), setError(null)),
      (e) => on && setError({ code, message: cloudError(e) }),
    );
    return () => {
      on = false;
    };
  }, [code, tries]);
  const shown = invite?.code === code ? invite : null;
  const failed = error && error.code === code ? error.message : null;

  const back = () => (router.canGoBack() ? router.back() : router.replace('/grupos'));

  const scan = async () => {
    try {
      const value = await readQrCode();
      if (!value) return;
      const duo = findDuo(value);
      if (duo) router.replace({ pathname: '/junto', params: { c: duo } });
      else if (findInvite(value)) setText(value);
      else showDialog('Esse QR code não é um convite', 'Para receber uma ficha, use Fichas › + ficha › Importar de alguém.');
    } catch {
      showDialog('Não consegui abrir o leitor', 'Peça para a pessoa mandar o link e cole a mensagem aqui.');
    }
  };

  const enter = async () => {
    setBusy(true);
    try {
      await signIn();
    } catch (e) {
      showDialog('Não consegui entrar com o Google', cloudError(e));
    } finally {
      setBusy(false);
    }
  };

  const join = async () => {
    if (!shown || !me) return;
    setBusy(true);
    const open = () => {
      forgetGroups();
      router.replace({ pathname: '/turma/[id]', params: { id: shown.groupId } });
    };
    try {
      // já participa: abre o grupo em vez de dar erro
      const known = (await getGroupsState(db, me.uid)).groups.some((g) => g.id === shown.groupId);
      if (known || (await fetchGroup(cloud, shown.groupId))) return open();
      const ref = await joinGroup(cloud, me, shown, await myStats(db));
      await rememberGroups(db, me.uid, (list) => [...list, ref]);
      open();
    } catch (e) {
      showDialog('Não consegui entrar no grupo', cloudError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={[s.pad, { flexGrow: 1 }]} keyboardShouldPersistTaps="handled">
        <LinkText onPress={back}>‹ grupos</LinkText>
        {!code ? (
          <>
            <ScreenTitle>ler convite</ScreenTitle>
            <Muted>Leia o QR code no celular da outra pessoa ou cole a mensagem que ela mandou.</Muted>
            <BigButton title="Ler QR code" onPress={scan} />
            <Field label="ou cole a mensagem">
              <Input value={text} onChangeText={setText} multiline autoCapitalize="none" autoCorrect={false} placeholder="Entra no meu grupo no kargo: …" style={{ minHeight: 96, maxHeight: 200, textAlignVertical: 'top' }} error={!!text.trim()} />
            </Field>
            {!!text.trim() && <Notice>Não achei um convite aí. Cole a mensagem inteira, com o link.</Notice>}
          </>
        ) : failed || shown?.expired ? (
          <>
            <ScreenTitle>convite</ScreenTitle>
            <Notice>{failed ?? 'Esse convite venceu. Peça um novo.'}</Notice>
            <LinkText onPress={() => { setError(null); setTries(tries + 1); }}>tentar de novo</LinkText>
            <LinkText onPress={() => setText('')}>ler outro convite</LinkText>
          </>
        ) : !shown || !ready ? (
          <Muted>abrindo o convite…</Muted>
        ) : (
          <>
            <View>
              <Muted>{shown.by} convidou você para</Muted>
              <NameTitle>{shown.groupName}</NameTitle>
            </View>
            {me ? (
              <>
                <Label>o que o grupo vê</Label>
                <ShareChoice name={me.name} photo={me.photo} />
                <BigButton title={busy ? 'Entrando…' : 'Participar do grupo'} onPress={join} disabled={busy} />
              </>
            ) : (
              <>
                <Muted>Para participar, entre com a sua conta Google. Só o nome e a foto aparecem no grupo; o e-mail, não.</Muted>
                <View style={{ flex: 1 }} />
                <BigButton title={busy ? 'Entrando…' : 'Entrar com Google'} variant="light" onPress={enter} disabled={busy} />
                <Muted style={{ textAlign: 'center' }}>Suas fichas e o histórico completo continuam só no celular.</Muted>
              </>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
