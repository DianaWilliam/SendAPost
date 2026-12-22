import { useCallback, useEffect } from 'react';
import { useSettingsStore } from '../state/settingsStore';
import { normalizeLanguage, SUPPORTED_LANGUAGES, translate } from './translator';
import type { AppLanguage, TranslationKey, TranslationParams } from './types';

export { SUPPORTED_LANGUAGES, normalizeLanguage, translate };
export type {
  AppLanguage,
  TranslationDictionary,
  TranslationKey,
  TranslationParams,
} from './types';

export function useTranslation() {
  const rawLanguage = useSettingsStore((s) => s.settings.language);
  const language: AppLanguage = normalizeLanguage(rawLanguage);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = language;
    }
  }, [language]);

  const t = useCallback(
    (key: TranslationKey, params?: TranslationParams) => translate(language, key, params),
    [language],
  );

  return { t, language };
}
