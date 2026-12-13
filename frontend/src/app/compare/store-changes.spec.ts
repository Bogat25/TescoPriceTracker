import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { of, throwError } from 'rxjs';
import { ComparePage } from './compare-page';
import { CatalogService } from '../services/catalog.service';
import { SeoService } from '../services/seo.service';
import { StoresService } from '../services/stores.service';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';

function setup(missingHistory = false) {
  const offers = [
    { ref: 'tesco:1', store: 'tesco', effective_price: 400, category_path: [] },
    { ref: 'auchan:2', store: 'auchan', effective_price: null, category_path: [] },
  ];
  const group = vi.fn(() =>
    of({ name: 'Tea', best_price: 400, offers, cheapest_stores: ['tesco'] }),
  );
  const groupHistory = vi.fn(() =>
    missingHistory
      ? throwError(() => ({ status: 404 }))
      : of({
          series: offers.map((o) => ({
            ...o,
            history: [{ date: '2026-03-01', regular: o.effective_price }],
          })),
        }),
  );
  const seo = { update: vi.fn(), url: vi.fn(), setStructuredData: vi.fn(), lang: 'en' };
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      {
        provide: ActivatedRoute,
        useValue: { paramMap: of(convertToParamMap({ groupId: 'g:1' })) },
      },
      { provide: SeoService, useValue: seo },
      {
        provide: CatalogService,
        useValue: {
          group,
          groupHistory,
          offer: () => of(null),
          similar: () => of({ results: [] }),
        },
      },
    ],
  });
  const stores = TestBed.inject(StoresService);
  stores.stores.set(offers.map((o, order) => ({ id: o.store, name: o.store, order, website: '' })));
  stores.selectAll();
  vi.spyOn(stores, 'load').mockReturnValue(of(stores.stores()));
  const page = TestBed.createComponent(ComparePage).componentInstance;
  page.ngOnInit();
  page.setRange(0);
  return { page, stores, group, groupHistory };
}

describe('Product store filters', () => {
  it('restores the price and chart without refetching when the only priced store is reselected', () => {
    const { page, stores, group, groupHistory } = setup();
    stores.toggle('tesco');
    page.loadSimilar();
    expect(page.row()?.best_price).toBeNull();
    expect(page.row()?.cheapest_stores).toEqual([]);
    expect(page.timeline().series).toHaveLength(0);
    stores.toggle('tesco');
    page.loadSimilar();
    expect(page.row()?.best_price).toBe(400);
    expect(page.timeline().series.map((s) => s.ref)).toEqual(['tesco:1']);
    expect(page.loadFailed()).toBe(false);
    expect(group).toHaveBeenCalledTimes(1);
    expect(groupHistory).toHaveBeenCalledTimes(1);
  });

  it('keeps current offers usable when history is missing', () => {
    const { page } = setup(true);
    expect(page.row()?.best_price).toBe(400);
    expect(page.timeline().series).toHaveLength(0);
    expect(page.notFound()).toBe(false);
    expect(page.loadFailed()).toBe(false);
  });
});
