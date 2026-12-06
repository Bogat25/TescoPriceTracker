import { Injectable, signal } from '@angular/core';
import en from '../../assets/i18n/en.json';
import hu from '../../assets/i18n/hu.json';

export type Lang = 'en' | 'hu';

const COOKIE_KEY = 'tpt_lang';
const DICTIONARIES: Record<Lang, Record<string, string>> = { en, hu };

/** URL prefix of the Hungarian site. English pages have none. */
export const HU_PREFIX = '/hu';

function getCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
  return match ? decodeURIComponent(match[1]) : null;
}

function setCookie(name: string, value: string, days = 365): void {
  const exp = new Date(Date.now() + days * 864e5).toUTCString();
  document.cookie = `${name}=${encodeURIComponent(value)}; expires=${exp}; path=/; SameSite=Lax`;
}

function detectBrowserLang(): Lang {
  const nav = navigator.language || (navigator as any).userLanguage || '';
  return nav.toLowerCase().startsWith('hu') ? 'hu' : 'en';
}

/**
 * The language of the page, read from the address. nginx serves the Hungarian
 * site under /hu/ with <base href="/hu/">, so every router link stays inside
 * it, and search engines can index both languages at their own URLs.
 */
export function pageLang(doc: Document = document): Lang {
  const base = doc.querySelector('base')?.getAttribute('href') ?? '/';
  return base.startsWith(HU_PREFIX + '/') ? 'hu' : 'en';
}

/** The same page in the other language: `/products/1` <-> `/hu/products/1`. */
export function localizedUrl(lang: Lang, location: Pick<Location, 'pathname' | 'search' | 'hash'>): string {
  const path = location.pathname.replace(/^\/hu(?=\/|$)/, '') || '/';
  const target = lang === 'hu' ? HU_PREFIX + (path === '/' ? '' : path) : path;
  return (target || '/') + location.search + location.hash;
}

@Injectable({ providedIn: 'root' })
export class TranslationService {
  readonly lang = signal<Lang>(pageLang());

  constructor() {
    this.sendToPreferredLanguage();
  }

  /**
   * A visitor who chose Hungarian, or whose browser asks for it on a first
   * visit, gets the Hungarian address of the English page they opened. A
   * Hungarian address is never redirected: it is what a search result or a
   * shared link pointed to.
   */
  private sendToPreferredLanguage(): void {
    if (this.lang() === 'hu') return;
    const cookie = getCookie(COOKIE_KEY);
    const preferred: Lang = cookie === 'en' || cookie === 'hu' ? cookie : detectBrowserLang();
    if (!cookie) setCookie(COOKIE_KEY, preferred);
    if (preferred === 'hu') window.location.replace(localizedUrl('hu', window.location));
  }

  setLang(lang: Lang): void {
    setCookie(COOKIE_KEY, lang);
    if (lang === this.lang()) return;
    window.location.assign(localizedUrl(lang, window.location));
  }

  t(key: string): string {
    const dict = DICTIONARIES[this.lang()];
    return dict[key] ?? DICTIONARIES['en'][key] ?? key;
  }
}
