import { StoreLinks } from '../shared/store-links';
import { ChartThemeService } from '../services/chart-theme.service';
import { ProductHistoryPanel, PriceDay } from '../shared/history/product-history';
import { StoreAlertForm } from '../shared/store-alert-form/store-alert-form';
import {
  OnInit,
  afterRenderEffect,
  viewChild,
  Component,
  ElementRef,
  OnDestroy,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { CommonModule, Location } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { TranslationService } from '../services/translation.service';
import { TranslatePipe } from '../shared/translate.pipe';
import { ProductImage } from '../shared/store-image/product-image';
import { HexIcon }    from '../shared/hex-icon/hex-icon';
import { HexKpi }     from '../shared/hex-kpi/hex-kpi';
import { SecLabel }   from '../shared/sec-label/sec-label';
import {
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  DoughnutController,
  Filler,
  Legend,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  TimeScale,
  Tooltip,
} from 'chart.js';
import { Subscription, of } from 'rxjs';
import { catchError, switchMap, tap } from 'rxjs/operators';
import {
  PriceEntry,
  ProductDetail as ProductDetailModel,
  ProductResponse,
  ProductsService,
} from '../services/products.service';
import { SeoService } from '../services/seo.service';
import { productStructuredData } from '../services/product-structured-data';
import { bestPriceKind, CatalogService, Offer, ProductRow } from '../services/catalog.service';
import { StoresService } from '../services/stores.service';
import { categoryLink } from '../services/categories.service';
import { storeAccent } from '../shared/store-accent';
import { RouterLink } from '@angular/router';

Chart.register(
  LineController,
  BarController,
  DoughnutController,
  LineElement,
  BarElement,
  ArcElement,
  PointElement,
  LinearScale,
  TimeScale,
  CategoryScale,
  Tooltip,
  Legend,
  Filler,
);

type Channel = 'normal' | 'discount' | 'clubcard';

const CHANNEL_COLOURS: Record<Channel, { border: string; bg: string }> = {
  normal:   { border: 'rgb(59, 130, 246)',  bg: 'rgba(59, 130, 246, 0.15)'  },
  discount: { border: 'rgb(249, 115, 22)',  bg: 'rgba(249, 115, 22, 0.15)'  },
  clubcard: { border: 'rgb(234, 179, 8)',   bg: 'rgba(234, 179, 8, 0.20)'   },
};

const MONTH_NAMES = [
  'January','February','March','April','May','June',
  'July','August','September','October','November','December',
];

interface KpiAgg {
  current?: number;
  min?: number;
  max?: number;
  avg?: number;
  clubcardMin?: number;
  savingsPct?: number;
  entryCount: number;
  promoCount: number;
  firstSeen?: Date;
  lastSeen?: Date;
  volatility?: number;
  trendPct?: number;
  bestMonth?: string;
  daysTracked?: number;
  promoFreqPct?: number;
  priceChanges?: number;
}

@Component({
  selector: 'app-product-detail',
  imports: [StoreLinks, CommonModule, StoreAlertForm, ProductHistoryPanel, RouterLink, ProductImage, HexIcon, HexKpi, SecLabel, TranslatePipe],
  templateUrl: './product-detail.html',
  styleUrl: './product-detail.scss',
})
export class ProductDetail implements OnInit, OnDestroy {
  private readonly chartTheme = inject(ChartThemeService);
  // Analytics chart canvases
  @ViewChild('promoDoughnut')   promoDoughnut?:   ElementRef<HTMLCanvasElement>;
  @ViewChild('monthlyBar')      monthlyBar?:      ElementRef<HTMLCanvasElement>;
  @ViewChild('savingsBar')      savingsBar?:      ElementRef<HTMLCanvasElement>;
  @ViewChild('distributionBar') distributionBar?: ElementRef<HTMLCanvasElement>;
  @ViewChild('yoyBar')          yoyBar?:          ElementRef<HTMLCanvasElement>;
  @ViewChild('deltaBar')        deltaBar?:        ElementRef<HTMLCanvasElement>;

  readonly tl = inject(TranslationService);

  private route = inject(ActivatedRoute);
  private location = inject(Location);
  private products = inject(ProductsService);
  private requests = new Subscription();
  readonly bestPriceKind = bestPriceKind;
  private readonly chartGrid = viewChild<ElementRef<HTMLElement>>('chartGrid');
  private seo = inject(SeoService);
  private catalog = inject(CatalogService);
  readonly stores = inject(StoresService);

  /** The same product in other stores (linked by barcode), when there is one. */
  readonly storeRow = signal<ProductRow | null>(null);

  readonly tpnc = signal<string>('');
  readonly product = signal<ProductDetailModel | null>(null);
  readonly rawProduct = signal<ProductResponse | null>(null);
  readonly loading = signal(true);
  readonly error = signal('');

  private analyticsCharts: Chart[] = [];
  readonly storeOffer = signal<Offer | null>(null);
  readonly series = computed(() => {
    const byDay = new Map<string, PriceDay>();
    const history = this.rawProduct()?.price_history;
    for (const [channel,key] of [['normal','regular'],['discount','promo'],['clubcard','loyalty']] as const) {
      for (const item of history?.[channel] ?? []) {
        const date = item.start_date?.slice(0,10);
        if (!date || !(item.price > 0)) continue;
        const row = byDay.get(date) ?? {date, regular:null, promo:null, loyalty:null};
        row[key] = item.price;
        byDay.set(date,row);
      }
    }
    return [{store:'tesco',history:[...byDay.values()].sort((a,b) => a.date.localeCompare(b.date))}];
  });

  // Analytics signals
  readonly kpi = signal<KpiAgg>({ entryCount: 0, promoCount: 0 });
  readonly insights = signal<string[]>([]);

  /** Current effective price — lowest across all available price channels. */
  get currentPrice(): number | null {
    const raw = this.rawProduct();
    if (raw) {
      const toNum = (v: unknown) => {
        const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/[^\d.+-]/g, ''));
        return Number.isFinite(n) && n > 0 ? n : undefined;
      };
      const candidates = [
        toNum(raw.last_scraped_price),
        raw.discount_price  != null ? raw.discount_price  : undefined,
        raw.clubcard_price  != null ? raw.clubcard_price  : undefined,
      ].filter((v): v is number => v !== undefined);
      return candidates.length ? Math.min(...candidates) : null;
    }
    return null;
  }

  // The detailed product already carries every price channel by date.
  private readonly dailyPrices = computed(() => this.series()[0].history.map(day =>
    Math.min(day.regular ?? Infinity, day.promo ?? Infinity, day.loyalty ?? Infinity),
  ));

  readonly trendPct = computed(() => {
    const prices = this.dailyPrices();
    if (prices.length < 2) return null;
    return Math.round((prices[prices.length - 1] - prices[0]) / prices[0] * 1000) / 10;
  });

  // Compare only prices seen on the same day. A nearby date may have a different normal price.
  readonly cardSavings = computed(() => this.series()[0].history.flatMap(({date, regular, loyalty}) =>
    regular && loyalty && loyalty < regular ? [{date, percent: (regular - loyalty) / regular * 100}] : [],
  ));
  readonly multipleMonths = computed(() => {
    const days = this.series()[0].history.filter(day => day.regular != null);
    return days.length > 1 && days[0].date.slice(0, 7) !== days[days.length - 1].date.slice(0, 7);
  });

  /** The shared category of the product, from its store-neutral offer. */
  private readonly categoryId = signal<string | null>(null);
  readonly categoryPage = computed(() => {
    const category = this.categoryId();
    return category ? categoryLink(category) : null;
  });

  /** First letter of category for the hex icon. */
  readonly categoryLetter = computed(() => {
    const p = this.product();
    const cat = p?.category || p?.name || '?';
    return cat.charAt(0).toUpperCase();
  });

  /** Navigate back to the previously visited page (browser back semantics). */
  goBack(): void {
    this.location.back();
  }

  constructor() {
    // Defer the lower analytics canvases until they approach the viewport.
    afterRenderEffect((cleanup) => {
      const grid = this.chartGrid()?.nativeElement;
      const product = this.rawProduct();
      if (!grid || !product) return;
      const observer = new IntersectionObserver(([entry]) => {
        if (!entry.isIntersecting || !grid.isConnected || this.rawProduct() !== product) return;
        observer.disconnect();
        this.renderAnalytics(product);
      }, { rootMargin: '320px' });
      observer.observe(grid);
      cleanup(() => {
        observer.disconnect();
        for (const chart of this.analyticsCharts) chart.destroy();
        this.analyticsCharts = [];
      });
    });
  }

  ngOnInit(): void {
    this.route.paramMap.subscribe((params) => {
      const tpnc = params.get('tpnc') || '';
      this.tpnc.set(tpnc);
      if (tpnc) this.load(tpnc);
    });
  }

  private load(tpnc: string): void {
    this.requests.unsubscribe();
    this.requests = new Subscription();
    this.loading.set(true);
    this.error.set('');
    this.loadStoreComparison(tpnc);
    this.requests.add(this.products.get(tpnc).subscribe({
      next: (product) => {
        this.product.set(product);
        const productName = (product.name || product.tpnc).trim();
        const priceText = product.currentPrice?.toLocaleString('hu-HU');
        const path = `/products/${encodeURIComponent(tpnc)}`;
        this.seo.update(this.seo.lang === 'hu'
          ? {
              title: `${productName} ára, akciói és ártörténete | Price Tracker`,
              description: `Kövesd a(z) ${productName} árát, és hasonlítsd össze az áruházak között ártörténettel, akciókkal és trendekkel.${priceText ? ` A legutóbb rögzített ár: ${priceText} Ft.` : ''}`,
              path,
            }
          : {
              title: `${productName} - price history and deals | Price Tracker`,
              description: `Track ${productName} and compare its price between stores, with price history, promotions and trends.${priceText ? ` The latest tracked price is ${priceText} Ft.` : ''}`,
              path,
            });
        this.seo.setStructuredData(productStructuredData({
          url: this.seo.url(path),
          name: productName,
          image: product.imageUrl,
          brand: product.brand,
          sku: product.tpnc,
          category: product.category,
          offers: [{
            store: 'Tesco',
            price: product.discountPrice ?? product.currentPrice,
            url: `https://bevasarlas.tesco.hu/shop/hu-HU/products/${encodeURIComponent(product.tpnc)}`,
          }],
        }));
        this.loading.set(false);
        const raw = product.raw;
        if (raw) {
          this.rawProduct.set(raw);
          const kpi = this.computeKpis(raw);
          this.kpi.set(kpi);
          this.insights.set(this.computeInsights(raw, kpi));
        }
      },
      error: (err) => {
        this.error.set(this.tl.t('compare.failed.title'));
        this.loading.set(false);
        // Only a 404 means the product is gone. A rate limit, a timeout or a
        // server error says nothing about the page, so it stays indexable.
        if (err?.status !== 404) return;
        this.seo.update({
          title: this.seo.lang === 'hu' ? 'A termék nem található | Price Tracker' : 'Product not found | Price Tracker',
          description: this.seo.lang === 'hu' ? 'A keresett termék nem található.' : 'The requested product could not be found.',
          path: `/products/${encodeURIComponent(tpnc)}`,
          robots: 'noindex, nofollow',
        });
        this.loading.set(false);
      },
    }));
  }

  private loadStoreComparison(tpnc: string): void {
    this.storeRow.set(null);
    this.storeOffer.set(null);
    this.rawProduct.set(null);
    this.categoryId.set(null);
    this.requests.add(this.stores.load().pipe(
      switchMap(() => this.catalog.offer(`tesco:${tpnc}`)),
      tap((offer) => {this.storeOffer.set(offer); this.categoryId.set(offer.category ?? null);}),
      switchMap((offer) => (offer.group_id ? this.catalog.group(offer.group_id, '') : of(null))),
      catchError(() => of(null)),
    ).subscribe((row) => {
      this.storeRow.set(row && row.offers.length > 1 ? row : null);
    }));
  }

  storeAccent(storeId: string): string {
    return storeAccent(storeId);
  }

  ngOnDestroy(): void {
    this.requests.unsubscribe();
  }

  // ─── Analytics helpers ──────────────────────────────────────────────

  trendLabel(pct: number | undefined): string {
    if (pct === undefined) return '—';
    if (Math.abs(pct) < 1) return '→ Stable';
    return pct > 0 ? `↑ +${pct.toFixed(1)}%` : `↓ ${pct.toFixed(1)}%`;
  }

  trendClass(pct: number | undefined): string {
    if (pct === undefined || Math.abs(pct) < 1) return 'opacity-60';
    return pct > 0 ? 'text-error' : 'text-success';
  }

  volatilityLabel(v: number | undefined): string {
    if (v === undefined) return '—';
    if (v < 3) return 'Very stable';
    if (v < 8) return 'Low';
    if (v < 15) return 'Moderate';
    return 'High';
  }

  buySignalLabel(kpi: KpiAgg): string {
    if (kpi.current === undefined || kpi.avg === undefined) return '—';
    const vsAvg = ((kpi.current - kpi.avg) / kpi.avg) * 100;
    if (kpi.current === kpi.min) return 'All-time low!';
    if (vsAvg < -8) return '✅ Below average';
    if (vsAvg > 8) return '⚠️ Above average';
    return '➡️ Near average';
  }

  private computeKpis(p: ProductResponse): KpiAgg {
    const all = this.allEntries(p);
    if (!all.length) return { entryCount: 0, promoCount: 0 };

    const prices = all.map((e) => e.price).filter((n): n is number => Number.isFinite(n));
    const clubcardPrices = (p.price_history.clubcard ?? []).map((e) => e.price).filter((n): n is number => Number.isFinite(n));
    const min = prices.length ? Math.min(...prices) : undefined;
    const max = prices.length ? Math.max(...prices) : undefined;
    const avg = prices.length ? prices.reduce((a, b) => a + b, 0) / prices.length : undefined;
    const current = this.parseNumeric(p.last_scraped_price);
    const clubcardMin = clubcardPrices.length ? Math.min(...clubcardPrices) : undefined;
    const savingsPct = max !== undefined && clubcardMin !== undefined && max > 0
      ? ((max - clubcardMin) / max) * 100 : undefined;
    const promoCount = all.filter((e) => !!e.promo_id || !!e.promo_desc).length;

    const dates = all.map((e) => new Date(e.start_date).getTime()).filter((n) => Number.isFinite(n));
    const firstSeen = dates.length ? new Date(Math.min(...dates)) : undefined;
    const lastSeen  = dates.length ? new Date(Math.max(...dates)) : undefined;

    const stdDev = avg !== undefined && prices.length >= 2
      ? Math.sqrt(prices.reduce((a, b) => a + Math.pow(b - avg, 2), 0) / prices.length) : undefined;
    const volatility = avg && stdDev !== undefined ? (stdDev / avg) * 100 : undefined;

    const normalEntries = (p.price_history.normal ?? [])
      .filter((e) => Number.isFinite(new Date(e.start_date).getTime()))
      .sort((a, b) => new Date(a.start_date).getTime() - new Date(b.start_date).getTime());
    const now = Date.now();
    const DAY = 24 * 3600 * 1000;
    const recent = normalEntries.filter((e) => now - new Date(e.start_date).getTime() < 30 * DAY);
    const prior  = normalEntries.filter((e) => { const age = now - new Date(e.start_date).getTime(); return age >= 30 * DAY && age < 60 * DAY; });
    const recentAvg = recent.length ? recent.reduce((a, b) => a + b.price, 0) / recent.length : undefined;
    const priorAvg  = prior.length  ? prior.reduce((a, b) => a + b.price, 0) / prior.length   : undefined;
    const trendPct = recentAvg !== undefined && priorAvg !== undefined && priorAvg > 0
      ? ((recentAvg - priorAvg) / priorAvg) * 100 : undefined;

    const byCalMonth = new Map<number, number[]>();
    for (const e of all) {
      const d = new Date(e.start_date);
      if (!Number.isFinite(d.getTime())) continue;
      const arr = byCalMonth.get(d.getMonth()) ?? [];
      arr.push(e.price);
      byCalMonth.set(d.getMonth(), arr);
    }
    let bestMonth: string | undefined;
    let bestMonthAvg = Infinity;
    for (const [m, arr] of byCalMonth) {
      const mAvg = arr.reduce((a, b) => a + b, 0) / arr.length;
      if (mAvg < bestMonthAvg) { bestMonthAvg = mAvg; bestMonth = MONTH_NAMES[m]; }
    }

    const daysTracked = firstSeen ? Math.round((Date.now() - firstSeen.getTime()) / DAY) : undefined;
    const promoFreqPct = all.length > 0 ? (promoCount / all.length) * 100 : undefined;

    let priceChanges = 0;
    for (let i = 1; i < normalEntries.length; i++) {
      if (normalEntries[i].price !== normalEntries[i - 1].price) priceChanges++;
    }

    return {
      current, min, max, avg, clubcardMin, savingsPct,
      entryCount: all.length, promoCount,
      firstSeen, lastSeen,
      volatility, trendPct, bestMonth, daysTracked,
      promoFreqPct, priceChanges,
    };
  }

  private computeInsights(p: ProductResponse, kpi: KpiAgg): string[] {
    const out: string[] = [];
    if (kpi.current !== undefined && kpi.min !== undefined && kpi.current === kpi.min) {
      out.push('This is the all-time lowest recorded price — a great time to buy.');
    } else if (kpi.current !== undefined && kpi.avg !== undefined && kpi.avg > 0) {
      const vsAvg = ((kpi.current - kpi.avg) / kpi.avg) * 100;
      if (vsAvg < -8) out.push(`Current price is ${Math.abs(vsAvg).toFixed(1)}% below the historical average — currently a great deal.`);
      else if (vsAvg > 8) out.push(`Current price is ${vsAvg.toFixed(1)}% above the historical average — consider waiting for a discount.`);
    }
    if (kpi.trendPct !== undefined) {
      if (kpi.trendPct > 5) out.push(`Price is up ${kpi.trendPct.toFixed(1)}% over the last 30 days vs the prior period.`);
      else if (kpi.trendPct < -5) out.push(`Price has fallen ${Math.abs(kpi.trendPct).toFixed(1)}% over the last 30 days — downward momentum.`);
      else out.push(`Price has been stable over the last 30 days (${kpi.trendPct >= 0 ? '+' : ''}${kpi.trendPct.toFixed(1)}%).`);
    }
    if (kpi.bestMonth) out.push(`Historically, ${kpi.bestMonth} has the lowest average prices.`);
    if (kpi.savingsPct !== undefined && kpi.savingsPct > 0)
      out.push(`Clubcard delivers up to ${kpi.savingsPct.toFixed(1)}% off vs. the highest normal price on record.`);
    if (kpi.promoFreqPct !== undefined && kpi.promoFreqPct > 25)
      out.push(`Promotions occur in ${kpi.promoFreqPct.toFixed(0)}% of price records — worth keeping an alert active.`);
    if (kpi.volatility !== undefined && kpi.volatility > 15)
      out.push(`Price is highly volatile (${kpi.volatility.toFixed(1)}% CV) — set an alert to catch the next dip.`);
    return out;
  }

  private allEntries(p: ProductResponse): PriceEntry[] {
    const { normal = [], discount = [], clubcard = [] } = p.price_history ?? {};
    return [...normal, ...discount, ...clubcard];
  }

  private parseNumeric(raw: unknown): number | undefined {
    if (raw === undefined || raw === null) return undefined;
    const n = typeof raw === 'number' ? raw : Number(String(raw).replace(/[^\d.+-]/g, ''));
    return Number.isFinite(n) ? n : undefined;
  }

  /**
   * KPI values based on effective (lowest per day, all channels) prices.
   * - current   = lowest price available right now
   * - discountCurrent = lowest promo/clubcard price right now (null if none)
   * - min       = lowest effective price ever recorded
   * - max       = highest effective price ever recorded (best deal vs worst day)
   * - avg       = mean effective price across all tracked days
   * - pointCount = number of distinct tracked days
   */
  readonly effectiveKpi = computed(() => {
    const raw = this.rawProduct();
    if (!raw) return null;
    const prices = this.dailyPrices();
    const min = prices.length ? Math.min(...prices) : undefined;
    const max = prices.length ? Math.max(...prices) : undefined;
    const avg = prices.length
      ? Math.round((prices.reduce((a, b) => a + b, 0) / prices.length) * 100) / 100
      : undefined;
    const current = this.currentPrice;
    const discCandidates = [
      raw.discount_price  != null ? raw.discount_price  : undefined,
      raw.clubcard_price  != null ? raw.clubcard_price  : undefined,
    ].filter((v): v is number => v !== undefined);
    const discountCurrent = discCandidates.length ? Math.min(...discCandidates) : null;
    return { current, discountCurrent, min, max, avg, pointCount: prices.length };
  });

  private renderAnalytics(p: ProductResponse): void {
    const safe = (fn: () => void) => { try { fn(); } catch (e) { console.warn('chart render failed', e); } };
    safe(() => this.renderPromoDoughnut(p));
    safe(() => this.renderMonthlyBar(p));
    safe(() => this.renderSavingsBar());
    safe(() => this.renderDistribution(p));
    safe(() => this.renderYoyBar(p));
    safe(() => this.renderDeltaBar(p));
  }

  private renderPromoDoughnut(p: ProductResponse): void {
    const canvas = this.promoDoughnut?.nativeElement;
    if (!canvas) return;
    const all = this.allEntries(p);
    const promo = all.filter((e) => !!e.promo_id || !!e.promo_desc).length;
    if (!all.length) return;
    this.analyticsCharts.push(new Chart(canvas, {
      type: 'doughnut',
      data: { labels: [this.tl.t('price.promo'), this.tl.t('price.regular')], datasets: [{ data: [promo, all.length - promo], backgroundColor: ['rgb(220, 38, 38)', 'rgb(148, 163, 184)'], borderWidth: 0 }] },
      options: { responsive: true, animation: false, maintainAspectRatio: false, cutout: '65%', plugins: { legend: { position: 'bottom' } } },
    }));
  }

  private renderMonthlyBar(p: ProductResponse): void {
    const canvas = this.monthlyBar?.nativeElement;
    if (!canvas) return;
    const byMonth = new Map<string, number[]>();
    for (const e of this.allEntries(p)) {
      const d = new Date(e.start_date);
      if (!Number.isFinite(d.getTime())) continue;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const arr = byMonth.get(key) ?? []; arr.push(e.price); byMonth.set(key, arr);
    }
    if (!byMonth.size) return;
    const labels = Array.from(byMonth.keys()).sort();
    const avgs = labels.map((k) => { const a = byMonth.get(k)!; return a.reduce((x, y) => x + y, 0) / a.length; });
    this.analyticsCharts.push(new Chart(canvas, {
      type: 'bar',
      data: { labels, datasets: [{ label: this.tl.t('analysis.avg'), data: avgs, backgroundColor: CHANNEL_COLOURS.normal.bg, borderColor: CHANNEL_COLOURS.normal.border, borderWidth: 1, borderRadius: 4 }] },
      options: { responsive: true, animation: false, maintainAspectRatio: false, scales: { x: { grid: { display: false } }, y: { beginAtZero: false, ticks: { callback: (v) => `${v} Ft` } } }, plugins: { legend: { display: false } } },
    }));
  }

  private renderSavingsBar(): void {
    const canvas = this.savingsBar?.nativeElement;
    if (!canvas) return;
    const savings = this.cardSavings();
    const labels = savings.map(item => item.date);
    const values = savings.map(item => item.percent);
    this.analyticsCharts.push(new Chart(canvas, {
      type: 'bar',
      data: { labels, datasets: [{ label: this.tl.t('analysis.savings'), data: values, backgroundColor: CHANNEL_COLOURS.clubcard.bg, borderColor: CHANNEL_COLOURS.clubcard.border, borderWidth: 1, borderRadius: 4 }] },
      options: { responsive: true, animation: false, maintainAspectRatio: false, scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 8 } }, y: { beginAtZero: true, ticks: { callback: (v) => `${v}%` } } }, plugins: { legend: { display: false } } },
    }));
  }

  private renderDistribution(p: ProductResponse): void {
    const canvas = this.distributionBar?.nativeElement;
    if (!canvas) return;
    const prices = this.allEntries(p).map((e) => e.price).filter((n) => Number.isFinite(n));
    if (prices.length < 2) return;
    const min = Math.min(...prices); const max = Math.max(...prices);
    if (max === min) return;
    const N = 8; const step = (max - min) / N;
    const buckets = new Array<number>(N).fill(0);
    for (const v of prices) { const idx = Math.min(N - 1, Math.floor((v - min) / step)); buckets[idx]++; }
    const labels = buckets.map((_, i) => { const lo = min + i * step; return `${lo.toFixed(2)}–${(lo + step).toFixed(2)}`; });
    this.analyticsCharts.push(new Chart(canvas, {
      type: 'bar',
      data: { labels, datasets: [{ label: this.tl.t('analysis.records'), data: buckets, backgroundColor: 'rgba(16, 185, 129, 0.25)', borderColor: 'rgb(16, 185, 129)', borderWidth: 1, borderRadius: 4 }] },
      options: { responsive: true, animation: false, maintainAspectRatio: false, scales: { x: { grid: { display: false }, ticks: { autoSkip: false, maxRotation: 45, minRotation: 30 } }, y: { beginAtZero: true, ticks: { precision: 0 } } }, plugins: { legend: { display: false } } },
    }));
  }

  private renderYoyBar(p: ProductResponse): void {
    const canvas = this.yoyBar?.nativeElement;
    if (!canvas) return;
    const byYear = new Map<string, { minVal: number; sum: number; maxVal: number; count: number }>();
    for (const e of this.allEntries(p)) {
      const d = new Date(e.start_date);
      if (!Number.isFinite(d.getTime()) || !Number.isFinite(e.price)) continue;
      const yr = String(d.getFullYear());
      const cur = byYear.get(yr) ?? { minVal: Infinity, sum: 0, maxVal: -Infinity, count: 0 };
      byYear.set(yr, { minVal: Math.min(cur.minVal, e.price), sum: cur.sum + e.price, maxVal: Math.max(cur.maxVal, e.price), count: cur.count + 1 });
    }
    if (byYear.size < 1) return;
    const labels = Array.from(byYear.keys()).sort();
    this.analyticsCharts.push(new Chart(canvas, {
      type: 'bar',
      data: { labels, datasets: [
        { label: this.tl.t('history.low'), data: labels.map((yr) => +byYear.get(yr)!.minVal.toFixed(2)), backgroundColor: 'rgba(16, 185, 129, 0.6)', borderColor: 'rgb(16, 185, 129)', borderWidth: 1, borderRadius: 4 },
        { label: this.tl.t('history.avg'), data: labels.map((yr) => { const v = byYear.get(yr)!; return +(v.sum / v.count).toFixed(2); }), backgroundColor: 'rgba(59, 130, 246, 0.6)', borderColor: 'rgb(59, 130, 246)', borderWidth: 1, borderRadius: 4 },
        { label: this.tl.t('history.high'), data: labels.map((yr) => +byYear.get(yr)!.maxVal.toFixed(2)), backgroundColor: 'rgba(239, 68, 68, 0.6)', borderColor: 'rgb(239, 68, 68)', borderWidth: 1, borderRadius: 4 },
      ] },
      options: { responsive: true, animation: false, maintainAspectRatio: false, scales: { x: { grid: { display: false } }, y: { beginAtZero: false, ticks: { callback: (v) => `${v} Ft` } } }, plugins: { legend: { position: 'bottom' } } },
    }));
  }

  private renderDeltaBar(p: ProductResponse): void {
    const canvas = this.deltaBar?.nativeElement;
    if (!canvas) return;
    const byMonth = new Map<string, number[]>();
    for (const e of p.price_history.normal ?? []) {
      const d = new Date(e.start_date);
      if (!Number.isFinite(d.getTime()) || !Number.isFinite(e.price)) continue;
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const arr = byMonth.get(key) ?? []; arr.push(e.price); byMonth.set(key, arr);
    }
    if (byMonth.size < 2) return;
    const months = Array.from(byMonth.keys()).sort();
    const avgs = months.map((m) => { const a = byMonth.get(m)!; return a.reduce((x, y) => x + y, 0) / a.length; });
    const labels: string[] = []; const deltas: number[] = []; const colors: string[] = [];
    for (let i = 1; i < months.length; i++) {
      const delta = avgs[i] - avgs[i - 1];
      labels.push(months[i]); deltas.push(+delta.toFixed(4));
      colors.push(delta >= 0 ? 'rgba(239, 68, 68, 0.7)' : 'rgba(16, 185, 129, 0.7)');
    }
    if (!deltas.length) return;
    this.analyticsCharts.push(new Chart(canvas, {
      type: 'bar',
      data: { labels, datasets: [{ label: this.tl.t('analysis.change'), data: deltas, backgroundColor: colors, borderColor: colors.map((c) => c.replace('0.7', '1')), borderWidth: 1, borderRadius: 4 }] },
      options: { responsive: true, animation: false, maintainAspectRatio: false,
        scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 12, autoSkip: true } }, y: { ticks: { callback: (v) => `${Number(v).toFixed(2)} Ft` } } },
        plugins: { legend: { display: false }, tooltip: { callbacks: { label: (ctx) => { const v = Number(ctx.parsed.y); return v >= 0 ? `+${v.toFixed(2)} Ft` : `-${Math.abs(v).toFixed(2)} Ft`; } } } } },
    }));
  }

  formatArrayOrString(value: any): string {
    if (!value) return '';
    if (Array.isArray(value)) return value.join(', ');
    return String(value);
  }
}
