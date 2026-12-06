import ar from './ar.json';
import en from './en.json';
import type { LocaleCode } from '@shared/types';
import { useAppStore } from '../state/use-app-store';

type Dict = Record<string, unknown>;

const dictionaries: Record<LocaleCode, Dict> = { ar, en };

function resolvePath(dict: Dict, key: string): string {
  const parts = key.split('.');
  let current: unknown = dict;
  for (const part of parts) {
    if (current && typeof current === 'object' && part in (current as Dict)) {
      current = (current as Dict)[part];
    } else {
      return key;
    }
  }
  return typeof current === 'string' ? current : key;
}

export function translate(
  locale: LocaleCode,
  key: string,
  params?: Record<string, string | number>
): string {
  let text = resolvePath(dictionaries[locale], key);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
    }
  }
  return text;
}

export function useI18n() {
  const locale = useAppStore((s) => s.settings.locale);
  const t = (key: string, params?: Record<string, string | number>) =>
    translate(locale, key, params);
  return { locale, dir: locale === 'ar' ? ('rtl' as const) : ('ltr' as const), t };
}
