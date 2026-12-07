import '@/global.css';

import { Platform } from 'react-native';

export const Colors = {
  light: {
    text: '#273A48',
    background: '#F8FAFC',
    card: '#FFFFFF',
    backgroundElement: '#F1F5F9',
    backgroundSelected: '#E5E7EB',
    textSecondary: '#64748B',
    border: '#E5E7EB',
    primary: '#BFD535',
    primaryForeground: '#273A48',
    brandSoft: '#F2F8D4',
    error: '#DC2626',
    bubbleIn: '#FFFFFF',
    bubbleOut: '#E9F3C2',
  },
  dark: {
    text: '#F8FAFC',
    background: '#17232C',
    card: '#273A48',
    backgroundElement: '#1F2D37',
    backgroundSelected: '#2E4250',
    textSecondary: '#CBD5E1',
    border: '#3B4B58',
    primary: '#BFD535',
    primaryForeground: '#17232C',
    brandSoft: '#2F3D21',
    error: '#F87171',
    bubbleIn: '#273A48',
    bubbleOut: '#3A4A22',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    sans: 'system-ui',
    serif: 'ui-serif',
    rounded: 'ui-rounded',
    mono: 'ui-monospace',
  },
  default: {
    sans: 'sans-serif',
    serif: 'serif',
    rounded: 'sans-serif',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
