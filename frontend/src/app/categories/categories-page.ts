import { Component, OnInit, computed, inject } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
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
  imports: [RouterLink, TranslatePipe, DecimalPipe],
  template: `
    <div class="cat-page hex-slide-in">
      <h1 class="cat-title">{{ 'categories.title' | translate }}</h1>
      <p class="cat-sub">{{ 'categories.sub' | translate }}</p>

      @if (!categories.loaded()) {
        <div class="cat-loading"><span class="loading loading-spinner loading-lg"></span></div>
      } @else if (!groups().length) {
        <p class="cat-sub">{{ 'categories.empty' | translate }}</p>
      } @else {
        <div class="cat-groups">
          @for (group of groups(); track group.name) {
            <section class="cat-group">
              <h2 class="cat-group-title">{{ group.name }}</h2>
              <ul class="cat-list">
                @for (category of group.categories; track category.id) {
                  <li>
                    <a class="cat-link" [routerLink]="link(category)">
                      <span>{{ category.name }}</span>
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
    .cat-page { padding: clamp(16px, 3vw, 36px); max-width: clamp(900px, 90vw, 1400px); position: relative; z-index: 1; }
    .cat-title { font-size: 22px; font-weight: 800; color: var(--text-primary); letter-spacing: -0.02em; }
    .cat-sub { font-size: 14px; color: var(--text-secondary); margin: 4px 0 20px; }
    .cat-loading { display: flex; justify-content: center; padding: 48px 0; }
    .cat-groups { columns: 300px; column-gap: 24px; }
    .cat-group {
      break-inside: avoid; margin-bottom: 20px; padding: 14px 16px; border-radius: 12px;
      background: var(--surface-card); border: 1px solid var(--border-color);
    }
    .cat-group-title { font-size: 15px; font-weight: 800; color: var(--text-primary); margin-bottom: 8px; }
    .cat-list { list-style: none; margin: 0; padding: 0; }
    .cat-link {
      display: flex; justify-content: space-between; gap: 12px; padding: 6px 0;
      font-size: 14px; color: var(--text-secondary); text-decoration: none;
      border-top: 1px solid var(--border-color);
    }
    li:first-child .cat-link { border-top: 0; }
    .cat-link:hover { color: var(--text-primary); text-decoration: underline; }
    .cat-count { color: var(--text-muted); font-variant-numeric: tabular-nums; }
  `],
})
export class CategoriesPage implements OnInit {
  readonly categories = inject(CategoriesService);
  private stores = inject(StoresService);

  readonly groups = computed<CategoryGroup[]>(() => {
    const groups = new Map<string, CategoryInfo[]>();
    for (const category of this.categories.categories()) {
      const name = category.names[0] ?? '';
      groups.set(name, [...(groups.get(name) ?? []), category]);
    }
    return [...groups].map(([name, categories]) => ({ name, categories }));
  });

  ngOnInit(): void {
    this.stores.load().pipe(switchMap(() => this.categories.load(this.stores.storesParam()))).subscribe();
  }

  link(category: CategoryInfo): string[] {
    return categoryLink(category.id);
  }
}
