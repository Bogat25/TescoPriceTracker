import { StoreImage } from '../shared/store-image/store-image';
import { Component, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { switchMap } from 'rxjs';
import { CategoriesService, CategoryInfo, categoryLink } from '../services/categories.service';
import { StoresService } from '../services/stores.service';
import { TranslatePipe } from '../shared/translate.pipe';

interface CategoryGroup {
  name: string;
  categories: CategoryInfo[];
}

/**
 * Every category with its own page, grouped by the top level. Search engines
 * find the category pages through these links, and visitors get an overview
 * of what the stores sell.
 */
@Component({
  selector: 'app-categories-page',
  imports: [StoreImage, RouterLink, TranslatePipe, DecimalPipe],
  template: `
    <div class="cat-page hex-slide-in">
      <header class="page-head">
        <h1>{{ 'categories.title' | translate }}</h1>
        <p>{{ 'categories.sub' | translate }}</p>
      </header>

      @if (categories.available()) {
        <input type="search" #search [placeholder]="'categories.search' | translate"
               [attr.aria-label]="'categories.search' | translate" (input)="term.set(search.value)" />
      }
      @if (!categories.loaded()) {
        <div class="cat-loading"><span class="loading loading-spinner loading-lg"></span></div>
      } @else if (!groups().length) {
        <p class="cat-sub">{{ (categories.available() ? 'categories.noMatch' : 'categories.empty') | translate }}</p>
      } @else {
        <div class="cat-groups">
          @for (group of groups(); track group.name) {
            <section class="cat-group">
              <h2 class="cat-group-title">{{ group.name }}</h2>
              <ul class="cat-list">
                @for (category of group.categories; track category.id) {
                  <li>
                    <a class="cat-link" [routerLink]="link(category)">
                      @if (category.image_url; as photo) { <img class="category-photo" [storeImage]="photo" alt="" width="38" height="38" loading="lazy" referrerpolicy="no-referrer"/> }<span>{{ category.name }}</span>
                      <span class="cat-count">{{ category.products | number }}</span>
                    </a>
                  </li>
                }
              </ul>
            </section>
          }
        </div>
      }
    </div>
  `,
  styles: [`
    input {
      width:min(100%,480px); font-size:16px; margin-bottom:20px; padding:10px 14px;
      border-radius:8px; border:1px solid var(--border-color); background:var(--surface-card);
    }
    .cat-sub { font-size: 14px; color: var(--text-secondary); margin: 4px 0 20px; }
    .cat-loading { display: flex; justify-content: center; padding: 48px 0; }
    .cat-groups { columns: 300px; column-gap: 24px; }
    .cat-group {
      break-inside: avoid; margin-bottom: 20px; padding: 18px 20px; border-radius: 10px;
      background: var(--surface-card); border: 1px solid var(--border-color);
    }
    .cat-group-title { font-size: 18px; font-weight: 650; color: var(--text-primary); margin-bottom: 8px; }
    .cat-list { list-style: none; margin: 0; padding: 0; }
    .cat-link {
      display: flex; justify-content: space-between; gap: 12px; padding: 10px 0;
      font-size: 14px; color: var(--text-secondary); text-decoration: none;
      border-top: 1px solid var(--border-color);
    }
    li:first-child .cat-link { border-top: 0; }
    .cat-link:hover { color: var(--brand); text-decoration: underline; }
    .cat-count { color: var(--text-muted); font-variant-numeric: tabular-nums; }
  `],
})
export class CategoriesPage {
  readonly categories = inject(CategoriesService);
  private stores = inject(StoresService);

  readonly term = signal('');
  readonly groups = computed<CategoryGroup[]>(() => {
    const groups = new Map<string, CategoryInfo[]>();
    for (const category of this.categories.matching(this.term())) {
      const name = category.names[0] ?? '';
      groups.set(name, [...(groups.get(name) ?? []), category]);
    }
    return [...groups].map(([name, categories]) => ({ name, categories }));
  });

  constructor() {
    this.stores.load().pipe(
      switchMap(() => this.categories.load(this.stores.storesParam())),
      takeUntilDestroyed(),
    ).subscribe();
  }

  link(category: CategoryInfo): string[] {
    return categoryLink(category.id);
  }
}
