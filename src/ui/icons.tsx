import type { ColorValue } from 'react-native';
import Svg, { Path } from 'react-native-svg';

type Name = 'treinar' | 'historico' | 'fichas' | 'exercicios' | 'grupos' | 'ajustes' | 'editar' | 'apagar' | 'compartilhar' | 'musica' | 'anterior' | 'tocar' | 'pausar' | 'proxima';

const PATHS: Record<Name, string[]> = {
  treinar: ['M5 9v6M8 7v10M16 7v10M19 9v6M8 12h8'],
  historico: ['M4 6h16v14H4z', 'M4 10h16M9 3v4M15 3v4'],
  fichas: ['M3 7h7l2 2h9v10H3z'],
  exercicios: ['M4 19l5-6 4 3 7-9', 'M15 7h5v5'],
  grupos: ['M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z', 'M3 19c0-3 2.5-5 6-5s6 2 6 5', 'M16 5.5a3 3 0 0 1 0 5.5M17.5 14.5c2.2.6 3.5 2.3 3.5 4.5'],
  editar: ['M4 20h4L19 9l-4-4L4 16z', 'M13.5 6.5l4 4'],
  apagar: ['M4 7h16', 'M9 7V4h6v3', 'M6 7l1 13h10l1-13', 'M10 11v6M14 11v6'],
  compartilhar: ['M12 15V3.5', 'M8 7l4-4 4 4', 'M5 12v8h14v-8'],
  musica: ['M9 18V6l10-2v12', 'M9 18a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z', 'M19 16a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z'],
  anterior: ['M18 6v12l-9-6z', 'M6 6v12'],
  tocar: ['M8 5v14l11-7z'],
  pausar: ['M9 6v12M15 6v12'],
  proxima: ['M6 6v12l9-6z', 'M18 6v12'],
  ajustes: [
    'M12 15.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4Z',
    'M19.4 13.5l1.6 1.2-1.8 3.1-1.9-.7a7 7 0 0 1-1.8 1l-.3 2h-3.6l-.3-2a7 7 0 0 1-1.8-1l-1.9.7-1.8-3.1 1.6-1.2a7 7 0 0 1 0-2.1L3 10.3l1.8-3.1 1.9.7a7 7 0 0 1 1.8-1l.3-2h3.6l.3 2a7 7 0 0 1 1.8 1l1.9-.7 1.8 3.1-1.6 1.2a7 7 0 0 1 0 2.1Z',
  ],
};

export function Icon({ name, color, size = 22 }: { name: Name; color: ColorValue; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {PATHS[name].map((d) => (
        <Path key={d} d={d} stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
      ))}
    </Svg>
  );
}
