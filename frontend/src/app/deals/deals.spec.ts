import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { Deals } from './deals';

describe('Biggest deals', () => {
  const endpoint = '/api/prices/insights/top-discounts';
  const coffee = {
    name: 'Coffee',
    ref: 'tesco:10',
    store: 'tesco',
    image_url: null,
    regular: 1000,
    promo: 500,
    promo_price: 600,
    loyalty_price: 500,
    pct_off: 50,
  };
  const tea = {
    name: 'Tea',
    ref: 'auchan:12',
    store: 'auchan',
    image_url: 'https://example.test/tea.png',
    regular: 2000,
    promo: 1200,
    promo_price: 1200,
    loyalty_price: 1200,
    pct_off: 40,
  };
  const report = { as_of: '2026-12-15', results: [coffee, tea] };
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [Deals],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    http.verify();
  });

  function setup() {
    const fixture = TestBed.createComponent(Deals);
    fixture.detectChanges();
    http.expectOne('/api/prices/stores').flush({
      stores: [
        { id: 'tesco', name: 'Tesco', order: 0 },
        { id: 'auchan', name: 'Auchan', order: 1 },
      ],
    });
    return fixture;
  }

  function deals(stores = '') {
    return http.expectOne(
      (r) =>
        r.url === endpoint &&
        r.params.get('stores') === stores &&
        r.params.get('latest') === 'true' &&
        r.params.get('limit') === '100',
    );
  }

  it('distinguishes card-only prices, links each store and sorts the same offers by savings', () => {
    const fixture = setup();
    deals().flush(report);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('time')?.dateTime).toBe(report.as_of);
    expect(el.querySelectorAll('.loyalty')).toHaveLength(1);
    expect(el.querySelector('.offer')?.getAttribute('href')).toBe('/products/10');
    el.querySelector<HTMLButtonElement>('.order button:last-child')!.click();
    fixture.detectChanges();
    expect(el.querySelector('.offer')?.getAttribute('href')).toBe('/o/auchan:12');
    expect(el.querySelector('.offer img')?.getAttribute('src')).toBe(tea.image_url);
    expect(fixture.componentInstance.report()?.results[0]).toEqual(coffee);
  });

  it('keeps stale data after a failed refresh but drops it on store change and cancels older requests', () => {
    const fixture = setup();
    const page = fixture.componentInstance;
    deals().flush(report);
    page.refresh();
    deals().flush(null, { status: 503, statusText: 'Unavailable' });
    expect(page.failed()).toBe(true);
    expect(page.rows()).toHaveLength(2);
    page.refresh();
    const outdated = deals();
    page.stores.toggle('tesco');
    page.changeStores();
    expect(outdated.cancelled).toBe(true);
    expect(page.rows()).toHaveLength(0);
    deals('auchan').flush({ results: [tea], as_of: report.as_of });
    expect(page.failed()).toBe(false);
    expect(page.rows()).toMatchObject([tea]);
  });

  it('checks every five minutes, pauses while hidden, and stops after navigation', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const fixture = setup();
    deals().flush(report);
    vi.advanceTimersByTime(300_000);
    deals().flush(report);
    hidden.mockReturnValue(true);
    vi.advanceTimersByTime(300_000);
    http.expectNone((r) => r.url === endpoint);
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event('visibilitychange'));
    deals().flush({ results: [], as_of: null });
    expect(fixture.componentInstance.rows()).toEqual([]);
    fixture.destroy();
    vi.advanceTimersByTime(300_000);
    http.expectNone((r) => r.url === endpoint);
  });
});
