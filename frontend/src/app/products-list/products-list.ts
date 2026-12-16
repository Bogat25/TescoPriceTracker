import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, NavigationEnd, ParamMap, Router, RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { EMPTY, Subject, Subscription, of, startWith, switchMap } from 'rxjs';
import { debounceTime, distinctUntilChanged, catchError, filter } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  CatalogService, Offer, ProductRow, RowPage, SortBy, SortDir, bestPriceKind, rowLink,
} from '../services/catalog.service';
import { StoresService } from '../services/stores.service';
import { CategoriesService, categoryLink } from '../services/categories.service';
import { SeoService } from '../services/seo.service';
import { TranslationService } from '../services/translation.service';
import { TranslatePipe } from '../shared/translate.pipe';
import { SecLabel } from '../shared/sec-label/sec-label';
import { StoreSelector } from '../shared/store-selector/store-selector';
import { CategoryFilter } from '../shared/category-filter/category-filter';
import { storeAccent } from '../shared/store-accent';
import { StoreImage } from '../shared/store-image/store-image';
import { ProductRowCard } from '../shared/product-row-card/product-row-card';
import { pageAtLeast } from '../shared/page-width';

const PAGE_SIZE = 50;
const MAX_WINDOW = 1000; // the API serves at most the first 1000 results

