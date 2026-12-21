export type ThemeBaseMode = 'dark' | 'light';

export interface ThemeColors {
  background: string;
  surface: string;
  surfaceElevated: string;
  border: string;
  text: string;
  textMuted: string;
  accent: string;
  accentHover: string;
  editorBackground: string;
  editorGutter: string;
  syntaxKey: string;
  syntaxString: string;
  syntaxNumber: string;
  syntaxBoolean: string;
  syntaxKeyword: string;
}

export interface ThemeDefinition {
  id: string;
  name: string;
  baseMode: ThemeBaseMode;
  builtIn?: boolean;
  colors: ThemeColors;
  /** Internal CSS variable overrides for built-in presets (not serialized in custom theme JSON). */
  paletteOverrides?: Record<string, string>;
}

export const THEME_COLOR_KEYS: Array<keyof ThemeColors> = [
  'background',
  'surface',
  'surfaceElevated',
  'border',
  'text',
  'textMuted',
  'accent',
  'accentHover',
  'editorBackground',
  'editorGutter',
  'syntaxKey',
  'syntaxString',
  'syntaxNumber',
  'syntaxBoolean',
  'syntaxKeyword',
];

export const DEFAULT_THEME_ID = 'postman-dark';
