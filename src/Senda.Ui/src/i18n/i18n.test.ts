import { describe, expect, it } from 'vitest';
import { en } from './en';
import { normalizeLanguage, SUPPORTED_LANGUAGES, translate } from './index';
import { ptBR } from './ptBR';
import type { TranslationKey } from './types';

function extractPlaceholders(value: string): string[] {
  const matches = value.match(/\{\{([a-zA-Z0-9_]+)\}\}/g) ?? [];
  return Array.from(new Set(matches)).sort();
}

describe('i18n engine', () => {
  it('maintains 1:1 key parity between en and pt-BR dictionaries', () => {
    const enKeys = Object.keys(en).sort();
    const ptKeys = Object.keys(ptBR).sort();
    expect(ptKeys).toEqual(enKeys);
  });

  it('has non-empty strings for all keys in en and pt-BR', () => {
    for (const [key, value] of Object.entries(en)) {
      expect(value.trim().length, `en['${key}'] must be non-empty`).toBeGreaterThan(0);
    }
    for (const [key, value] of Object.entries(ptBR)) {
      expect(value.trim().length, `ptBR['${key}'] must be non-empty`).toBeGreaterThan(0);
    }
  });

  it('maintains identical placeholder sets per key across en and pt-BR', () => {
    for (const key of Object.keys(en) as TranslationKey[]) {
      const enPlaceholders = extractPlaceholders(en[key]);
      const ptPlaceholders = extractPlaceholders(ptBR[key]);
      expect(ptPlaceholders, `Placeholder mismatch for '${key}'`).toEqual(enPlaceholders);
    }
  });

  it('normalizes supported and fallback language codes', () => {
    expect(SUPPORTED_LANGUAGES.map((l) => l.id)).toEqual(['en', 'pt-BR']);
    expect(normalizeLanguage('pt-BR')).toBe('pt-BR');
    expect(normalizeLanguage('pt_br')).toBe('pt-BR');
    expect(normalizeLanguage(' PT-br ')).toBe('pt-BR');
    expect(normalizeLanguage('en')).toBe('en');
    expect(normalizeLanguage('fr-FR')).toBe('en');
    expect(normalizeLanguage(null)).toBe('en');
    expect(normalizeLanguage(undefined)).toBe('en');
  });

  it('interpolates parameters and falls back cleanly', () => {
    expect(translate('en', 'nav.diagnosticPlural', { count: 3 })).toBe('3 diagnostics');
    expect(translate('pt-BR', 'nav.diagnosticPlural', { count: 3 })).toBe('3 diagnósticos');
    expect(translate('fr-FR', 'common.save')).toBe('Save');
    expect(
      translate('pt-BR', 'modals.importCollectionSuccessToast', { folders: 2, requests: 5 }),
    ).toBe('Importadas 2 pasta(s) e 5 requisição(ões).');
    expect(translate('en', 'nav.diagnosticPlural')).toBe('{{count}} diagnostics');
    expect(translate('pt-BR', 'non.existent.key' as TranslationKey)).toBe('non.existent.key');
  });
});