@Component({
  selector: 'app-products-list',
  imports: [CommonModule, RouterLink, FormsModule, SecLabel, StoreSelector, CategoryFilter, TranslatePipe, StoreImage, ProductRowCard],
  templateUrl: './products-list.html',
  styleUrl: './products-list.scss',
})
export class ProductsList implements OnInit {
  readonly columns = [
    { field: 'name', label: 'catalogue.col.product' },
    { field: 'price', label: 'catalogue.col.price' },
    { field: 'discount', label: 'catalogue.col.discount' },
  ] as const;
  private readonly storeChange = new Subject<void>();
  private catalog = inject(CatalogService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  readonly stores = inject(StoresService);
  readonly categories = inject(CategoriesService);
  readonly tl = inject(TranslationService);
  private seo = inject(SeoService);
  private destroyRef = inject(DestroyRef);

  /** The category of a /categories/<group>/<department> page, '' on /products. */
  readonly pageCategory = signal('');
  readonly category = computed(() => this.categories.find(this.pageCategory()) ?? null);

  readonly rows = signal<ProductRow[]>([]);
  /** From 1600px the catalogue shows product cards, like search, instead of the table. */
  readonly cards = pageAtLeast(1600);
  readonly loading = signal(true);
  readonly loadingMore = signal(false);
  readonly error = signal('');
  readonly query = signal('');
  readonly sortField = signal<SortBy>('name');
  readonly sortDir = signal<SortDir>('asc');
  readonly total = signal(0);
  private skip = 0;
  private lastPageSize = 0;
  private currentPage?: Subscription;
  private query$ = new Subject<string>();

  readonly searching = computed(() => this.query().trim().length > 0);
  readonly hasMore = computed(() =>
    this.lastPageSize === PAGE_SIZE && this.skip < Math.min(this.total(), MAX_WINDOW) && this.rows().length > 0,
  );

  constructor() {
    this.query$
      .pipe(debounceTime(300), distinctUntilChanged(), takeUntilDestroyed())
      .subscribe(() => {
        this.pushUrlParams();
        this.reload();
      });
    // Moving between two category pages keeps this component, and SeoService
    // writes the route's generic title when the navigation ends. The
    // category's own title goes back on top of it.
    this.router.events
      .pipe(filter((event) => event instanceof NavigationEnd), takeUntilDestroyed())
      .subscribe(() => {
        if (this.pageCategory() && this.categories.loaded()) this.describeCategory();
      });
  }

  ngOnInit(): void {
    const params = this.route.snapshot.queryParamMap;
    const sort = params.get('sort');
    const dir = params.get('dir');
    if (sort === 'name' || sort === 'price' || sort === 'discount') this.sortField.set(sort);
    if (dir === 'asc' || dir === 'desc') this.sortDir.set(dir);
    this.query.set(params.get('q') ?? '');
    this.stores.load().pipe(
      switchMap(() => this.storeChange.pipe(startWith(undefined))),
      // A slow response for an earlier store selection must never replace
      // the current categories, even when changing stores during initial load.
      switchMap((_, index) => this.categories.load(this.stores.storesParam()).pipe(
        switchMap(() => {
          if (index && this.pageCategory() && !this.categories.selected()) {
            this.goTo('');
            return EMPTY;
          }
          return this.route.paramMap;
        }),
      )),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(params => this.open(params));
  }

  private open(params: ParamMap): void {
    const group = params.get('group');
    const department = params.get('department');
    const id = group && department ? `${group}/${department}` : '';
    this.pageCategory.set(id);
    if (!id) {
      // Old links filtered /products with ?category=<id>. Each category has
      // its own page now, which search engines can index.
      const legacy = this.route.snapshot.queryParamMap.get('category') ?? '';
      if (legacy && this.categories.find(legacy)) {
        this.goTo(legacy, true);
        return;
      }
      this.categories.clear();
      this.reload();
      return;
    }
    this.categories.select(id);
    if (!this.category() && this.categories.failed()) {
      // The category list did not load. Not knowing the category is not the
      // same as it not existing: show its products, and leave the head alone
      // rather than tell search engines that the page is gone.
      this.categories.selectUnconfirmed(id);
      this.reload();
      return;
    }
    this.describeCategory();
    if (!this.category()) {
      this.loading.set(false);
      this.rows.set([]);
      this.error.set(this.tl.t('categories.notFound'));
      return;
    }
    this.reload();
  }

  /** Title and description of a category page, which the server writes the same way (stores/page_meta.py). */
  private describeCategory(): void {
    const category = this.category();
    const hu = this.seo.lang === 'hu';
    if (!category) {
      if (this.categories.failed()) return; // unknown, not missing (see open())
      this.seo.update({
        title: hu ? 'A kategória nem található | Price Tracker' : 'Category not found | Price Tracker',
        description: hu ? 'A keresett kategória nem található.' : 'The requested category could not be found.',
        robots: 'noindex, nofollow',
      });
      return;
    }
    const { name, products } = category;
    const group = category.names[0];
    this.seo.update(hu
      ? {
          title: `${name}: árak, akciók és ártörténet | Price Tracker`,
          description: `${products} termék a(z) ${name} kategóriában (${group}): hasonlítsd össze az áruházak árait, akcióit és ártörténetét.`,
        }
      : {
          title: `${name}: prices, deals and price history | Price Tracker`,
          description: `Compare the prices, promotions and price history of ${products} products in ${name} (${group}) across Hungarian stores.`,
        });
  }

  /** The store selection changed: the category list depends on it. */
  storesChanged(): void {
    this.pushUrlParams();
    this.storeChange.next();
  }

  categoryChanged(): void {
    this.goTo(this.categories.selected());
  }

  /** Open a category's page, or /products for every category, keeping the search and sort. */
  private goTo(id: string, replaceUrl = false): void {
    this.router.navigate(id ? categoryLink(id) : ['/products'], { queryParams: this.urlParams(), replaceUrl });
  }

  reload(): void {
    this.loadingMore.set(false);
    this.skip = 0;
    this.rows.set([]);
    this.loading.set(true);
    this.fetchPage();
  }

  loadMore(): void {
    if (this.loadingMore() || !this.hasMore()) return;
    this.loadingMore.set(true);
    this.fetchPage();
  }

  private fetchPage(): void {
    this.currentPage?.unsubscribe();
    const q = this.query().trim();
    const stores = this.stores.storesParam();
    const category = this.categories.categoryParam();
    const page$ = q
      ? this.catalog.search(q, stores, this.skip, PAGE_SIZE, 'hybrid', category)
      : this.catalog.browse(stores, this.skip, PAGE_SIZE, this.sortField(), this.sortDir(), category);
    this.currentPage = page$.pipe(
      catchError(() => of(null as RowPage | null)),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe((page) => {
      this.loading.set(false);
      this.loadingMore.set(false);
      if (!page) {
        this.error.set(this.tl.t('catalogue.error'));
        return;
      }
      this.error.set('');
      this.rows.update((prev) => [...prev, ...page.results]);
      this.total.set(page.total);
      this.skip += PAGE_SIZE;
      this.lastPageSize = page.results.length;
    });
  }

  setSort(field: SortBy): void {
    if (this.sortField() === field) {
      this.sortDir.update((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      this.sortField.set(field);
      this.sortDir.set(field === 'discount' ? 'desc' : 'asc');
    }
    this.pushUrlParams();
    if (!this.searching()) this.reload();
  }

  onQueryChange(value: string): void {
    this.query.set(value);
    this.query$.next(value);
  }

  sortIcon(field: SortBy): string {
    if (this.sortField() !== field) return '⇅';
    return this.sortDir() === 'asc' ? '↑' : '↓';
  }

  link(row: ProductRow): string[] {
    return rowLink(row);
  }

  kind(offer: Offer): string {
    return bestPriceKind(offer.prices) ?? 'regular';
  }

  accent(storeId: string): string {
    return storeAccent(storeId);
  }

  /** Largest saving of any offer in the row, as a whole percentage. */
  bestDiscount(row: ProductRow): number | null {
    const ratio = Math.max(0, ...row.offers.map((o) => o.discount_ratio || 0));
    return ratio > 0 ? Math.round(ratio * 100) : null;
  }

  isCheapest(row: ProductRow, offer: Offer): boolean {
    return row.offers.length > 1 && offer.effective_price !== null && offer.effective_price === row.best_price;
  }

  private urlParams(): Record<string, string> {
    const queryParams: Record<string, string> = {};
    if (this.query().trim()) queryParams['q'] = this.query().trim();
    if (this.sortField() !== 'name') queryParams['sort'] = this.sortField();
    if (this.sortDir() !== 'asc') queryParams['dir'] = this.sortDir();
    return queryParams;
  }

  private pushUrlParams(): void {
    this.router.navigate([], { queryParams: this.urlParams(), replaceUrl: true });
  }
}
