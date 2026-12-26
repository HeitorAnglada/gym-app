import { useState } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';

import { musicView } from '../domain/musica.ts';
import { BigButton, LinkText, Muted, Sheet } from './components.tsx';
import { Icon } from './icons.tsx';
import { spotify, useSpotify } from './spotify.ts';
import { Text } from './text.tsx';
import { colors, fonts, radius } from './theme.ts';

/** Barra do treino com a música do Spotify: capa, nome, voltar, tocar/pausar e avançar. */
export function MusicBar({ enabled, onHide }: { enabled: boolean; onHide: () => void }) {
  const state = useSpotify();
  const [connecting, setConnecting] = useState(false);
  const view = musicView(enabled, state);
  if (view === 'nada') return null;

  if (view === 'conectar') {
    return (
      <>
        <View style={st.bar}>
          <Pressable style={st.info} onPress={() => setConnecting(true)} accessibilityRole="button">
            <Art uri={null} />
            <View style={{ flex: 1 }}>
              <Text style={st.title} numberOfLines={1}>Controlar o Spotify daqui</Text>
              <Text style={[st.artist, { color: colors.lilac }]}>conectar</Text>
            </View>
          </Pressable>
          <Pressable style={st.btn} onPress={onHide} accessibilityRole="button" accessibilityLabel="Esconder a barra do Spotify">
            <Text style={st.close}>×</Text>
          </Pressable>
        </View>
        <SpotifyAccessSheet visible={connecting} onClose={() => setConnecting(false)} />
      </>
    );
  }

  const track = state?.track;
  const send = (name: 'play' | 'pause' | 'next' | 'previous') => spotify?.command(name).catch(() => {});
  const open = () => spotify?.openSpotify().catch(() => {});

  if (!track) {
    return (
      <View style={st.bar}>
        <Pressable style={st.info} onPress={open} accessibilityRole="button">
          <Art uri={null} />
          <View style={{ flex: 1 }}>
            <Text style={st.title} numberOfLines={1}>Nada tocando no Spotify</Text>
            <Text style={[st.artist, { color: colors.lilac }]}>abrir o Spotify</Text>
          </View>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={st.bar}>
      <Pressable style={st.info} onPress={open} accessibilityRole="button" accessibilityLabel={`${track.title}, ${track.artist}. Abrir o Spotify`}>
        <Art uri={track.art} />
        <View style={{ flex: 1 }}>
          <Text style={st.title} numberOfLines={1}>{track.title}</Text>
          {track.artist ? <Text style={st.artist} numberOfLines={1}>{track.artist}</Text> : null}
        </View>
      </Pressable>
      <Control icon="anterior" label="Música anterior" disabled={!track.canPrevious} onPress={() => send('previous')} />
      <Control icon={track.playing ? 'pausar' : 'tocar'} label={track.playing ? 'Pausar' : 'Tocar'} main onPress={() => send(track.playing ? 'pause' : 'play')} />
      <Control icon="proxima" label="Próxima música" disabled={!track.canNext} onPress={() => send('next')} />
    </View>
  );
}

/**
 * Explica e abre a liberação que o Android exige para controlar a música de outro app.
 * Fica aberta enquanto a pessoa vai às configurações, porque ela pode voltar para a ajuda.
 */
export function SpotifyAccessSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Conectar o Spotify">
      <Muted>
        O Android só deixa controlar a música de outro app com o “acesso a notificações”. O kargo usa isso só para ver e controlar o que toca no Spotify, e não lê suas notificações.
      </Muted>
      <BigButton title="Liberar acesso" onPress={() => spotify?.openAccessSettings().catch(() => {})} />
      <View style={st.help}>
        <Text style={st.title}>Apareceu “configuração restrita”?</Text>
        <Muted style={{ fontSize: 12 }}>
          É normal em app instalado por APK. Abra os dados do app, toque em ⋮ no canto, escolha “Permitir configurações restritas” e depois volte aqui e libere o acesso.
        </Muted>
        <LinkText onPress={() => spotify?.openAppInfo().catch(() => {})}>abrir os dados do app</LinkText>
      </View>
    </Sheet>
  );
}

function Art({ uri }: { uri: string | null }) {
  if (uri) return <Image source={{ uri }} style={st.art} />;
  return (
    <View style={[st.art, st.noArt]}>
      <Icon name="musica" size={20} color={colors.lilac} />
    </View>
  );
}

function Control({ icon, label, main, disabled, onPress }: { icon: 'anterior' | 'tocar' | 'pausar' | 'proxima'; label: string; main?: boolean; disabled?: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [st.btn, main && st.btnMain, { opacity: disabled ? 0.35 : pressed ? 0.7 : 1 }]}
    >
      <Icon name={icon} size={24} color={main ? colors.white : colors.text} />
    </Pressable>
  );
}

const st = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.card, borderColor: colors.line, borderWidth: 1, borderRadius: radius.md, padding: 6 },
  info: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 46 },
  art: { width: 46, height: 46, borderRadius: 8 },
  noArt: { backgroundColor: colors.acaiBg, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: fonts.textSemi, fontSize: 14, color: colors.text },
  artist: { fontFamily: fonts.text, fontSize: 12, color: colors.text2 },
  btn: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  btnMain: { backgroundColor: colors.acai },
  close: { fontFamily: fonts.text, fontSize: 22, color: colors.grey },
  help: { gap: 6, borderWidth: 1, borderColor: colors.line, borderRadius: 12, padding: 12 },
});
