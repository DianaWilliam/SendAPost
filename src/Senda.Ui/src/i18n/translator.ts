import { en } from './en';
import { ptBR } from './ptBR';
import type {
  AppLanguage,
  TranslationDictionary,
  TranslationKey,
  TranslationParams,
} from './types';

export const SUPPORTED_LANGUAGES: ReadonlyArray<{ id: AppLanguage; label: string }> = [
  { id: 'en', label: 'English' },
  { id: 'pt-BR', label: 'Português (Brasil)' },
];

const DICTIONARIES: Record<AppLanguage, TranslationDictionary> = {
  en,
  'pt-BR': ptBR,
};

export function normalizeLanguage(value: string | null | undefined): AppLanguage {
  const normalized = value?.trim().toLowerCase();
  if (normalized === 'pt-br' || normalized === 'pt_br') {
    return 'pt-BR';
  }
  return 'en';
}

export function translate(
  language: string | null | undefined,
  key: TranslationKey,
  params?: TranslationParams,
): string {
  const resolved = normalizeLanguage(language);
  const template = DICTIONARIES[resolved]?.[key] ?? en[key] ?? key;

  if (!params) {
    return template;
  }

  return template.replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (match, name: string) => {
    const replacement = params[name];
    return replacement !== undefined ? String(replacement) : match;
  });
}
