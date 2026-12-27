import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { MAX_MEMBERS } from '../../domain/grupos.ts';
import { cloud, cloudError, signIn, useMe } from '../../nuvem/conta.ts';
import { createGroup } from '../../nuvem/grupos.ts';
import { myStats, rememberGroups } from '../../nuvem/sync.ts';
import { forgetGroups } from '../../nuvem/useGrupos.ts';
import { BigButton, Field, Input, LinkText, Muted, ScreenTitle, s } from '../../ui/components.tsx';
import { showDialog } from '../../ui/dialog.tsx';

export default function Nova() {
  const db = useSQLiteContext();
  const me = useMe();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);

  const create = async () => {
    setBusy(true);
    try {
      const who = await signIn();
      if (!who) return;
      const ref = await createGroup(cloud, who, name, await myStats(db));
      await rememberGroups(db, who.uid, (list) => [...list, ref]);
      forgetGroups();
      router.replace({ pathname: '/turma/[id]', params: { id: ref.id } });
      router.push({ pathname: '/turma/convidar', params: { g: ref.id } });
    } catch (e) {
      showDialog('Não consegui criar o grupo', cloudError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={[s.pad, { flexGrow: 1 }]} keyboardShouldPersistTaps="handled">
        <LinkText onPress={() => (router.canGoBack() ? router.back() : router.replace('/grupos'))}>‹ grupos</LinkText>
        <ScreenTitle>novo grupo</ScreenTitle>
        <Field label="nome">
          <Input value={name} onChangeText={setName} maxLength={30} placeholder="Galera da academia" autoFocus />
        </Field>
        <Muted>Depois de criar, você chama as pessoas por link ou QR code. Cabem até {MAX_MEMBERS} em cada grupo.</Muted>
        <Muted>O grupo vê os dias em que você treinou e em quais exercícios bateu recorde. As cargas começam escondidas, e dá para mudar isso em “sua conta”.</Muted>
        <View style={{ flex: 1 }} />
        {me === null && <Muted style={{ textAlign: 'center' }}>Só o nome e a foto da sua conta Google aparecem no grupo. O e-mail, não.</Muted>}
        <BigButton title={busy ? 'Criando…' : me === null ? 'Entrar com Google e criar' : 'Criar e convidar'} onPress={create} disabled={busy || !name.trim()} />
      </ScrollView>
    </SafeAreaView>
  );
}
