import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { cloud, cloudError, deleteAccount, signOut, useMe } from '../../nuvem/conta.ts';
import { fetchMyGroups, leaveGroup } from '../../nuvem/grupos.ts';
import { closeOld } from '../../nuvem/duplaAoVivo.ts';
import { syncInBackground } from '../../nuvem/agora.ts';
import { rememberGroups } from '../../nuvem/sync.ts';
import { forgetGroups } from '../../nuvem/useGrupos.ts';
import { Label, LinkText, Muted, Option, ScreenTitle, s } from '../../ui/components.tsx';
import { showDialog } from '../../ui/dialog.tsx';
import { ShareChoice } from '../../ui/grupos.tsx';

/** O que o grupo vê e a conta usada nos grupos. */
export default function Voce() {
  const db = useSQLiteContext();
  const me = useMe();
  const back = () => (router.canGoBack() ? router.back() : router.replace('/grupos'));

  const exit = () =>
    showDialog('Sair da conta?', 'Você continua nos grupos, mas os treinos novos só aparecem lá quando entrar de novo.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Sair da conta',
        onPress: async () => {
          try {
            await signOut();
            forgetGroups();
            router.dismissTo('/grupos');
          } catch (e) {
            showDialog('Não consegui sair', cloudError(e));
          }
        },
      },
    ]);

  const erase = () =>
    showDialog('Apagar a sua conta?', 'Você sai de todos os grupos e tudo o que mandou para eles é apagado. Suas fichas e o histórico continuam no celular.', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Apagar conta',
        style: 'destructive',
        onPress: async () => {
          if (!me) return;
          try {
            const done = await deleteAccount(async () => {
              for (const g of await fetchMyGroups(cloud, me.uid)) await leaveGroup(cloud, me.uid, g.id);
              await rememberGroups(db, me.uid, () => []);
              await closeOld(db);
            });
            if (!done) return;
            forgetGroups();
            router.dismissTo('/grupos');
            showDialog('Conta apagada', 'Suas fichas e o seu histórico continuam no celular.');
          } catch (e) {
            showDialog('Não consegui apagar a conta', cloudError(e));
          }
        },
      },
    ]);

  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={s.pad}>
        <LinkText onPress={back}>‹ voltar</LinkText>
        <ScreenTitle>o que o grupo vê</ScreenTitle>
        <Muted>Vale para todos os seus grupos.</Muted>
        <ShareChoice name={me?.name ?? 'Você'} photo={me?.photo ?? null} onChange={() => syncInBackground(db)} />
        {me && (
          <>
            <Label>conta</Label>
            <Option title="Sair da conta" detail={`Entrou como ${me.name}`} onPress={exit} />
            <Option title="Apagar a minha conta" detail="Sai de todos os grupos e apaga os dados de lá" danger onPress={erase} />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
