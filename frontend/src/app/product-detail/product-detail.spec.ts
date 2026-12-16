import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { CatalogService } from '../services/catalog.service';
import { ChartThemeService } from '../services/chart-theme.service';
import { ProductsService } from '../services/products.service';
import { SeoService } from '../services/seo.service';
import { StoresService } from '../services/stores.service';
import { ProductDetail } from './product-detail';

describe('Tesco product history', () => {
  it('uses the detailed response once and compares card savings on matching days only', () => {
    const get = vi.fn(() => of({
      tpnc: '1',
      name: 'Tea',
      raw: {
        last_scraped_price: '400',
        price_history: {
          normal: [
            { start_date: '2026-03-03', price: 400 },
            { start_date: '2026-03-01', price: 500 },
          ],
          clubcard: [
            { start_date: '2026-03-02', price: 250 },
            { start_date: '2026-03-03', price: 300 },
          ],
        },
      },
    }));
    TestBed.configureTestingModule({
      providers: [
        { provide: ChartThemeService, useValue: {} },
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ tpnc: '1' })) } },
        { provide: ProductsService, useValue: { get } },
        { provide: SeoService, useValue: { update: vi.fn(), url: vi.fn(), setStructuredData: vi.fn() } },
        { provide: CatalogService, useValue: { offer: () => of({}) } },
        { provide: StoresService, useValue: { load: () => of([]) } },
      ],
    });
    const page = TestBed.createComponent(ProductDetail).componentInstance;
    page.ngOnInit();
    expect(get).toHaveBeenCalledExactlyOnceWith('1');
    expect(page.effectiveKpi()).toMatchObject({ min: 250, max: 500, avg: 350, pointCount: 3 });
    expect(page.trendPct()).toBe(-40);
    expect(page.cardSavings()).toEqual([{ date: '2026-03-03', percent: 25 }]);
    expect(page.multipleMonths()).toBe(false);
  });
});
