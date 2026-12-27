import { getRandomValues } from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, Share, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { INVITE_DAYS, INVITE_LENGTH, INVITE_PAGE, inviteCode, inviteMessage } from '../../domain/grupos.ts';
import { cloud, cloudError, currentMe } from '../../nuvem/conta.ts';
import { currentInvite, fetchGroup, GroupError } from '../../nuvem/grupos.ts';
import { BigButton, LinkText, Muted, ScreenTitle, s } from '../../ui/components.tsx';
import { Notice } from '../../ui/grupos.tsx';
import { QrCode } from '../../ui/QrCode.tsx';

export default function Convidar() {
  const { g } = useLocalSearchParams<{ g: string }>();
  const { width } = useWindowDimensions();
  const [invite, setInvite] = useState<{ name: string; code: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const me = await currentMe();
      const group = me && (await fetchGroup(cloud, g));
      if (!group) throw new GroupError('Você não está mais neste grupo.');
      const code = await currentInvite(cloud, me, group, () => inviteCode(getRandomValues(new Uint8Array(INVITE_LENGTH))));
      setInvite({ name: group.name, code });
    } catch (e) {
      setError(cloudError(e));
    }
  }, [g]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- só muda o estado depois da resposta
    load();
  }, [load]);

  return (
    <SafeAreaView style={s.screen}>
      <ScrollView contentContainerStyle={[s.pad, { flexGrow: 1 }]}>
        <LinkText onPress={() => (router.canGoBack() ? router.back() : router.replace('/grupos'))}>‹ {invite?.name ?? 'grupo'}</LinkText>
        <ScreenTitle>convidar</ScreenTitle>
        {invite ? (
          <>
            <View style={{ alignItems: 'center', gap: 12, paddingVertical: 8 }}>
              <QrCode code={invite.code} page={INVITE_PAGE} size={Math.min(width - 96, 260)} label="QR code do convite" />
              <Muted style={{ textAlign: 'center' }}>No outro celular: kargo › Grupos › Ler convite.</Muted>
            </View>
            <BigButton title="Mandar o link" onPress={() => Share.share({ message: inviteMessage(invite.name, invite.code) }).catch(() => {})} />
            <Muted style={{ textAlign: 'center' }}>O convite vale por até {INVITE_DAYS} dias. Quem criou o grupo pode tirar alguém depois.</Muted>
          </>
        ) : error ? (
          <>
            <Notice>{error}</Notice>
            <LinkText onPress={() => { setError(null); load(); }}>tentar de novo</LinkText>
          </>
        ) : (
          <Muted>preparando o convite…</Muted>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
