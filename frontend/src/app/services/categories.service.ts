import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, catchError, map, of, tap } from 'rxjs';
import { AppConfigService } from './app-config.service';

/** One shared category, with how many products each selected store has in it. */
export interface CategoryInfo {
  id: string;
  /** The canonical path, e.g. ["Alapvető élelmiszerek", "Tejtermékek"]. */
  names: string[];
  /** The last level, which is what the filter shows. */
  name: string;
  counts: Record<string, number>;
  products: number;
  image_url?: string | null;
}

/** Router link of a category's own page: /categories/<group>/<department>. */
export function categoryLink(id: string): string[] {
  return ['/categories', ...id.split('/')];
}

/**
 * The shared category vocabulary.
 *
 * Categories are learned from the products the stores have in common, so the
 * list depends on which stores are selected and has to be reloaded when that
 * changes. It is legitimately empty — before the first mapping is built, or
 * for a store combination with nothing in common — and the filter hides itself
 * rather than offering a choice that would return nothing.
 */
@Injectable({ providedIn: 'root' })
export class CategoriesService {
  private http = inject(HttpClient);
  private config = inject(AppConfigService);

  readonly categories = signal<CategoryInfo[]>([]);
  readonly loaded = signal(false);
  /**
   * The last load failed (a network error, a rate limit). The list is then
   * empty because it is unknown, not because the categories do not exist.
   */
  readonly failed = signal(false);
  /** The chosen category id, or '' for every category. */
  readonly selected = signal('');

  readonly available = computed(() => this.categories().length > 0);

  private lastLoad?: { stores: string; expires: number };

  load(stores: string): Observable<CategoryInfo[]> {
    if (this.lastLoad?.stores === stores && this.lastLoad.expires > Date.now()) {
      if (this.selected() && !this.find(this.selected())) this.clear();
      return of(this.categories());
    }
    return this.http
      .get<{ categories: CategoryInfo[] }>(`${this.config.apiBaseUrl}/categories`, {
        params: stores ? { stores } : {},
      })
      .pipe(
        map((res) => ({ categories: res?.categories ?? [], failed: false })),
        catchError(() => of({ categories: [] as CategoryInfo[], failed: true })),
        tap(({ categories, failed }) => {
          this.lastLoad = failed ? undefined : { stores, expires: Date.now() + 60_000 };
          this.categories.set(categories);
          this.loaded.set(true);
          this.failed.set(failed);
          // A category that the new store selection does not offer must not
          // stay selected, or every page would come back empty. After a failed
          // load nothing is known, so the selection stays.
          if (!failed && this.selected() && !categories.some((c) => c.id === this.selected())) this.selected.set('');
        }),
        map(({ categories }) => categories),
      );
  }

  /** Match parts of the department or its parent, with or without Hungarian accents. */
  matching(query: string): CategoryInfo[] {
    const normalize = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    const words = normalize(query).trim().split(/\s+/);
    if (!words[0]) return this.categories();
    return this.categories().filter(category => {
      const path = normalize(category.names.join(' '));
      return words.every(word => path.includes(word));
    });
  }

  select(id: string): void {
    this.selected.set(this.categories().some((c) => c.id === id) ? id : '');
  }

  /** Select a category the list could not confirm because it failed to load. */
  selectUnconfirmed(id: string): void {
    this.selected.set(id);
  }

  clear(): void {
    this.selected.set('');
  }

  /** Value for the API ``category`` query parameter ('' = no filter). */
  categoryParam(): string {
    return this.selected();
  }

  name(id: string): string {
    return this.categories().find((c) => c.id === id)?.name ?? id;
  }

  find(id: string): CategoryInfo | undefined {
    return this.categories().find((c) => c.id === id);
  }
}
