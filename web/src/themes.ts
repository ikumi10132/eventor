import type { Theme } from '../../api/src/types';

export const COLOR_LABELS: Record<Theme['color'], string> = {
  pink: 'ピンク',
  red: '赤',
  orange: 'オレンジ',
  green: '緑',
  teal: '青緑',
  blue: '青',
  purple: '紫',
  navy: '紺',
};
/** 色を選ぶボタンの見本 (ライトの色) */
export const COLOR_SWATCH: Record<Theme['color'], string> = {
  pink: '#b8336f',
  red: '#c0392b',
  orange: '#b4530a',
  green: '#1e7f55',
  teal: '#0f766e',
  blue: '#2f5bd3',
  purple: '#7c3aed',
  navy: '#1e3a8a',
};
export const BACKGROUND_LABELS: Record<Theme['background'], string> = {
  plain: '無地',
  soft: 'グラデーション',
  dots: '水玉',
  confetti: '紙吹雪',
};
export const themeClass = (t: Theme) => `theme-${t.color} bg-${t.background}`;
