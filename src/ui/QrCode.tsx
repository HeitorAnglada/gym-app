// o pacote também exporta "qrcode" pelo nome, mas só nos tipos o default é garantido
// eslint-disable-next-line import/no-named-as-default
import qrcode from 'qrcode-generator';
import { useMemo } from 'react';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { SHARE_PAGE } from '../domain/compartilhar.ts';
import { colors } from './theme.ts';

/** Acima disto os quadradinhos ficam pequenos demais para a câmera ler na tela do celular. */
const MAX_MODULES = 125;
const QUIET = 4;

/** Desenho do QR code do link da ficha, ou null quando a ficha é grande demais para um QR legível. */
export function qrPath(code: string): { size: number; d: string } | null {
  try {
    const qr = qrcode(0, 'L');
    // o código é só A–Z e 2–7: o modo alfanumérico deixa o QR bem menor
    qr.addData(`${SHARE_PAGE}#`, 'Byte');
    qr.addData(code, 'Alphanumeric');
    qr.make();
    const n = qr.getModuleCount();
    if (n > MAX_MODULES) return null;
    let d = '';
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (!qr.isDark(y, x)) continue;
        let w = 1;
        while (x + w < n && qr.isDark(y, x + w)) w++;
        d += `M${x + QUIET} ${y + QUIET}h${w}v1h-${w}z`;
        x += w;
      }
    }
    return { size: n + QUIET * 2, d };
  } catch {
    return null; // não coube nem no maior QR
  }
}

export function QrCode({ code, size }: { code: string; size: number }) {
  const qr = useMemo(() => qrPath(code), [code]);
  if (!qr) return null;
  return (
    <View style={{ width: size, height: size, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.white }} accessible accessibilityRole="image" accessibilityLabel="QR code da ficha">
      <Svg width={size} height={size} viewBox={`0 0 ${qr.size} ${qr.size}`}>
        <Path d={qr.d} fill={colors.bg} />
      </Svg>
    </View>
  );
}
