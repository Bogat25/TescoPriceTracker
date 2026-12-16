import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { AuthService } from '../services/auth.service';
import { HistoryRow } from '../services/catalog.service';
import { CategoriesService } from '../services/categories.service';
import { StoresService } from '../services/stores.service';
import { Home, priceWindow } from './home';

describe('Homepage', () => {
  let http: HttpTestingController;
  const base = '/api/prices';

  beforeEach(async () => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [Home],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: AuthService,
          useValue: { checkSession: () => of(null), authenticated: signal(false) },
        },
      ],
    });
    await TestBed.compileComponents();
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function setup(inline = false) {
    const fixture = TestBed.createComponent(Home);
    fixture.detectChanges();
    http.expectOne(base + '/stores').flush({
      stores: [
        { id: 'tesco', name: 'Tesco', order: 0 },
        { id: 'auchan', name: 'Auchan', order: 1 },
      ],
    });
    http.expectOne(base + '/categories').flush({ categories: [] });
    for (const id of ['tesco', 'auchan']) {
      http.expectOne(base + '/insights?stores=' + id + '&home=true').flush({
        by_store: {
          [id]: {
            product_counts: { total: 34 },
            highlights: inline
              ? {
                  results: [
                    {
                      ref: id + ':1',
                      name: 'Tea',
                      yesterday: 100,
                      today: 70,
                      drop_pct: 30,
                      drop_amount: 30,
                    },
                  ],
                  trends: { [id + ':1']: [100, 100, 70] },
                }
              : undefined,
            inflation_30d: { pct_change: id === 'tesco' ? -1 : 2 },
            discount_by_weekday: [
              { weekday: 'Tuesday', total_events: 0, avg_pct_off: 90 },
              { weekday: 'Friday', total_events: 5, avg_pct_off: 10 },
            ],
          },
        },
      });
    }
    return fixture;
  }

  it('renders the product count and sparklines without browse or per-product requests', () => {
    const fixture = setup(true);
    fixture.detectChanges();
    expect(fixture.componentInstance.productCount()).toBe(68);
    expect(fixture.nativeElement.querySelectorAll('app-sparkline polyline')).toHaveLength(2);
    expect(fixture.nativeElement.querySelectorAll('app-sparkline circle')).toHaveLength(0);
    expect(fixture.nativeElement.querySelector('a[href="/deals"]')).toBeTruthy();
    http.expectNone(() => true);
  });

  it('shows card offers as discounts on a day without regular price cuts', () => {
    const fixture = setup();
    const page = fixture.componentInstance;
    http
      .expectOne((r) => r.url.endsWith('/price-drops') && r.params.get('stores') === 'tesco')
      .flush({
        results: [],
        offers: [
          { ref: 'tesco:1', name: 'Tea', regular: 500, promo: 400, promo_price: null, pct_off: 20 },
        ],
      });
    report('auchan', [5]);
    expect(page.promotions()).toBe(false);
    page.store.set('tesco');
    expect(page.promotions()).toBe(true);
    expect(page.visible()[0]).toMatchObject({
      cardOnly: true,
      today_price: 400,
      yesterday_price: 500,
      drop_pct: 20,
    });
  });

  function report(id: string, percentages: number[]) {
    http
      .expectOne(base + '/insights/price-drops?stores=' + id + '&limit=8&with_offers=true')
      .flush({
        results: percentages.map((drop_pct, i) => ({
          ref: id + ':' + i,
          name: id + i,
          drop_pct,
          yesterday: 100,
          today: 100 - drop_pct,
          drop_amount: drop_pct,
        })),
      });
  }

  it('ranks both stores, shares the chart request and fetches extra history only after expanding', () => {
    const fixture = setup();
    const page = fixture.componentInstance;
    report('tesco', [21, 17, 5]);
    report('auchan', [25, 16, 11]);
    fixture.detectChanges();
    expect(page.visible().map((d) => d.drop_pct)).toEqual([25, 21, 17, 16]);
    const history = http.match((r) => r.url.endsWith('/history'));
    expect(history).toHaveLength(4);
    for (const req of history) req.flush({ history: [] });
    fixture.nativeElement.querySelector('.more').click();
    fixture.detectChanges();
    const more = http.match((r) => r.url.endsWith('/history'));
    expect(more).toHaveLength(2);
    for (const req of more) req.flush({ history: [] });
    page.store.set('auchan');
    fixture.detectChanges();
    expect(page.visible().map((d) => d.drop_pct)).toEqual([25, 16, 11]);
    expect(page.summary()).toMatchObject({ id: 'auchan', trend: 2, weekday: 'Friday' });
    expect(TestBed.inject(StoresService).storesParam()).toBe('');
  });

  it('keeps working results when one store fails and isolates missing history', () => {
    const fixture = setup();
    const page = fixture.componentInstance;
    http
      .expectOne((r) => r.url.endsWith('/price-drops') && r.params.get('stores') === 'tesco')
      .flush({}, { status: 503, statusText: 'Unavailable' });
    report('auchan', [5]);
    fixture.detectChanges();
    http
      .expectOne((r) => r.url.endsWith('/history'))
      .flush({}, { status: 404, statusText: 'Missing' });
    fixture.detectChanges();
    expect(page.incomplete()).toBe(true);
    expect(fixture.nativeElement.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(fixture.nativeElement.querySelector('.history')).toBeNull();
    page.store.set('auchan');
    expect(page.incomplete()).toBe(false);
  });

  it('keeps search and catalogue navigation available on a day without drops', () => {
    const fixture = setup();
    report('tesco', []);
    report('auchan', []);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.message a').getAttribute('href')).toBe(
      '/products',
    );
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const categories = TestBed.inject(CategoriesService);
    categories.selectUnconfirmed('food/dairy');
    fixture.componentInstance.search('  ');
    expect(navigate).not.toHaveBeenCalled();
    fixture.componentInstance.search('  tej  ');
    expect(categories.categoryParam()).toBe('');
    expect(navigate).toHaveBeenCalledWith(['/search'], { queryParams: { q: 'tej' } });
  });

  it('windows regular prices by calendar day and leaves the input in its original order', () => {
    const point = (date: string, regular: number | null): HistoryRow => ({
      date,
      regular,
      promo: 100,
      loyalty: null,
      unit_price: null,
      unit: null,
      availability: null,
    });
    const data = [
      point('2026-03-08', 490),
      point('2026-03-01', 600),
      point('2026-03-02', 550),
      point('2026-03-10', null),
      point('invalid', 700),
    ];
    expect(priceWindow(data, 7)).toEqual({
      prices: [550, 490],
      first: '2026-03-02',
      last: '2026-03-08',
      low: 490,
      high: 550,
    });
    expect(data[0].date).toBe('2026-03-08');
    expect(priceWindow([], 30)).toBeNull();
  });
});
