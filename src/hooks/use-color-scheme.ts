import { useColorScheme as useRNColorScheme } from 'react-native';

import { useThemePreference } from '@/providers/theme-preference-provider';

export function useColorScheme(): 'light' | 'dark' {
  const pref = useThemePreference();
  const rnScheme = useRNColorScheme();

  if (pref) {
    return pref.resolvedScheme;
  }
  return rnScheme === 'dark' ? 'dark' : 'light';
}
