import { TestBed } from '@angular/core/testing';
import { TranslationService } from '../services/translation.service';
import { StoreLinks } from './store-links';

const tesco = { store: 'tesco', url: 'https://bevasarlas.tesco.hu/shop/hu-HU/products/123' };
const auchan = { store: 'auchan', url: 'https://auchan.hu/shop/tej.p-456' };

describe('Store links', () => {
  function setup() {
    const fixture = TestBed.createComponent(StoreLinks);
    const lang = TestBed.inject(TranslationService).lang;
    lang.set('en');
    function links(offers: {store: string; url: string | null}[]) {
      fixture.componentRef.setInput('offers', offers);
      fixture.detectChanges();
      return Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('a'));
    }
    return { fixture, lang, links };
  }

  it('links each visible store once, in offer order, and follows store filtering', () => {
    const { links, lang } = setup();
    const both = links([auchan, tesco, { ...tesco, url: tesco.url + '4' }]);
    expect(both.map(a => a.href)).toEqual([auchan.url, tesco.url]);
    expect(both.map(a => a.textContent.trim())).toEqual(['Open in Auchan', 'Open in Tesco']);
    for (const link of both) {
      expect(link.target).toBe('_blank');
      expect(link.rel).toContain('noopener');
    }
    lang.set('hu');
    expect(links([tesco]).map(a => a.textContent.trim())).toEqual(['Megnyitás a Tescóban']);
    expect(links([auchan]).map(a => a.textContent.trim())).toEqual(['Megnyitás az Auchanban']);
    expect(links([])).toHaveLength(0);
  });

  it('skips missing or unrelated URLs and retains the original Tesco detail link', () => {
    const { fixture, links } = setup();
    expect(links([{store:'auchan', url:null}, {store:'tesco',url:'https://example.org/shop/123'}])).toHaveLength(0);
    fixture.componentRef.setInput('tescoId', '123');
    expect(links([]).map(a => a.href)).toEqual([tesco.url]);
    expect(links([tesco, auchan]).map(a => a.href)).toEqual([tesco.url, auchan.url]);
  });
});
