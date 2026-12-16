import { ChartThemeService } from '../services/chart-theme.service';
import {
  OnInit,
  ChangeDetectionStrategy,
  DestroyRef,
  afterRenderEffect,
  Component,
  ElementRef,
  ViewChild,
  inject,
  signal,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Subscription, forkJoin, of } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslationService } from '../services/translation.service';
import { catchError } from 'rxjs/operators';
import { HexKpi }    from '../shared/hex-kpi/hex-kpi';
import { SecLabel }  from '../shared/sec-label/sec-label';
import { StoresService } from '../services/stores.service';
import { TranslatePipe } from '../shared/translate.pipe';
import { storeAccent } from '../shared/store-accent';
import {
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  Filler,
  Legend,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
} from 'chart.js';
import {
  BestShoppingDay,
  CategoryDiff,
  DiscountByWeekday,
  GlobalAvg,
  Inflation30d,
  PlatformStatsService,
  PriceDrop,
  PriceIndexPoint,
  PriceTier,
  ProductVolume,
  TopDiscountGroup,
  VolatilityTier,
  StoreComparison,
  offerLink,
} from '../services/platform-stats.service';

Chart.register(
  LineController,
  BarController,
  LineElement,
  BarElement,
  PointElement,
  LinearScale,
  CategoryScale,
  Tooltip,
  Legend,
  Filler,
);

