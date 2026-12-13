import { Component, OnInit, OnDestroy, inject, signal, computed, HostListener } from '@angular/core';

import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, Subscription } from 'rxjs';
import { debounceTime, distinctUntilChanged, switchMap, catchError } from 'rxjs/operators';
import { defer, of } from 'rxjs';
import { AuthService } from '../services/auth.service';
import { CatalogService, ProductRow, rowLink } from '../services/catalog.service';
import { StoresService } from '../services/stores.service';
import { CategoriesService } from '../services/categories.service';
import { StoreSelector } from '../shared/store-selector/store-selector';
import { CategoryFilter } from '../shared/category-filter/category-filter';
import { ProductRowCard } from '../shared/product-row-card/product-row-card';
import { TranslatePipe } from '../shared/translate.pipe';
import { StoreImage } from '../shared/store-image/store-image';

@Component({
  selector: 'app-search',
  imports: [CommonModule, FormsModule, RouterLink, StoreSelector, CategoryFilter, ProductRowCard, TranslatePipe, StoreImage],
  templateUrl: './search.html',
  styleUrl: './search.scss',
})
export class Search implements OnInit, OnDestroy {
  private catalog = inject(CatalogService);
  readonly stores = inject(StoresService);
  readonly categories = inject(CategoriesService);
  private auth = inject(AuthService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);

  query = '';
  readonly allResults   = signal<ProductRow[]>([]);
  readonly results      = computed(() => this.allResults());
  readonly totalResults = signal(0);
  readonly suggestions  = signal<ProductRow[]>([]);
  readonly loading      = signal(false);
  readonly suggesting   = signal(false);
  readonly error        = signal('');
  readonly searched     = signal(false);
  readonly showDropdown = signal(false);

  /** Recommendation state */
  readonly recommendations    = signal<ProductRow[]>([]);
  readonly recommendationType = signal<'cold_start' | 'personalized'>('cold_start');
  readonly loadingRecs        = signal(false);
  /** The category the shown recommendations were asked for ('' = every category). */
  readonly recsCategory       = signal('');
  private recsSub?: Subscription;
  private searchSub?: Subscription;
  private categorySub?: Subscription;

  ngOnDestroy(): void {
    this.recsSub?.unsubscribe();
    this.searchSub?.unsubscribe();
    this.categorySub?.unsubscribe();
  }

  /** Pagination state */
  readonly pageSize    = signal(this._calcPageSize());
  readonly currentPage = signal(0);
  // The API serves at most the first 1000 results of a query.
  readonly totalPages  = computed(() => Math.min(Math.ceil(this.totalResults() / this.pageSize()), Math.floor(1000 / this.pageSize())));
  readonly pageNumbers = computed(() => Array.from({ length: this.totalPages() }, (_, i) => i));

  private _lastQuery = '';
  /** Discard late suggestions once the search has been submitted or lost focus. */
  private _suppressSuggestions = false;

  private suggest$ = new Subject<string>();

  @HostListener('window:resize')
  onResize(): void {
    if (!this.searched()) this.pageSize.set(this._calcPageSize());
  }

  private _calcPageSize(): number {
    // Stable during pagination. A larger page on wide screens still fits the 1000-row API window.
    return window.innerWidth >= 1800 ? 100 : 64;
  }

  constructor() {
    this.suggest$
      .pipe(
        debounceTime(220),
        distinctUntilChanged(),
        switchMap((q) => {
          const term = q.trim();
          if (term.length < 2) {
            this.suggesting.set(false);
            this.suggestions.set([]);
            this.showDropdown.set(false);
            return of({ results: [], total: 0 });
          }
          this.suggesting.set(true);
          return this.catalog
            .search(this.catalogQuery(term), this.stores.storesParam(), 0, 6, 'text')
            .pipe(catchError(() => of({ results: [] as ProductRow[], total: 0 })));
        }),
        takeUntilDestroyed(),
      )
      .subscribe((res) => {
        this.suggesting.set(false);
        if (this._suppressSuggestions) return; // user already pressed Enter — discard suggestions
        const items = res?.results ?? [];
        this.suggestions.set(items.slice(0, 6));
        this.showDropdown.set(items.length > 0);
      });
  }

  ngOnInit(): void {
    const q         = this.route.snapshot.queryParamMap.get('q') ?? '';
    const pageParam = parseInt(this.route.snapshot.queryParamMap.get('page') ?? '1', 10);
    const page      = Number.isFinite(pageParam) && pageParam > 1 ? pageParam - 1 : 0;
    if (q.trim()) {
      this.query = q;
      this._lastQuery = q;
      // The remembered store selection is only known once the store list loaded.
      this.categorySub = this.stores.load().pipe(
        switchMap(() => this.categories.load(this.stores.storesParam())),
      ).subscribe(() => this._doSearch(this._lastQuery, page));
    } else {
      // Load recommendations when user hasn't searched yet
      this._loadRecommendations();
    }
  }

