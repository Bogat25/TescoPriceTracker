import { Component, computed, input } from '@angular/core';
import type { Offer } from '../services/catalog.service';
import { storeAccent } from './store-accent';
import { TranslatePipe } from './translate.pipe';

type Listing = Pick<Offer, 'store' | 'url'>;

@Component({
  selector: 'pt-store-links',
  imports: [TranslatePipe],
  template: `
    @for (link of links(); track link.store) {
      <a [href]="link.url" target="_blank" rel="noopener noreferrer"
         [style.--store]="accent(link.store)">
        {{ link.label | translate }}
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none"
             stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M14 4h6v6M20 4l-9 9M9 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>
        </svg>
      </a>
    }
  `,
  styleUrl: './store-links.scss',
})
export class StoreLinks {
  readonly offers = input<readonly Listing[]>([]);
  // Keep the original Tesco detail link available while the group is loading.
  readonly tescoId = input<string | null>(null);
  readonly accent = storeAccent;

  readonly links = computed(() => {
    const links = new Map<string, { store: string; url: string; label: string }>();
    // Offers arrive cheapest first. Multiple listings may share a barcode.
    for (const { store, url } of this.offers()) {
      if (!url || links.has(store)) continue;
      if (store === 'tesco' && url.startsWith('https://bevasarlas.tesco.hu/shop/')) {
        links.set(store, { store, url, label: 'product.btn.tesco' });
      } else if (store === 'auchan' && url.startsWith('https://auchan.hu/shop/')) {
        links.set(store, { store, url, label: 'product.btn.auchan' });
      }
    }
    const tpnc = this.tescoId();
    if (tpnc && !links.has('tesco')) {
      links.set('tesco', {
        store: 'tesco', label: 'product.btn.tesco',
        url: 'https://bevasarlas.tesco.hu/shop/hu-HU/products/' + encodeURIComponent(tpnc),
      });
    }
    return [...links.values()];
  });
}