@Component({
  selector: 'app-statistics',
  imports: [CommonModule, RouterLink, HexKpi, SecLabel, TranslatePipe],
  templateUrl: './statistics.html',
  styleUrl: './statistics.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Statistics implements OnInit {
  private readonly chartTheme = inject(ChartThemeService);
  // ─── Platform overview chart canvases ───────────────────────────────
  @ViewChild('platformIndexChart') platformIndexChart?: ElementRef<HTMLCanvasElement>;
  @ViewChild('platformTiersChart') platformTiersChart?: ElementRef<HTMLCanvasElement>;
  @ViewChild('platformWeekdayChart') platformWeekdayChart?: ElementRef<HTMLCanvasElement>;
  @ViewChild('platformVolatilityChart') platformVolatilityChart?: ElementRef<HTMLCanvasElement>;
  @ViewChild('platformTopDiscountsChart') platformTopDiscountsChart?: ElementRef<HTMLCanvasElement>;

  private platformStats = inject(PlatformStatsService);
  private readonly tl = inject(TranslationService);
  private readonly destroyRef = inject(DestroyRef);
  private overviewRequest?: Subscription;

  // ─── Tab state ──────────────────────────────────────────────────────
  readonly activeTab = signal<'overview' | 'compare'>('overview');
  readonly stores = inject(StoresService);
  /** Store whose statistics the overview shows. */
  readonly statsStore = signal<string>('');
  readonly comparison = signal<StoreComparison | null>(null);
  readonly comparisonLoading = signal(false);
  readonly comparisonError = signal('');
  readonly offerLink = offerLink;

  // ─── Platform overview signals ──────────────────────────────────────
  readonly platformLoading = signal(true);
  readonly platformError = signal('');
  readonly priceIndex = signal<PriceIndexPoint[]>([]);
  readonly productVolume = signal<ProductVolume | null>(null);
  readonly priceTiers = signal<PriceTier[]>([]);
  readonly categoryDiff = signal<CategoryDiff | null>(null);
  readonly topDiscounts = signal<TopDiscountGroup[]>([]);
  readonly bestShoppingDay = signal<BestShoppingDay | null>(null);
  readonly discountByWeekday = signal<DiscountByWeekday[]>([]);
  readonly volatilityTiers = signal<VolatilityTier[]>([]);
  readonly globalAvg = signal<GlobalAvg | null>(null);
  readonly inflation30d = signal<Inflation30d | null>(null);
  readonly priceDropsToday = signal<PriceDrop[]>([]);

  constructor() {
    // Render only once Angular has inserted the canvases for the active store.
    afterRenderEffect((cleanup) => {
      if (this.activeTab() !== 'overview' || this.platformLoading() || this.platformError()) return;
      this.renderPlatformCharts();
      cleanup(() => {
        for (const chart of this.platformCharts) chart.destroy();
        this.platformCharts = [];
      });
    });
  }

  ngOnInit(): void {
    this.stores.load().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => {
      this.statsStore.set(this.stores.selected()[0] ?? 'tesco');
      this.loadPlatformStats();
    });
  }

  selectStatsStore(storeId: string): void {
    if (storeId === this.statsStore() && this.activeTab() === 'overview') return;
    this.statsStore.set(storeId);
    this.activeTab.set('overview');
    this.loadPlatformStats();
  }

  showComparison(): void {
    this.overviewRequest?.unsubscribe();
    this.activeTab.set('compare');
    if (this.comparison() || this.comparisonLoading()) return;
    this.comparisonLoading.set(true);
    this.comparisonError.set('');
    this.platformStats.comparison('').pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (data) => {
        this.comparison.set(data);
        this.comparisonLoading.set(false);
      },
      error: () => {
        this.comparisonError.set(this.tl.t('stats.unavailable'));
        this.comparisonLoading.set(false);
      },
    });
  }

  storeAccent(storeId: string): string {
    return storeAccent(storeId);
  }

  basketTotal(storeId: string): number | null {
    const basket = this.comparison()?.basket ?? [];
    return basket.length ? basket[basket.length - 1].totals[storeId] ?? null : null;
  }

  // ─── Platform overview loading ──────────────────────────────────────

  private loadPlatformStats(): void {
    const store = this.statsStore() || undefined;
    this.platformLoading.set(true);
    this.platformError.set('');

    this.overviewRequest?.unsubscribe();
    this.overviewRequest = forkJoin({
      priceIndex: this.platformStats.priceIndex(store).pipe(catchError(() => of([]))),
      productVolume: this.platformStats.productVolume(store),
      priceTiers: this.platformStats.priceTiers(store).pipe(catchError(() => of([]))),
      categoryDiff: this.platformStats.categoryDiff(store).pipe(catchError(() => of(null))),
      topDiscounts: this.platformStats.topDiscounts(store).pipe(catchError(() => of([]))),
      bestShoppingDay: this.platformStats.bestShoppingDay(store).pipe(catchError(() => of(null))),
      discountByWeekday: this.platformStats.discountByWeekday(store).pipe(catchError(() => of([]))),
      volatilityTiers: this.platformStats.volatility(store).pipe(catchError(() => of([]))),
      globalAvg: this.platformStats.globalAvg(store).pipe(catchError(() => of(null))),
      inflation30d: this.platformStats.inflation30d(store).pipe(catchError(() => of(null))),
      priceDropsToday: this.platformStats.priceDropsToday(store, 20).pipe(catchError(() => of([]))),
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (data) => {
        this.priceIndex.set(data.priceIndex as PriceIndexPoint[]);
        this.productVolume.set(data.productVolume as ProductVolume | null);
        this.priceTiers.set(data.priceTiers as PriceTier[]);
        this.categoryDiff.set(data.categoryDiff as CategoryDiff | null);
        this.topDiscounts.set(data.topDiscounts as TopDiscountGroup[]);
        this.bestShoppingDay.set(data.bestShoppingDay as BestShoppingDay | null);
        this.discountByWeekday.set(data.discountByWeekday as DiscountByWeekday[]);
        this.volatilityTiers.set(data.volatilityTiers as VolatilityTier[]);
        this.globalAvg.set(data.globalAvg as GlobalAvg | null);
        this.inflation30d.set(data.inflation30d as Inflation30d | null);
        this.priceDropsToday.set(data.priceDropsToday as PriceDrop[]);
        this.platformLoading.set(false);
      },
      error: () => {
        this.platformError.set(this.tl.t('stats.unavailable'));
        this.platformLoading.set(false);
      },
    });
  }

  private platformCharts: Chart[] = [];

  private renderPlatformCharts(): void {
    this.renderPriceIndexChart();
    this.renderPriceTiersChart();
    this.renderWeekdayChart();
    this.renderVolatilityChart();
    this.renderTopDiscountsChart();
  }

  private renderPriceIndexChart(): void {
    const canvas = this.platformIndexChart?.nativeElement;
    const data = this.priceIndex();
    if (!canvas || !data.length) return;

    const labels = data.map((d) => d.date);
    const values = data.map((d) => d.index);

    this.platformCharts.push(
      new Chart(canvas, {
        type: 'line',
        data: {
          labels,
          datasets: [{
            label: this.tl.t('analysis.index'),
            data: values,
            borderColor: 'rgb(59, 130, 246)',
            backgroundColor: 'rgba(59, 130, 246, 0.1)',
            fill: true,
            tension: 0,
            pointRadius: values.length > 100 ? 1 : 2,
            pointHoverRadius: 4,
            borderWidth: 2,
          }],
        },
        options: {
          responsive: true,
          animation: false,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          scales: {
            x: { grid: { display: false }, ticks: { maxTicksLimit: 12, maxRotation: 0, autoSkip: true } },
            y: {
              ticks: { callback: (v) => `${v}` },
            },
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: (ctx) => this.tl.t('analysis.index') + ' ' + Number(ctx.parsed.y).toFixed(1),
              },
            },
          },
        },
      }),
    );
  }

  private renderPriceTiersChart(): void {
    const canvas = this.platformTiersChart?.nativeElement;
    const data = this.priceTiers();
    if (!canvas || !data.length) return;

    this.platformCharts.push(
      new Chart(canvas, {
        type: 'bar',
        data: {
          labels: data.map((t) => t.tier),
          datasets: [{
            label: this.tl.t('stats.compare.products'),
            data: data.map((t) => t.count),
            backgroundColor: 'rgba(59, 130, 246, 0.6)',
            borderColor: 'rgb(59, 130, 246)',
            borderWidth: 1,
            borderRadius: 4,
          }],
        },
        options: {
          responsive: true,
          animation: false,
          maintainAspectRatio: false,
          scales: {
            x: { grid: { display: false } },
            y: { beginAtZero: true },
          },
          plugins: { legend: { display: false } },
        },
      }),
    );
  }

  private renderWeekdayChart(): void {
    const canvas = this.platformWeekdayChart?.nativeElement;
    const data = this.discountByWeekday();
    if (!canvas || !data.length) return;

    this.platformCharts.push(
      new Chart(canvas, {
        type: 'bar',
        data: {
          labels: data.map((d) => this.tl.t('day.' + d.weekday).substring(0, 3)),
          datasets: [{
            label: this.tl.t('catalogue.col.discount') + ' (%)',
            data: data.map((d) => d.avg_pct_off),
            backgroundColor: 'rgba(16, 185, 129, 0.6)',
            borderColor: 'rgb(16, 185, 129)',
            borderWidth: 1,
            borderRadius: 4,
          }],
        },
        options: {
          responsive: true,
          animation: false,
          maintainAspectRatio: false,
          scales: {
            x: { grid: { display: false } },
            y: { beginAtZero: true, ticks: { callback: (v) => `${v}%` } },
          },
          plugins: { legend: { display: false } },
        },
      }),
    );
  }

  private renderVolatilityChart(): void {
    const canvas = this.platformVolatilityChart?.nativeElement;
    const data = this.volatilityTiers();
    if (!canvas || !data.length) return;

    this.platformCharts.push(
      new Chart(canvas, {
        type: 'bar',
        data: {
          labels: data.map((d) => d.tier),
          datasets: [{
            label: this.tl.t('analysis.volatility') + ' (Ft)',
            data: data.map((d) => d.avg_volatility),
            backgroundColor: 'rgba(239, 68, 68, 0.5)',
            borderColor: 'rgb(239, 68, 68)',
            borderWidth: 1,
            borderRadius: 4,
          }],
        },
        options: {
          responsive: true,
          animation: false,
          maintainAspectRatio: false,
          scales: {
            x: { grid: { display: false } },
            y: { beginAtZero: true, ticks: { callback: (v) => `${v} Ft` } },
          },
          plugins: { legend: { display: false } },
        },
      }),
    );
  }

  private renderTopDiscountsChart(): void {
    const canvas = this.platformTopDiscountsChart?.nativeElement;
    const data = this.topDiscounts();
    if (!canvas || !data.length) return;

    // Show top 15 discount tiers
    const top = data.slice(0, 15);
    this.platformCharts.push(
      new Chart(canvas, {
        type: 'bar',
        data: {
          labels: top.map((d) => `${d.pct_off}%`),
          datasets: [{
            label: this.tl.t('stats.compare.products'),
            data: top.map((d) => d.products.length),
            backgroundColor: 'rgba(168, 85, 247, 0.5)',
            borderColor: 'rgb(168, 85, 247)',
            borderWidth: 1,
            borderRadius: 4,
          }],
        },
        options: {
          responsive: true,
          animation: false,
          maintainAspectRatio: false,
          indexAxis: 'y',
          scales: {
            x: { beginAtZero: true },
            y: { grid: { display: false } },
          },
          plugins: { legend: { display: false } },
        },
      }),
    );
  }

}
