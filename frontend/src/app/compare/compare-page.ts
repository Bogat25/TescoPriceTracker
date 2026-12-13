import { Component, ElementRef, OnDestroy, OnInit, afterRenderEffect, viewChild, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { SeoService } from '../services/seo.service';
import { productStructuredData } from '../services/product-structured-data';
import {
  CategoryScale, Chart, Legend, LineController, LineElement, LinearScale, PointElement, Tooltip,
} from 'chart.js';
import { Observable, Subscription, forkJoin, map, of, switchMap } from 'rxjs';
import { catchError } from 'rxjs/operators';
import {
  CatalogService, GroupHistory, HistoryRow, Offer, ProductRow, bestPriceKind,
} from '../services/catalog.service';
import { StoresService } from '../services/stores.service';
import { categoryLink } from '../services/categories.service';
import { StoreSelector } from '../shared/store-selector/store-selector';
import { StoreAlertForm } from '../shared/store-alert-form/store-alert-form';
import { ProductRowCard } from '../shared/product-row-card/product-row-card';
import { TranslatePipe } from '../shared/translate.pipe';
import { storeAccent } from '../shared/store-accent';
import { ProductImage } from '../shared/store-image/product-image';

Chart.register(LineController, LineElement, PointElement, LinearScale, CategoryScale, Legend, Tooltip);

type OfferWithText = Offer & { description?: string | null; ingredients?: string | null };
type Range = 30 | 90 | 0;

/** Lowest price of a history day: regular, promo or card. */
export function bestOfDay(row: HistoryRow): number | null {
  const values = [row.regular, row.promo, row.loyalty].filter((v): v is number => v !== null && v !== undefined);
  return values.length ? Math.min(...values) : null;
}

/** Chart labels (every date of any series) and one aligned value list per series. */
export function alignSeries(
  series: GroupHistory['series'],
  range: Range,
  today = new Date(),
): { labels: string[]; values: Record<string, (number | null)[]> } {
  const cutoff = range ? new Date(today.getTime() - range * 864e5).toISOString().slice(0, 10) : '';
  const labels = [...new Set(series.flatMap((s) => s.history.map((h) => h.date)))]
    .filter((date) => date >= cutoff)
    .sort();
  const values: Record<string, (number | null)[]> = {};
  for (const s of series) {
    const byDate = new Map(s.history.map((h) => [h.date, bestOfDay(h)]));
    values[s.ref] = labels.map((date) => byDate.get(date) ?? null);
  }
  return { labels, values };
}

/** Product page for a barcode group (/p/:groupId) or a single store offer (/o/:ref). */
@Component({
  selector: 'app-compare-page',
  imports: [DecimalPipe, RouterLink, StoreSelector, StoreAlertForm, ProductRowCard, TranslatePipe, ProductImage],
  templateUrl: './compare-page.html',
  styleUrl: './compare-page.scss',
})
export class ComparePage implements OnInit, OnDestroy {
  private readonly historyChart = viewChild<ElementRef<HTMLCanvasElement>>('historyChart');
  private requests = new Subscription();
  private related?: Subscription;

  private route = inject(ActivatedRoute);
  private catalog = inject(CatalogService);
  private seo = inject(SeoService);
  readonly stores = inject(StoresService);

  // A store without this product can legitimately return 404 on a filtered group
  // request. Fetch the product once, then apply store changes to its offers locally.
  private readonly product = signal<ProductRow | null>(null);
  readonly row = computed(() => {
    const product = this.product();
    if (!product || !this.stores.storesParam()) return product;
    const offers = product.offers.filter(o => this.stores.isSelected(o.store));
    const best = offers.find(o => o.effective_price != null)?.effective_price ?? null;
    const cheapest = offers.filter(o => best != null && o.effective_price === best);
    return {
      ...product, offers, best_price: best,
      store_count: new Set(offers.map(o => o.store)).size,
      cheapest_stores: [...new Set(cheapest.map(o => o.store))],
    };
  });
  readonly texts = signal<OfferWithText[]>([]);
  readonly similar = signal<ProductRow[]>([]);
  readonly loading = signal(true);
  readonly notFound = signal(false);
  /** The product could not be loaded (not a 404): offer to try again. */
  readonly loadFailed = signal(false);
  readonly range = signal<Range>(90);
  private readonly history = signal<GroupHistory | null>(null);
  readonly timeline = computed(() => {
    const visible = new Set(this.row()?.offers.map(o => o.ref));
    const series = this.history()?.series.filter(s => visible.has(s.ref)) ?? [];
    const {labels, values} = alignSeries(series, this.range());
    const priced = series.filter(s => values[s.ref].some(price => price != null));
    return {labels, values, series: priced};
  });
  private chart?: Chart;
  private groupId: string | null = null;
  private ref: string | null = null;
  readonly alertTarget = signal('');

  constructor() {
    afterRenderEffect(() => this.renderChart());
  }
  readonly description = computed(() => this.texts().find((o) => o.description)?.description ?? null);
  readonly ingredients = computed(() => this.texts().find((o) => o.ingredients)?.ingredients ?? null);
  readonly categoryPath = computed(() => this.row()?.offers.find((o) => o.category_path.length)?.category_path ?? []);
  /** The page of the product's shared category, when an offer has one. */
  readonly categoryPage = computed(() => {
    const category = this.row()?.offers.find((offer) => offer.category)?.category;
    return category ? categoryLink(category) : null;
  });

  ngOnInit(): void {
    this.route.paramMap.subscribe((params) => {
      this.groupId = params.get('groupId');
      this.ref = params.get('ref');
      this.alertTarget.set(this.groupId ?? this.ref ?? '');
      this.load();
    });
  }

  ngOnDestroy(): void {
    this.chart?.destroy();
    this.requests.unsubscribe();
    this.related?.unsubscribe();
  }

  load(): void {
    this.requests.unsubscribe();
    this.requests = new Subscription();
    this.related?.unsubscribe();
    this.texts.set([]);
    this.product.set(null);
    this.history.set(null);
    this.loading.set(true);
    this.notFound.set(false);
    this.loadFailed.set(false);
    this.requests.add(this.stores
      .load()
      .pipe(switchMap(() => this.fetch()))
      .subscribe((result) => {
        this.loading.set(false);
        if (result === 'failed') {
          // Not a missing product: the page stays indexable (see fetch()).
          this.loadFailed.set(true);
          return;
        }
        if (!result) {
          this.notFound.set(true);
          this.seo.update({
            title: this.seo.lang === 'hu' ? 'A termék nem található | Price Tracker' : 'Product not found | Price Tracker',
            description: this.seo.lang === 'hu' ? 'A keresett termék nem található.' : 'The requested product could not be found.',
            robots: 'noindex, nofollow',
          });
          return;
        }
        this.product.set(result.row);
        this.history.set(result.history);
        this.describe(result.row);
        this.loadTexts(result.row);
        this.loadSimilar();
      }));
  }

  /** Title, description and product data for search engines and link previews. */
  private describe(row: ProductRow): void {
    const storeName = (id: string) => this.stores.stores().find((store) => store.id === id)?.name ?? id;
    const hu = this.seo.lang === 'hu';
    const storeNames = [...new Set(row.offers.map((offer) => storeName(offer.store)))].join(hu ? ' és ' : ' and ');
    const name = (row.name ?? (hu ? 'Termék' : 'Product')).trim();
    const best = row.best_price?.toLocaleString('hu-HU');
    this.seo.update(hu
      ? {
          title: `${name} ára: ${storeNames} | Price Tracker`,
          description: `Hasonlítsd össze a(z) ${name} árát (${storeNames}) akciókkal, hűségkártyás árakkal és ártörténettel.${best ? ` Már ${best} Ft-tól.` : ''}`,
        }
      : {
          title: `${name} - price at ${storeNames} | Price Tracker`,
          description: `Compare the price of ${name} at ${storeNames}, with promotions, card prices and price history.${best ? ` From ${best} Ft.` : ''}`,
        });
    const path = this.groupId ? `/p/${this.groupId}` : `/o/${this.ref}`;
    this.seo.setStructuredData(productStructuredData({
      url: this.seo.url(path),
      name,
      image: row.image_url,
      brand: row.brand,
      gtin: row.gtin,
      offers: row.offers.map((offer) => ({
        store: storeName(offer.store),
        price: offer.effective_price,
        url: offer.url,
      })),
    }));
  }

  /**
   * The product, null when the API says it does not exist (404), or 'failed'
   * for any other error. Only a missing product makes the page noindex.
   */
  private fetch(): Observable<{ row: ProductRow; history: GroupHistory } | null | 'failed'> {
    if (this.groupId) {
      const id = this.groupId;
      return forkJoin({
        row: this.catalog.group(id, ''),
        history: this.catalog.groupHistory(id, '').pipe(catchError(() => of({ group_id:id, series:[] }))),
      }).pipe(catchError((err) => of(notFoundOrFailed(err))));
    }
    if (this.ref) {
      const ref = this.ref;
      return forkJoin({ offer: this.catalog.offer(ref), history: this.catalog.offerHistory(ref).pipe(catchError(() => of({ref,history:[]}))) }).pipe(
        map(({ offer, history }) => ({
          row: {
            group_id: offer.group_id, gtin: offer.gtin, name: offer.name, brand: offer.brand,
            image_url: offer.image_url, best_price: offer.effective_price,
            cheapest_stores: [offer.store], store_count: 1, offers: [offer],
          },
          history: { group_id: offer.group_id ?? ref, series: [{ store: offer.store, ref, history: history.history }] },
        })),
        catchError((err) => of(notFoundOrFailed(err))),
      );
    }
    return of(null);
  }

  private loadTexts(row: ProductRow): void {
    this.requests.add(forkJoin(row.offers.map((o) => this.catalog.offer(o.ref).pipe(catchError(() => of(null))))).subscribe(
      (offers) => this.texts.set(offers.filter((o): o is OfferWithText => o !== null)),
    ));
  }

  showAll(): void {
    this.stores.selectAll();
    this.loadSimilar();
  }

  loadSimilar(): void {
    this.related?.unsubscribe();
    this.similar.set([]);
    const target = this.alertTarget();
    if (!target || !this.product()) return;
    this.related = this.catalog
      .similar(target, this.stores.storesParam(), 8)
      .pipe(catchError(() => of({ results: [] as ProductRow[] })))
      .subscribe((res) => this.similar.set(res.results ?? []));
  }

  setRange(range: Range): void {
    this.range.set(range);
  }

  cheapestNames(row: ProductRow): string {
    return row.cheapest_stores.map((id) => this.stores.name(id)).join(', ');
  }

  kind(offer: Offer): string {
    return bestPriceKind(offer.prices) ?? 'regular';
  }

  accent(storeId: string): string {
    return storeAccent(storeId);
  }

  isCheapest(offer: Offer): boolean {
    const r = this.row();
    return !!r && r.offers.length > 1 && offer.effective_price !== null && offer.effective_price === r.best_price;
  }

  private renderChart(): void {
    const canvas = this.historyChart()?.nativeElement;
    this.chart?.destroy();
    this.chart = undefined;
    if (!canvas) return;
    const { labels, values, series } = this.timeline();
    const datasets = series.map((s) => ({
      label: this.stores.name(s.store),
      data: values[s.ref],
      borderColor: storeAccent(s.store),
      backgroundColor: storeAccent(s.store),
      tension: 0,
      pointRadius: labels.length > 60 ? 0 : 2,
      borderWidth: 2,
      spanGaps: true,
    }));
    this.chart = new Chart(canvas, {
      type: 'line',
      data: { labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        scales: {
          x: { grid: { display: false }, ticks: { maxTicksLimit: 10, autoSkip: true } },
          y: { beginAtZero: false, ticks: { callback: (v) => `${v} Ft` } },
        },
        plugins: {
          legend: { position: 'bottom' },
          tooltip: {
            callbacks: {
              label: (ctx) => ctx.parsed.y === null ? `${ctx.dataset.label}: —` : `${ctx.dataset.label}: ${Math.round(ctx.parsed.y)} Ft`,
            },
          },
        },
      },
    });
  }
}

/** null for a 404 (the product does not exist), 'failed' for any other error. */
function notFoundOrFailed(err: unknown): null | 'failed' {
  return (err as { status?: number } | null)?.status === 404 ? null : 'failed';
}
