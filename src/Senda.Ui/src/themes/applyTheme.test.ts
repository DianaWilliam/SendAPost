import { describe, expect, it } from 'vitest';
import {
  buildThemeCssVariables,
  isValidHexColor,
  parseThemeJson,
  serializeThemeJson,
} from './applyTheme';
import { BUILT_IN_THEMES } from './presets';
import { DEFAULT_THEME_ID } from './themeTypes';

describe('theme engine', () => {
  it('validates #RRGGBB hex colors', () => {
    expect(isValidHexColor('#0f172a')).toBe(true);
    expect(isValidHexColor('#fff')).toBe(false);
    expect(isValidHexColor('blue')).toBe(false);
  });

  it('uses Postman Dark as default with exact palette overrides', () => {
    expect(DEFAULT_THEME_ID).toBe('postman-dark');
    const postman = BUILT_IN_THEMES.find((t) => t.id === 'postman-dark')!;
    expect(postman).toBeDefined();
    const vars = buildThemeCssVariables(postman);
    expect(vars['--color-slate-950']).toBe('#1c1c1c');
    expect(vars['--color-blue-500']).toBe('#ff6c37');
    expect(vars['--color-blue-600']).toBe('#ed5620');
    expect(vars['--color-blue-950']).toBe('#431407');
    expect(vars['--senda-ui-font-size']).toBe('15px');
    expect(vars['--senda-ui-font-family']).toContain('"Inter"');
  });

  it('overrides the full Tailwind blue scale so Postman orange never leaks into other themes', () => {
    const sendaDark = BUILT_IN_THEMES.find((t) => t.id === 'sendapost-dark')!;
    const vars = buildThemeCssVariables(sendaDark);
    expect(vars['--color-blue-600']).toBe(sendaDark.colors.accent);
    expect(vars['--color-blue-50']).toBeDefined();
    expect(vars['--color-blue-800']).toBeDefined();
    expect(vars['--color-blue-900']).toBeDefined();
    expect(vars['--color-blue-950']).toBeDefined();
    expect(vars['--color-blue-950']).not.toBe('#431407');
    expect(vars['--color-blue-500']).not.toBe('#ff6c37');
  });

  it('builds semantic, Tailwind override, and typography CSS variables', () => {
    const light = BUILT_IN_THEMES.find((t) => t.id === 'sendapost-light')!;
    const vars = buildThemeCssVariables(light, {
      uiFontFamily: 'segoe',
      uiFontSize: 16,
      editorFontFamily: 'jetbrains-mono',
      editorFontSize: 15,
    });
    expect(vars['--senda-bg']).toBe(light.colors.background);
    expect(vars['--color-slate-950']).toBe(light.colors.background);
    expect(vars['--color-blue-600']).toBe(light.colors.accent);
    expect(vars['--senda-ui-font-family']).toContain('"Segoe UI"');
    expect(vars['--senda-ui-font-size']).toBe('16px');
    expect(vars['--senda-editor-font-family']).toContain('"JetBrains Mono"');
    expect(vars['--senda-editor-font-size']).toBe('15px');
  });

  it('round-trips theme JSON and rejects invalid hex colors', () => {
    const nord = BUILT_IN_THEMES.find((t) => t.id === 'nord')!;
    const json = serializeThemeJson(nord);
    const parsed = parseThemeJson(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.theme.name).toBe('Nord');
      expect(parsed.theme.colors.accent).toBe(nord.colors.accent);
    }

    const broken = parseThemeJson(
      JSON.stringify({ name: 'Bad', baseMode: 'dark', colors: { background: 'red' } }),
    );
    expect(broken.ok).toBe(false);
  });
});
