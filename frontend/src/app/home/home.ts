import { TranslationService } from '../services/translation.service';
import { TrendChart, TrendData } from '../shared/history/trend-chart';
import { StoreImage } from '../shared/store-image/store-image';
import { Component, computed, inject, signal } from '@angular/core';
import { pageAtLeast } from '../shared/page-width';
import { AsyncPipe, DecimalPipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { catchError, forkJoin, map, Observable, of, shareReplay, switchMap } from 'rxjs';
import { AlertsService } from '../services/alerts.service';
import { AlertProductsService, alertLink, alertTarget } from '../services/alert-products.service';
import { AuthService } from '../services/auth.service';
import { CatalogService, HistoryRow } from '../services/catalog.service';
import { CategoriesService, categoryLink } from '../services/categories.service';
import { PlatformStatsService, offerLink } from '../services/platform-stats.service';
import { StoresService } from '../services/stores.service';
import { TranslatePipe } from '../shared/translate.pipe';
import { StoreAlertForm } from '../shared/store-alert-form/store-alert-form';
import { Sparkline } from '../shared/sparkline/sparkline';
import { browsers } from '../extension/extension';
import { Icon } from '../shared/icon';
import { storeAccent } from '../shared/store-accent';

/** Page width, in CSS pixels, from which the home page uses its wide layout. */
export const WIDE_PAGE = 1900;

/** Regular prices only, matching the daily drops feed. Anchor on the last report. */
export function priceWindow(rows: HistoryRow[], days: number) {
  const valid = rows
    .filter((r) => r.regular != null && Number.isFinite(Date.parse(r.date)))
    .sort((a, b) => a.date.localeCompare(b.date));
  const end = valid.at(-1)?.date;
  if (!end) return null;
  const cutoff = Date.parse(end) - (days - 1) * 86400000;
  const sample = valid.filter((r) => Date.parse(r.date) >= cutoff);
  const prices = sample.map((r) => r.regular!);
  return {
    prices,
    first: sample[0].date,
    last: end,
    low: Math.min(...prices),
    high: Math.max(...prices),
  };
}

@Component({
  selector: 'app-home',
  imports: [
    TrendChart,
    StoreImage,
    AsyncPipe,
    DecimalPipe,
    RouterLink,
    TranslatePipe,
    Icon,
    Sparkline,
    StoreAlertForm,
  ],
  templateUrl: './home.html',
  styleUrl: './home.scss',
})
export class Home {
  readonly browsers = browsers;
  readonly auth = inject(AuthService);
  readonly stores = inject(StoresService);
  private readonly categories = inject(CategoriesService);
  private readonly catalog = inject(CatalogService);
  private readonly stats = inject(PlatformStatsService);
  private readonly router = inject(Router);
  private readonly alerts = inject(AlertsService);
  private readonly products = inject(AlertProductsService);
  readonly offerLink = offerLink;
  readonly categoryLink = categoryLink;
  readonly accent = storeAccent;
  readonly tl = inject(TranslationService);
  readonly suggestions =
    this.tl.lang() === 'en'
      ? ['milk', 'apple', 'bread', 'coffee']
      : ['tej', 'alma', 'kenyér', 'kávé'];
  readonly periods = [7, 30, 90] as const;
  readonly period = signal<(typeof this.periods)[number]>(30);
  readonly store = signal('');
  readonly expanded = signal(false);
  /**
   * True when the page is wide enough (WIDE_PAGE, the same width as the
   * `@container page (min-width: 1900px)` rules in home.scss) to set the
   * price table beside the categories. Both then show eight rows, so the two
   * columns end at about the same height.
   */
  readonly wide = pageAtLeast(WIDE_PAGE);
  readonly alertRef = signal('');
  readonly alertOffer = computed(() =>
    this.catalog.offer(this.alertRef()).pipe(
      map((offer) => ({ offer })),
      catchError(() => of({ offer: null })),
    ),
  );

  readonly productCount = toSignal(
    this.catalog.browse('', 0, 1).pipe(
      map((page) => page.total),
      catchError(() => of(null)),
    ),
  );
  readonly popular = toSignal(
    this.stores.load().pipe(
      switchMap(() => this.categories.load(this.stores.storesParam())),
      map((categories) => [...categories].sort((a, b) => b.products - a.products).slice(0, 8)),
    ),
  );

  readonly recentAlerts = toSignal(
    this.auth.checkSession().pipe(
      switchMap((user) => (user ? this.alerts.overview : of({ alerts: [] }))),
      switchMap((result) => {
        if (!result) return of(null);
        const recent = result.alerts
          .filter((a) => a.enabled)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
          .slice(0, 4);
        if (!recent.length) return of([]);
        return this.products.resolve(recent).pipe(
          map((products) =>
            recent.map((alert) => ({
              name: products.get(alertTarget(alert))?.name ?? alert.productId,
              link: alertLink(alert),
              price: alert.targetPrice,
              pct: alert.dropPercentage,
            })),
          ),
        );
      }),
      catchError(() => of(null)),
    ),
  );

  private perStore<T>(request: (id: string) => Observable<T>) {
    return toSignal(
      this.stores
        .load()
        .pipe(
          switchMap((stores) =>
            stores.length ? forkJoin(stores.map(({ id }) => request(id))) : of([]),
          ),
        ),
    );
  }

  // Both measurements use the same cached insights response for this store.
  readonly summaries = this.perStore((id) =>
    forkJoin({
      id: of(id),
      index: this.stats.priceIndex(id).pipe(catchError(() => of([]))),
      trend: this.stats.inflation30d(id).pipe(
        map((d) => d.pct_change),
        catchError(() => of(null)),
      ),
      weekday: this.stats.discountByWeekday(id).pipe(
        map(
          (days) =>
            days.filter((d) => d.total_events > 0).sort((a, b) => b.avg_pct_off - a.avg_pct_off)[0]
              ?.weekday,
        ),
        catchError(() => of(undefined)),
      ),
    }),
  );

  readonly summary = computed(() => {
    const summaries = this.summaries() ?? [];
    const selected = summaries.find(
      (item) => item.id === (this.store() || this.stores.selected()[0]),
    );
    if (this.store() || selected?.trend != null || selected?.weekday) return selected;
    return summaries.find((item) => item.trend != null || item.weekday) ?? selected;
  });

  readonly reports = this.perStore((id) =>
    this.stats.priceDropsToday(id, 8, true).pipe(
      map((rows) => ({ id, rows, failed: false })),
      catchError(() => of({ id, rows: [], failed: true })),
    ),
  );
  readonly selectedReports = computed(() =>
    this.reports()?.filter((r) => !this.store() || r.id === this.store()),
  );
  readonly incomplete = computed(() => this.selectedReports()?.some((r) => r.failed));
  readonly drops = computed(() => {
    const rows = (this.selectedReports() ?? []).flatMap((report) => report.rows);
    const cuts = rows.filter((row) => !row.promotion);
    return (cuts.length ? cuts : rows).sort((a, b) => b.drop_pct - a.drop_pct).slice(0, 8);
  });
  readonly promotions = computed(() => !!this.drops()[0]?.promotion);
  readonly visible = computed(() => this.drops().slice(0, this.expanded() || this.wide() ? 8 : 4));
  readonly shownCategories = computed(() => this.popular()?.slice(0, this.wide() ? 8 : 4));

  // Rebase each aggregate index within the chosen period so the stores share a scale.
  readonly trends = computed<TrendData>(() => {
    const reports = (this.summaries() ?? []).filter((r) => !this.store() || this.store() === r.id);
    const all = [...new Set(reports.flatMap((r) => (r.index ?? []).map((p) => p.date)))].sort();
    const cutoff = Date.parse(all.at(-1) ?? '') - (this.period() - 1) * 86400000;
    const dates = all.filter((d) => Date.parse(d) >= cutoff);
    const lines = reports.flatMap((report) => {
      const index = new Map((report.index ?? []).map((p) => [p.date, p.index]));
      const base = dates.map((d) => index.get(d)).find((v) => v != null && v > 0);
      if (!base) return [];
      return [
        {
          label: this.stores.name(report.id),
          color: report.id === 'auchan' ? 3 : 0,
          values: dates.map((d) =>
            index.has(d) ? Math.round((index.get(d)! / base) * 10000) / 100 : null,
          ),
        },
      ];
    });
    return { dates, lines };
  });

  private history(ref: string) {
    return this.catalog.offerHistory(ref).pipe(
      map((res) => ({
        7: priceWindow(res.history, 7),
        30: priceWindow(res.history, 30),
        90: priceWindow(res.history, 90),
      })),
      catchError(() => of({ 7: null, 30: null, 90: null })),
      shareReplay({ bufferSize: 1, refCount: true }),
    );
  }
  readonly histories = computed(
    () =>
      new Map(
        this.reports()?.flatMap((report) =>
          report.rows.map((d) => [d.tpnc, this.history(d.tpnc)] as const),
        ),
      ),
  );

  search(q: string) {
    if (!q.trim()) return;
    this.categories.clear();
    this.router.navigate(['/search'], { queryParams: { q: q.trim() } });
  }
}
