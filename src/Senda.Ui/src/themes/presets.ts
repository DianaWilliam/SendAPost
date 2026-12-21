import { DEFAULT_THEME_ID, type ThemeDefinition } from './themeTypes';

export const BUILT_IN_THEMES: ThemeDefinition[] = [
  {
    id: DEFAULT_THEME_ID,
    name: 'SendAPost Dark',
    baseMode: 'dark',
    builtIn: true,
    colors: {
      background: '#020617',
      surface: '#0f172a',
      surfaceElevated: '#1e293b',
      border: '#334155',
      text: '#f1f5f9',
      textMuted: '#94a3b8',
      accent: '#2563eb',
      accentHover: '#3b82f6',
      editorBackground: '#020617',
      editorGutter: '#0b1220',
      syntaxKey: '#7dd3fc',
      syntaxString: '#86efac',
      syntaxNumber: '#fdba74',
      syntaxBoolean: '#f9a8d4',
      syntaxKeyword: '#93c5fd',
    },
  },
  {
    id: 'sendapost-light',
    name: 'SendAPost Light',
    baseMode: 'light',
    builtIn: true,
    colors: {
      background: '#f8fafc',
      surface: '#ffffff',
      surfaceElevated: '#f1f5f9',
      border: '#cbd5e1',
      text: '#0f172a',
      textMuted: '#475569',
      accent: '#2563eb',
      accentHover: '#1d4ed8',
      editorBackground: '#ffffff',
      editorGutter: '#f1f5f9',
      syntaxKey: '#0369a1',
      syntaxString: '#15803d',
      syntaxNumber: '#c2410c',
      syntaxBoolean: '#be185d',
      syntaxKeyword: '#1d4ed8',
    },
  },
  {
    id: 'midnight',
    name: 'Midnight',
    baseMode: 'dark',
    builtIn: true,
    colors: {
      background: '#05050a',
      surface: '#0e0e18',
      surfaceElevated: '#19192b',
      border: '#2d2d4a',
      text: '#e8eaf6',
      textMuted: '#8d92b8',
      accent: '#6366f1',
      accentHover: '#818cf8',
      editorBackground: '#06060d',
      editorGutter: '#0b0b14',
      syntaxKey: '#82aaff',
      syntaxString: '#c3e88d',
      syntaxNumber: '#f78c6c',
      syntaxBoolean: '#c792ea',
      syntaxKeyword: '#89ddff',
    },
  },
  {
    id: 'nord',
    name: 'Nord',
    baseMode: 'dark',
    builtIn: true,
    colors: {
      background: '#242933',
      surface: '#2e3440',
      surfaceElevated: '#3b4252',
      border: '#4c566a',
      text: '#eceff4',
      textMuted: '#9aa5b9',
      accent: '#5e81ac',
      accentHover: '#81a1c1',
      editorBackground: '#242933',
      editorGutter: '#2b303b',
      syntaxKey: '#88c0d0',
      syntaxString: '#a3be8c',
      syntaxNumber: '#d08770',
      syntaxBoolean: '#b48ead',
      syntaxKeyword: '#81a1c1',
    },
  },
  {
    id: 'dracula',
    name: 'Dracula',
    baseMode: 'dark',
    builtIn: true,
    colors: {
      background: '#1e1f29',
      surface: '#282a36',
      surfaceElevated: '#343746',
      border: '#44475a',
      text: '#f8f8f2',
      textMuted: '#9ca3c7',
      accent: '#bd93f9',
      accentHover: '#caa9fa',
      editorBackground: '#1e1f29',
      editorGutter: '#232530',
      syntaxKey: '#8be9fd',
      syntaxString: '#50fa7b',
      syntaxNumber: '#ffb86c',
      syntaxBoolean: '#ff79c6',
      syntaxKeyword: '#bd93f9',
    },
  },
  {
    id: 'catppuccin-mocha',
    name: 'Catppuccin Mocha',
    baseMode: 'dark',
    builtIn: true,
    colors: {
      background: '#11111b',
      surface: '#1e1e2e',
      surfaceElevated: '#313244',
      border: '#45475a',
      text: '#cdd6f4',
      textMuted: '#9399b2',
      accent: '#89b4fa',
      accentHover: '#b4befe',
      editorBackground: '#181825',
      editorGutter: '#1e1e2e',
      syntaxKey: '#89dceb',
      syntaxString: '#a6e3a1',
      syntaxNumber: '#fab387',
      syntaxBoolean: '#f5c2e7',
      syntaxKeyword: '#cba6f7',
    },
  },
];

export function resolveThemeById(
  themeId: string | null | undefined,
  customThemes: readonly ThemeDefinition[] = [],
): ThemeDefinition {
  if (themeId) {
    const customMatch = customThemes.find((t) => t.id === themeId);
    if (customMatch) {
      return customMatch;
    }

    const builtInMatch = BUILT_IN_THEMES.find((t) => t.id === themeId);
    if (builtInMatch) {
      return builtInMatch;
    }
  }

  return BUILT_IN_THEMES[0];
}
