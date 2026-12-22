import { DOCUMENT } from '@angular/common';
import { Injectable, inject } from '@angular/core';
import { Meta, Title } from '@angular/platform-browser';
import { ActivatedRoute, NavigationEnd, Router } from '@angular/router';
import { filter } from 'rxjs/operators';
import { HU_PREFIX, Lang, TranslationService } from './translation.service';

const SITE_ORIGIN = 'https://price-tracker.gavaller.com';
const DEFAULT_DESCRIPTION: Record<Lang, string> = {
  en: 'Compare grocery prices across Hungarian stores, follow price history and promotions, explore shopping analytics, and create free price-drop alerts.',
  hu: 'Hasonlítsd össze a magyar áruházak élelmiszerárait, kövesd az ártörténetet és az akciókat, és állíts be ingyenes árcsökkenés-értesítőt.',
};

export interface SeoPage {
  title: string;
  description: string;
  /** Defaults to the current route, as the router writes it. */
  path?: string;
  robots?: string;
}

@Injectable({ providedIn: 'root' })
export class SeoService {
  private readonly document = inject(DOCUMENT);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly title = inject(Title);
  private readonly meta = inject(Meta);
  private readonly translation = inject(TranslationService);
  private lastPath: string | null = null;
  /** The page whose head the server already wrote (see keepServedHead). */
  private servedPage: string | null = null;

  /** The page language, which the address decides (see TranslationService). */
  get lang(): Lang {
    return this.translation.lang();
  }

  /** Absolute URL of a route path in the current language, e.g. /products/1 -> .../hu/products/1. */
  url(path: string, lang: Lang = this.lang): string {
    const clean = this.normalisePath(path);
    const localized = lang === 'hu' ? HU_PREFIX + (clean === '/' ? '' : clean) : clean;
    return SITE_ORIGIN + localized;
  }

  start(): void {
    // Only a head written by the server has a canonical link at this point.
    this.servedPage = this.document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href ?? null;
    if (!this.servedPage) this.updateFromRoute();
    this.router.events
      .pipe(filter((event): event is NavigationEnd => event instanceof NavigationEnd))
      .subscribe(() => this.updateFromRoute());
  }

  update(page: SeoPage): void {
    const path = page.path ?? this.router.url.split(/[?#]/, 1)[0];
    const canonicalUrl = this.url(path);
    const robots = page.robots ?? 'index, follow, max-image-preview:large';

    this.title.setTitle(page.title);
    this.setMeta('description', page.description);
    this.setMeta('robots', robots);
    this.setProperty('og:title', page.title);
    this.setProperty('og:description', page.description);
    this.setProperty('og:url', canonicalUrl);
    this.setProperty('og:type', 'website');
    this.setMeta('twitter:card', 'summary');
    this.setMeta('twitter:title', page.title);
    this.setMeta('twitter:description', page.description);
    this.setProperty('og:locale', this.lang === 'hu' ? 'hu_HU' : 'en_US');
    this.setCanonical(canonicalUrl);
    this.setAlternates(path, robots.startsWith('noindex'));
  }

  /**
   * Page-specific JSON-LD, such as a product with its prices. The site-wide
   * graph in index.html stays as it is. Every navigation clears this, so a
   * product's data never lingers on the next page.
   */
  setStructuredData(data: Record<string, unknown> | null): void {
    const id = 'page-structured-data';
    this.document.getElementById(id)?.remove();
    if (!data) return;
    const script = this.document.createElement('script');
    script.id = id;
    script.type = 'application/ld+json';
    script.textContent = JSON.stringify(data).replace(/</g, '\\u003c');
    this.document.head.appendChild(script);
  }

  private updateFromRoute(): void {
    // Sorting or searching changes only the query string. The page, and the
    // title and data it set for itself, stay the same.
    const path = this.router.url.split(/[?#]/, 1)[0];
    if (path === this.lastPath) return;
    this.lastPath = path;
    if (this.keepServedHead(path)) return;
    this.setStructuredData(null);
    let current = this.route.snapshot;
    while (current.firstChild) current = current.firstChild;

    const hu = this.lang === 'hu' ? current.data['hu'] : undefined;
    this.update({
      title: hu?.title ?? current.title ?? 'Price Tracker',
      description: hu?.description ?? current.data['description'] ?? DEFAULT_DESCRIPTION[this.lang],
      path,
      robots: current.data['robots'],
    });
  }

  /**
   * Product and category pages arrive with their own title, description and
   * price data (stores/page_meta.py). The route only knows a general title, so
   * the served head stays until the page has loaded its data, and for good
   * when that fails: a visitor or crawler then still gets the right one.
   */
  private keepServedHead(path: string): boolean {
    const served = this.servedPage;
    this.servedPage = null;
    return served !== null && this.decoded(served) === this.decoded(this.url(path));
  }

  /** The server and the router escape some characters differently. */
  private decoded(url: string): string {
    try {
      return decodeURIComponent(url);
    } catch {
      return url;
    }
  }

  private normalisePath(path: string): string {
    const cleanPath = path.split(/[?#]/, 1)[0];
    return cleanPath.startsWith('/') ? cleanPath : `/${cleanPath}`;
  }

  private setMeta(name: string, content: string): void {
    this.meta.updateTag({ name, content });
  }

  private setProperty(property: string, content: string): void {
    this.meta.updateTag({ property, content });
  }

  /**
   * hreflang links tell search engines that /x and /hu/x are the same page in
   * English and Hungarian, so each language's results show its own version.
   */
  private setAlternates(path: string, hidden: boolean): void {
    this.document.head.querySelectorAll('link[data-hreflang]').forEach((link) => link.remove());
    if (hidden) return;
    const alternates: [string, string][] = [
      ['en', this.url(path, 'en')],
      ['hu', this.url(path, 'hu')],
      ['x-default', this.url(path, 'en')],
    ];
    for (const [hreflang, href] of alternates) {
      const link = this.document.createElement('link');
      link.rel = 'alternate';
      link.hreflang = hreflang;
      link.href = href;
      link.setAttribute('data-hreflang', '');
      this.document.head.appendChild(link);
    }
  }

  private setCanonical(url: string): void {
    let link = this.document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!link) {
      link = this.document.createElement('link');
      link.rel = 'canonical';
      this.document.head.appendChild(link);
    }
    link.href = url;
  }
}
