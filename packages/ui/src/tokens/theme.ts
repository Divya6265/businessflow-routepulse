export type ThemeMode = 'light' | 'dark' | 'system';
export type ResolvedTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'bf-theme';

export const DESIGN_TOKENS = {
  spacing: [4, 8, 12, 16, 20, 24, 32, 40, 48] as const,
  radii: {
    control: 6,
    input: 8,
    card: 10,
    modal: 12,
  },
  fontFamily: 'Inter',
} as const;
