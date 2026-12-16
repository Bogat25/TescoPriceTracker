import { vi } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { PlatformStatsService } from './platform-stats.service';

const INSIGHTS = {
  price_index: [], product_counts: { total: 3, active_today: 2, historical_only: 1 }, price_tiers: [],
  price_channels: {
    avg_regular: 1000, avg_promo: 800, avg_loyalty: 900, promo_vs_regular_pct: -20, loyalty_vs_regular_pct: -10,
    products_with_promo: 4, products_with_loyalty: 5,
  },
  best_shopping_day: { date: null, total_savings: null }, discount_by_weekday: [], volatility: [],
  global_avg: { avg_price: 1000, product_count: 3 },
  inflation_30d: { pct_change: 0, paired_products: 2, avg_today: 1, avg_30d_ago: 1, date_today: 'x', date_30d_ago: 'y' },
};

describe('PlatformStatsService', () => {
  let service: PlatformStatsService;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(PlatformStatsService);
    http = TestBed.inject(HttpTestingController);
  });

  function flushStores() {
    http.expectOne('/api/prices/stores').flush({
      stores: [
        { id: 'tesco', name: 'Tesco', order: 10, website: '' },
        { id: 'auchan', name: 'Auchan', order: 20, website: '' },
      ],
    });
  }

  it('maps store channels to the statistics page fields and caches per store', () => {
    let diff: unknown;
    service.categoryDiff('auchan').subscribe((d) => (diff = d));
    flushStores();
    http.expectOne((req) => req.url === '/api/prices/insights' && req.params.get('stores') === 'auchan')
      .flush({ by_store: { auchan: INSIGHTS } });
    expect(diff).toEqual({
      avg_normal: 1000, avg_discount: 800, avg_clubcard: 900,
      discount_vs_normal_pct: -20, clubcard_vs_normal_pct: -10,
      products_with_discount: 4, products_with_clubcard: 5,
    });

    let volume: unknown;
    service.productVolume('auchan').subscribe((v) => (volume = v));
    http.expectNone('/api/prices/insights');
    expect(volume).toEqual({ total: 3, active_today: 2, historical_only: 1 });
  });

  it('refreshes cached reports after five minutes', () => {
    const clock = vi.spyOn(Date, 'now').mockReturnValue(0);
    try {
      service.productVolume('tesco').subscribe();
      flushStores();
      http.expectOne('/api/prices/insights?stores=tesco').flush({ by_store: { tesco: INSIGHTS } });
      clock.mockReturnValue(300_000);
      service.productVolume('tesco').subscribe();
      http.expectOne('/api/prices/insights?stores=tesco').flush({ by_store: { tesco: INSIGHTS } });
    } finally {
      clock.mockRestore();
    }
  });

  it('uses the full store report for discount bands without requesting the top 500 deals', () => {
    const bands = [{ min_pct: 70, count: 14 }, { min_pct: 20, count: 1725 }];
    let result: unknown;
    service.productVolume('tesco').subscribe();
    flushStores();
    service.discountBands().subscribe((data) => (result = data));
    http.expectOne('/api/prices/insights?stores=tesco')
      .flush({ by_store: { tesco: { ...INSIGHTS, discount_bands: bands } } });
    expect(result).toEqual(bands);
    http.verify();
  });
});
