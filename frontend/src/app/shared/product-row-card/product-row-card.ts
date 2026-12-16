import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Offer, ProductRow, bestPriceKind, rowLink } from '../../services/catalog.service';
import { StoresService } from '../../services/stores.service';
import { TranslatePipe } from '../translate.pipe';
import { storeAccent } from '../store-accent';
import { ThemeService } from '../../services/theme.service';
import { StoreImage } from '../store-image/store-image';

/** A product card with one price line per store, cheapest first. */
@Component({
  selector: 'app-product-row-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DecimalPipe, RouterLink, TranslatePipe, StoreImage],
  template: `
    @let r = row();
    <a class="rc-card" [routerLink]="link()">
      @if (r.image_url) {
        <img class="rc-img" [storeImage]="r.image_url" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer"/>
      } @else {
        <div class="rc-img rc-initial">{{ (r.name || '?').charAt(0).toUpperCase() }}</div>
      }
      <div class="rc-body">
        <div class="rc-name">{{ r.name }}</div>
        @if (r.brand) { <div class="rc-brand">{{ r.brand }}</div> }
        <ul class="rc-prices">
          @for (offer of r.offers; track offer.ref) {
            <li class="rc-price-line" [class.cheapest]="isCheapest(offer)">
              <span class="rc-store" [style.--accent]="accent(offer.store)">{{ stores.name(offer.store) }}</span>
              @if (offer.effective_price !== null) {
                @let channel = kind(offer);
                <span class="rc-price font-mono-prices" [class]="'rc-kind-' + channel">
                  {{ offer.effective_price | number:'1.0-0' }} Ft
                </span>
                @if (channel !== 'regular' && offer.prices.regular !== null) {
                  <span class="rc-regular font-mono-prices">{{ offer.prices.regular | number:'1.0-0' }}</span>
                }
                @if (channel === 'loyalty') {
                  <span class="rc-tag" [title]="'price.loyalty.hint' | translate">{{ 'price.loyalty' | translate }}</span>
                }
              } @else {
                <span class="rc-noprice">{{ 'price.none' | translate }}</span>
              }
              @if (offer.prices.unit_price !== null && offer.prices.unit) {
                <span class="rc-unit">{{ offer.prices.unit_price | number:'1.0-0' }} Ft/{{ offer.prices.unit }}</span>
              }
            </li>
          }
        </ul>
      </div>
    </a>
  `,
  styles: [`
    :host { display: block; height: 100%; }
    .rc-card {
      display: flex; flex-direction: column; height: 100%; text-decoration: none; color: inherit;
      background: var(--surface-card); border: 1px solid var(--border-color); border-radius: 10px;
      overflow: hidden; transition: border-color 150ms;
    }
    .rc-card:hover { border-color: var(--brand); }
    .rc-img { width:100%; height:clamp(112px, 14cqw, 154px); padding:8px; }
    img.rc-img { object-fit:contain; background:white; }
    .rc-card:focus-visible { outline-offset:-3px; }
    .rc-initial { display:grid; place-items:center; font-size:28px; font-weight: 800; color: var(--text-muted); }
    .rc-body { padding: 12px; display: flex; flex-direction: column; gap: 4px; flex: 1; }
    .rc-name { overflow-wrap:anywhere; font-size: 15px; font-weight: 600; color: var(--text-primary); line-height: 1.3;
      display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
    .rc-brand { overflow-wrap:anywhere; font-size: 13px; color: var(--text-muted); }
    .rc-prices { list-style: none; margin: 4px 0 0; padding:0; display: flex; flex-direction: column; gap: 4px; }
    .rc-price-line { display: flex; align-items: baseline; flex-wrap: wrap; gap: 2px 6px; font-size: 14px; padding: 4px 6px; border-radius: 8px; }
    .rc-price-line.cheapest { background: var(--hover-bg); }
    .rc-store::before { content:""; display:inline-block; border-radius:50%; width:7px; height:7px; background:var(--accent); margin-right:5px; }
    .rc-store { font-size: 12px; font-weight: 550; color:var(--text-secondary); min-width: 48px; }
    .rc-price { font-weight: 700; white-space:nowrap; color: var(--text-primary); }
    .rc-kind-promo { color: var(--text-down); }
    .rc-kind-loyalty { color: var(--hex2); }
    .rc-regular { text-decoration: line-through; color: var(--text-muted); font-size: 11px; }
    .rc-tag { font-size: 11px; font-weight: 700; color: var(--hex2); }
    .rc-unit { overflow-wrap:anywhere; margin-left: auto; font-size: 11px; color: var(--text-muted); }
    .rc-noprice { color: var(--text-muted); }
  `],
})
export class ProductRowCard {
  private readonly theme = inject(ThemeService);
  readonly stores = inject(StoresService);
  readonly row = input.required<ProductRow>();
  readonly link = computed(() => rowLink(this.row()));

  isCheapest(offer: Offer): boolean {
    const r = this.row();
    return r.offers.length > 1 && offer.effective_price !== null && offer.effective_price === r.best_price;
  }

  kind(offer: Offer): string {
    return bestPriceKind(offer.prices) ?? 'regular';
  }

  accent(id: string): string {
    return storeAccent(id, this.theme.theme());
  }
}
