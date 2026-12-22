import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { Router, TitleStrategy, provideRouter } from '@angular/router';
import { SeoService } from './seo.service';

@Component({ template: '' })
class Page {}

const ORIGIN = 'https://price-tracker.gavaller.com';

function served(canonical: string | null): void {
  document.head.querySelectorAll('link[rel="canonical"], #page-structured-data').forEach((tag) => tag.remove());
  document.title = 'Pilos tej 1 l - price history and deals | Price Tracker';
  if (!canonical) return;
  document.head.insertAdjacentHTML('beforeend',
    `<link rel="canonical" href="${canonical}"><script id="page-structured-data" type="application/ld+json">{}</script>`);
}

describe('SeoService and the head the server wrote', () => {
  async function open(path: string): Promise<Router> {
    TestBed.configureTestingModule({
      providers: [provideRouter([
        { path: 'products/:tpnc', component: Page, title: 'Product Price History | Price Tracker' },
        { path: 'o/:ref', component: Page, title: 'Product Price History | Price Tracker' },
        { path: 'deals', component: Page, title: 'Deals | Price Tracker' },
      ]),
      // As in app.config.ts: SeoService sets the titles, not the router.
      { provide: TitleStrategy, useValue: { updateTitle: () => {} } }],
    });
    TestBed.inject(SeoService).start();
    const router = TestBed.inject(Router);
    await router.navigateByUrl(path);
    return router;
  }
  const title = () => TestBed.inject(Title).getTitle();
  const data = () => document.getElementById('page-structured-data');

  afterEach(() => served(null));

  it('keeps the title and price data of the page that was opened', async () => {
    served(`${ORIGIN}/products/100`);
    await open('/products/100?utm=x');
    expect(title()).toBe('Pilos tej 1 l - price history and deals | Price Tracker');
    expect(data()).not.toBeNull();
  });

  it('knows the page when the address is escaped differently', async () => {
    served(`${ORIGIN}/o/auchan:1095509`);
    await open('/o/auchan%3A1095509');
    expect(title()).toContain('Pilos tej 1 l');
  });

  it('replaces them on the next page, and when coming back', async () => {
    served(`${ORIGIN}/products/100`);
    const router = await open('/products/100');
    await router.navigateByUrl('/deals');
    expect(title()).toBe('Deals | Price Tracker');
    expect(data()).toBeNull();
    await router.navigateByUrl('/products/100');
    expect(title()).toBe('Product Price History | Price Tracker');
  });

  it('writes the head itself when the server did not', async () => {
    served(null);
    await open('/products/100');
    expect(title()).toBe('Product Price History | Price Tracker');
    expect(document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href).toBe(`${ORIGIN}/products/100`);
  });
});
