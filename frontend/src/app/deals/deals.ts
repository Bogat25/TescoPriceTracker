import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { EMPTY, Subject, catchError, filter, fromEvent, interval, merge, switchMap } from 'rxjs';
import { AppConfigService } from '../services/app-config.service';
import { offerLink } from '../services/platform-stats.service';
import { StoresService } from '../services/stores.service';
import { Icon } from '../shared/icon';
import { storeAccent } from '../shared/store-accent';
import { StoreImage } from '../shared/store-image/store-image';
import { StoreSelector } from '../shared/store-selector/store-selector';
import { TranslatePipe } from '../shared/translate.pipe';

interface Deal {
  ref: string;
  store: string;
  name: string;
  regular: number;
  promo: number;
  promo_price: number | null;
  loyalty_price: number | null;
  pct_off: number;
  image_url: string | null;
}

interface DealsReport {
  as_of: string | null;
  results: Deal[];
}

const REFRESH_MS = 5 * 60_000;

@Component({
  selector: 'app-deals',
  imports: [DatePipe, DecimalPipe, Icon, RouterLink, StoreImage, StoreSelector, TranslatePipe],
  templateUrl: './deals.html',
  styleUrl: './deals.scss',
})
export class Deals {
  private readonly http = inject(HttpClient);
  private readonly endpoint = inject(AppConfigService).apiBaseUrl + '/insights/top-discounts';
  private readonly requested = new Subject<void>();
  readonly stores = inject(StoresService);
  readonly accent = storeAccent;
  readonly report = signal<DealsReport | null>(null);
  readonly checked = signal<number | null>(null);
  readonly loading = signal(true);
  readonly failed = signal(false);
  readonly sort = signal<'percent' | 'amount'>('percent');
  private readonly offers = computed(() =>
    (this.report()?.results ?? []).map((deal) => ({
      ...deal,
      link: offerLink(deal.ref),
      saved: deal.regular - deal.promo,
    })),
  );
  readonly rows = computed(() =>
    this.sort() === 'percent'
      ? this.offers()
      : [...this.offers()].sort((a, b) => b.saved - a.saved),
  );

  constructor() {
    // Background tabs wait until visible again. Going back online retries a failed request.
    const resume = merge(fromEvent(document, 'visibilitychange'), fromEvent(window, 'online')).pipe(
      filter(() => this.failed() || Date.now() - (this.checked() ?? 0) >= REFRESH_MS),
    );
    const automatic = merge(interval(REFRESH_MS), resume).pipe(
      filter(() => !document.hidden && !this.loading()),
    );

    merge(this.stores.load(), automatic, this.requested)
      .pipe(
        switchMap(() => {
          this.loading.set(true);
          this.failed.set(false);
          return this.http
            .get<DealsReport>(this.endpoint, {
              params: { stores: this.stores.storesParam(), limit: 100, latest: true },
              timeout: 15_000,
            })
            .pipe(
              catchError(() => {
                this.failed.set(true);
                this.loading.set(false);
                return EMPTY;
              }),
            );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((report) => {
        this.report.set(report);
        this.checked.set(Date.now());
        this.loading.set(false);
      });
  }

  refresh() {
    this.requested.next();
  }

  changeStores() {
    // Never present a stale offer from a store the visitor has switched off.
    this.report.set(null);
    this.checked.set(null);
    this.refresh();
  }
}
