import type { AppLanguageDto } from '../ipc/types';
import type { en } from './en';

export type AppLanguage = AppLanguageDto;
export type TranslationParams = Record<string, string | number>;
export type TranslationKey = keyof typeof en;
export type TranslationDictionary = Record<TranslationKey, string>;
