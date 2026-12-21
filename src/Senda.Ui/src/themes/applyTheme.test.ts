import { describe, expect, it } from 'vitest';
import {
  buildThemeCssVariables,
  isValidHexColor,
  parseThemeJson,
  serializeThemeJson,
} from './applyTheme';
import { BUILT_IN_THEMES } from './presets';

describe('theme engine', () => {
  it('validates #RRGGBB hex colors', () => {
    expect(isValidHexColor('#0f172a')).toBe(true);
    expect(isValidHexColor('#fff')).toBe(false);
    expect(isValidHexColor('blue')).toBe(false);
  });

  it('builds semantic and Tailwind override CSS variables', () => {
    const light = BUILT_IN_THEMES.find((t) => t.id === 'sendapost-light')!;
    const vars = buildThemeCssVariables(light, 15);
    expect(vars['--senda-bg']).toBe(light.colors.background);
    expect(vars['--color-slate-950']).toBe(light.colors.background);
    expect(vars['--color-blue-600']).toBe(light.colors.accent);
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

    const broken = parseThemeJson(JSON.stringify({ name: 'Bad', baseMode: 'dark', colors: { background: 'red' } }));
    expect(broken.ok).toBe(false);
  });
});