  private _loadRecommendations(): void {
    this.loadingRecs.set(true);
    // A category change while the previous answer is still on its way must not
    // let that older, wider answer land last and replace the category's rows.
    this.recsSub?.unsubscribe();

    // One list, the right one: decide who is asking before fetching anything, so
    // a signed-in user never sees the generic deals flash up and then get
    // replaced by their picks. The personal answer already ends with the deals,
    // so it is the whole page. The deals are fetched only for a signed-out
    // visitor, or when personalization fails, so the page is never left blank.
    // The session check is cached by AuthService, so this costs at most one
    // request on the first load. Both stay inside the chosen category.
    let category = '';
    this.recsSub = this.stores.load().pipe(
      switchMap(() => this.categories.load(this.stores.storesParam())),
      switchMap(() => {
        // Read after the category list loaded: a category the stores do not
        // offer has been cleared by then.
        category = this.categories.categoryParam();
        const stores = this.stores.storesParam();
        const deals$ = defer(() => this.catalog.recommended(stores, false, category));
        return this.auth.checkSession().pipe(
          catchError(() => of(null)),
          switchMap(() => this.auth.userId()
            ? this.catalog.recommended(stores, true, category).pipe(catchError(() => deals$))
            : deals$),
        );
      }),
    ).subscribe({
      next: (res) => {
        this.recommendations.set(res.results ?? []);
        this.recommendationType.set(res.type);
        this.recsCategory.set(category);
        this.loadingRecs.set(false);
      },
      error: () => {
        this.loadingRecs.set(false);
      },
    });
  }

  // The retailer catalogue is in Hungarian. Keep the shopper's words in the URL.
  private catalogQuery(query:string): string {
    const examples = new Map([['milk','tej'],['apple','alma'],['bread','kenyér'],['coffee','kávé']]);
    return examples.get(query.toLowerCase()) ?? query;
  }

  onInput(value: string): void {
    this.query = value;
    this._suppressSuggestions = false; // user is typing again — re-enable suggestions
    this.suggest$.next(value);
  }

  pickSuggestion(row: ProductRow): void {
    this.showDropdown.set(false);
    this.suggestions.set([]);
    this.router.navigate(rowLink(row));
  }

  /** Store chips changed: the category list depends on the stores, so reload both. */
  onStoresChanged(): void {
    this.categorySub?.unsubscribe();
    this.searchSub?.unsubscribe();
    if (!this._lastQuery) return this._loadRecommendations();
    this.categorySub = this.categories.load(this.stores.storesParam()).subscribe(() => this.onCategoryChanged());
  }

  onCategoryChanged(): void {
    if (this._lastQuery) this._doSearch(this._lastQuery, 0);
    else this._loadRecommendations();
  }

  closeDropdown(event: FocusEvent): void {
    if ((event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) return;
    this.showDropdown.set(false);
    this._suppressSuggestions = true;
  }

  submit(): void {
    this._suppressSuggestions = true;
    this.showDropdown.set(false);
    this.suggestions.set([]);
    const q = this.query.trim();
    if (!q) return;
    this.currentPage.set(0);
    // Push query into URL (no page param = page 1)
    this.router.navigate([], { queryParams: { q }, replaceUrl: false });
    this._lastQuery = q;
    this._doSearch(q);
  }

  goToPage(page: number): void {
    if (page < 0 || page >= this.totalPages()) return;
    this.currentPage.set(page);
    // Update URL: page is 1-indexed; omit the param on the first page
    this.router.navigate([], {
      queryParams: { q: this._lastQuery, ...(page > 0 ? { page: page + 1 } : {}) },
      replaceUrl: true,
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
    this._doSearch(this._lastQuery, page);
  }

  private _doSearch(q: string, page = 0): void {
    this.loading.set(true);
    this.error.set('');
    this.searched.set(true);
    const skip = page * this.pageSize();
    const limit = this.pageSize();
    this.searchSub?.unsubscribe();
    this.searchSub = this.catalog.search(this.catalogQuery(q), this.stores.storesParam(), skip, limit, 'hybrid', this.categories.categoryParam()).subscribe({
      next: (response) => {
        this.allResults.set(response?.results ?? []);
        this.totalResults.set(response?.total ?? 0);
        this.currentPage.set(page);
        this.loading.set(false);
      },
      error: (err) => {
        this.allResults.set([]);
        this.error.set(err?.error?.detail || 'Search failed.');
        this.loading.set(false);
      },
    });
  }
}
