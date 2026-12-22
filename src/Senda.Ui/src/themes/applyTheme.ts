import {
  DEFAULT_EDITOR_FONT_FAMILY,
  DEFAULT_EDITOR_FONT_SIZE,
  DEFAULT_UI_FONT_FAMILY,
  DEFAULT_UI_FONT_SIZE,
  resolveEditorFontStack,
  resolveUiFontStack,
} from './fonts';
import {
  THEME_COLOR_KEYS,
  type ThemeBaseMode,
  type ThemeColors,
  type ThemeDefinition,
} from './themeTypes';

export interface ThemeTypographyOptions {
  uiFontFamily?: string;
  uiFontSize?: number;
  editorFontFamily?: string;
  editorFontSize?: number;
}

const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

export function isValidHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR_REGEX.test(value.trim());
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.trim().slice(1);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function toHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return `#${clamp(r).toString(16).padStart(2, '0')}${clamp(g).toString(16).padStart(2, '0')}${clamp(b).toString(16).padStart(2, '0')}`;
}

export function mixHexColors(hexA: string, hexB: string, weightB: number): string {
  if (!isValidHexColor(hexA) || !isValidHexColor(hexB)) {
    return hexA;
  }
  const t = Math.max(0, Math.min(1, weightB));
  const [ar, ag, ab] = parseHexRgb(hexA);
  const [br, bg, bb] = parseHexRgb(hexB);
  return toHex(ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t);
}

export function hexToRgba(hex: string, alpha: number): string {
  if (!isValidHexColor(hex)) {
    return hex;
  }
  const [r, g, b] = parseHexRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${Math.max(0, Math.min(1, alpha))})`;
}

export function buildThemeCssVariables(
  theme: ThemeDefinition,
  typography: ThemeTypographyOptions | number = {},
): Record<string, string> {
  const c = theme.colors;
  const options: ThemeTypographyOptions =
    typeof typography === 'number' ? { editorFontSize: typography } : typography;

  const clampedEditorFontSize = Math.max(
    10,
    Math.min(22, Math.round(options.editorFontSize ?? DEFAULT_EDITOR_FONT_SIZE)),
  );
  const clampedUiFontSize = Math.max(
    13,
    Math.min(18, Math.round(options.uiFontSize ?? DEFAULT_UI_FONT_SIZE)),
  );
  const uiFontStack = resolveUiFontStack(options.uiFontFamily ?? DEFAULT_UI_FONT_FAMILY);
  const editorFontStack = resolveEditorFontStack(
    options.editorFontFamily ?? DEFAULT_EDITOR_FONT_FAMILY,
  );
  const isLight = theme.baseMode === 'light';

  // Semantic SendAPost variables (used by CodeMirror and custom CSS).
  const vars: Record<string, string> = {
    '--font-sans': uiFontStack,
    '--senda-ui-font-family': uiFontStack,
    '--senda-ui-font-size': `${clampedUiFontSize}px`,
    '--senda-editor-font-family': editorFontStack,
    '--senda-editor-font-size': `${clampedEditorFontSize}px`,
    '--senda-bg': c.background,
    '--senda-surface': c.surface,
    '--senda-surface-elevated': c.surfaceElevated,
    '--senda-border': c.border,
    '--senda-text': c.text,
    '--senda-text-muted': c.textMuted,
    '--senda-accent': c.accent,
    '--senda-accent-hover': c.accentHover,
    '--senda-accent-soft': hexToRgba(c.accent, isLight ? 0.14 : 0.25),
    '--senda-editor-bg': c.editorBackground,
    '--senda-editor-gutter': c.editorGutter,
    '--senda-editor-selection': hexToRgba(c.accent, isLight ? 0.22 : 0.32),
    '--senda-editor-active-line': hexToRgba(c.surfaceElevated, isLight ? 0.55 : 0.38),
    '--senda-scrollbar-thumb': c.border,
    '--senda-scrollbar-thumb-hover': mixHexColors(c.border, c.textMuted, 0.45),
    '--senda-syntax-key': c.syntaxKey,
    '--senda-syntax-string': c.syntaxString,
    '--senda-syntax-number': c.syntaxNumber,
    '--senda-syntax-boolean': c.syntaxBoolean,
    '--senda-syntax-keyword': c.syntaxKeyword,
    '--senda-syntax-punct': c.textMuted,
    '--senda-syntax-comment': mixHexColors(c.textMuted, c.editorBackground, 0.35),
  };

  // Override Tailwind v4 slate scale so every existing panel/modal/table adapts seamlessly.
  vars['--color-slate-950'] = c.background;
  vars['--color-slate-900'] = c.surface;
  vars['--color-slate-800'] = c.surfaceElevated;
  vars['--color-slate-700'] = c.border;
  vars['--color-slate-600'] = mixHexColors(c.border, c.textMuted, 0.4);
  vars['--color-slate-500'] = mixHexColors(c.border, c.textMuted, 0.72);
  vars['--color-slate-400'] = c.textMuted;
  vars['--color-slate-300'] = mixHexColors(c.textMuted, c.text, 0.45);
  vars['--color-slate-200'] = mixHexColors(c.textMuted, c.text, 0.75);
  vars['--color-slate-100'] = c.text;
  vars['--color-slate-50'] = isLight
    ? mixHexColors(c.text, '#000000', 0.15)
    : mixHexColors(c.text, '#ffffff', 0.35);

  // Override the full Tailwind v4 blue accent scale (50..950) so @theme defaults never leak across themes.
  vars['--color-blue-50'] = isLight
    ? mixHexColors(c.accent, '#ffffff', 0.9)
    : mixHexColors(c.accentHover, '#ffffff', 0.88);
  vars['--color-blue-100'] = isLight
    ? mixHexColors(c.accent, '#ffffff', 0.78)
    : mixHexColors(c.accentHover, '#ffffff', 0.75);
  vars['--color-blue-200'] = isLight
    ? mixHexColors(c.accent, '#ffffff', 0.55)
    : mixHexColors(c.accentHover, '#ffffff', 0.55);
  vars['--color-blue-300'] = isLight
    ? mixHexColors(c.accent, '#000000', 0.2)
    : mixHexColors(c.accentHover, '#ffffff', 0.35);
  vars['--color-blue-400'] = isLight ? c.accent : mixHexColors(c.accentHover, '#ffffff', 0.2);
  vars['--color-blue-500'] = c.accentHover;
  vars['--color-blue-600'] = c.accent;
  vars['--color-blue-700'] = isLight
    ? mixHexColors(c.accent, '#000000', 0.22)
    : mixHexColors(c.accent, '#000000', 0.18);
  vars['--color-blue-800'] = mixHexColors(c.accent, '#000000', 0.34);
  vars['--color-blue-900'] = mixHexColors(c.accent, '#000000', 0.48);
  vars['--color-blue-950'] = mixHexColors(c.accent, '#000000', 0.68);

  if (theme.paletteOverrides) {
    for (const [key, value] of Object.entries(theme.paletteOverrides)) {
      vars[key] = value;
    }
  }

  return vars;
}

export function applyThemeToDocument(
  theme: ThemeDefinition,
  typography: ThemeTypographyOptions | number = {},
): void {
  if (typeof document === 'undefined') {
    return;
  }

  const root = document.documentElement;
  const vars = buildThemeCssVariables(theme, typography);

  for (const [key, value] of Object.entries(vars)) {
    root.style.setProperty(key, value);
  }

  root.style.colorScheme = theme.baseMode;
  root.classList.toggle('dark', theme.baseMode === 'dark');
  root.classList.toggle('light', theme.baseMode === 'light');
  root.dataset.themeId = theme.id;
  root.dataset.themeMode = theme.baseMode;
}

export function serializeThemeJson(theme: ThemeDefinition): string {
  const payload = {
    schemaVersion: 1,
    id: theme.id,
    name: theme.name,
    baseMode: theme.baseMode,
    colors: theme.colors,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseThemeJson(
  rawJson: string,
): { ok: true; theme: ThemeDefinition } | { ok: false; error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (error) {
    return {
      ok: false,
      error: `Invalid JSON: ${error instanceof Error ? error.message : 'parse error'}`,
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Theme JSON must be an object.' };
  }

  const record = parsed as Record<string, unknown>;
  const rawName = typeof record.name === 'string' ? record.name.trim() : '';
  if (!rawName) {
    return { ok: false, error: "Theme is missing required 'name'." };
  }

  const rawId =
    typeof record.id === 'string' && record.id.trim().length > 0
      ? record.id.trim()
      : `custom-${
          rawName
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '') || crypto.randomUUID().slice(0, 8)
        }`;

  const rawBaseMode =
    typeof record.baseMode === 'string' ? record.baseMode.trim().toLowerCase() : 'dark';
  const baseMode: ThemeBaseMode = rawBaseMode === 'light' ? 'light' : 'dark';

  const rawColors = record.colors;
  if (!rawColors || typeof rawColors !== 'object') {
    return { ok: false, error: "Theme is missing required 'colors' object." };
  }

  const colorRecord = rawColors as Record<string, unknown>;
  const validatedColors = {} as ThemeColors;
  for (const key of THEME_COLOR_KEYS) {
    const val = colorRecord[key];
    if (!isValidHexColor(val)) {
      return { ok: false, error: `Color '${key}' must be a valid #RRGGBB hex value.` };
    }
    validatedColors[key] = val.trim().toLowerCase();
  }

  return {
    ok: true,
    theme: {
      id: rawId,
      name: rawName,
      baseMode,
      builtIn: false,
      colors: validatedColors,
    },
  };
}
