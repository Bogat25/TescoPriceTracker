import { StoreLinks } from '../shared/store-links';
import { ProductHistoryPanel } from '../shared/history/product-history';
import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { SeoService } from '../services/seo.service';
import { productStructuredData } from '../services/product-structured-data';
import { Observable, Subscription, forkJoin, map, of, switchMap } from 'rxjs';
import { catchError } from 'rxjs/operators';
import {
  CatalogService, GroupHistory, Offer, ProductRow, bestPriceKind,
} from '../services/catalog.service';
import { StoresService } from '../services/stores.service';
import { categoryLink } from '../services/categories.service';
import { StoreSelector } from '../shared/store-selector/store-selector';
import { StoreAlertForm } from '../shared/store-alert-form/store-alert-form';
import { ProductRowCard } from '../shared/product-row-card/product-row-card';
import { TranslatePipe } from '../shared/translate.pipe';
import { storeAccent } from '../shared/store-accent';
import { ProductImage } from '../shared/store-image/product-image';

type OfferWithText = Offer & { description?: string | null; ingredients?: string | null };
/** Product page for a barcode group (/p/:groupId) or a single store offer (/o/:ref). */
@Component({
  selector: 'app-compare-page',
  imports: [StoreLinks, ProductHistoryPanel, DecimalPipe, RouterLink, StoreSelector, StoreAlertForm, ProductRowCard, TranslatePipe, ProductImage],
  templateUrl: './compare-page.html',
  styleUrl: './compare-page.scss',
})
export class ComparePage implements OnInit, OnDestroy {
  private requests = new Subscription();
  private related?: Subscription;

  private route = inject(ActivatedRoute);
  private catalog = inject(CatalogService);
  private seo = inject(SeoService);
  readonly stores = inject(StoresService);

  // A store without this product can legitimately return 404 on a filtered group
  // request. Fetch the product once, then apply store changes to its offers locally.
  private readonly product = signal<ProductRow | null>(null);
  readonly row = computed(() => {
    const product = this.product();
    if (!product || !this.stores.storesParam()) return product;
    const offers = product.offers.filter(o => this.stores.isSelected(o.store));
    const best = offers.find(o => o.effective_price != null)?.effective_price ?? null;
    const cheapest = offers.filter(o => best != null && o.effective_price === best);
    return {
      ...product, offers, best_price: best,
      store_count: new Set(offers.map(o => o.store)).size,
      cheapest_stores: [...new Set(cheapest.map(o => o.store))],
    };
  });
  /** Tied prices need no card if at least one of the winning offers is available to everyone. */
  readonly requiresCard = computed(() => {
    const row = this.row();
    if (row?.best_price == null) return false;
    const winners = row.offers.filter(o => o.effective_price === row.best_price);
    return winners.length > 0 && winners.every(o => this.kind(o) === 'loyalty');
  });
  readonly texts = signal<OfferWithText[]>([]);
  readonly similar = signal<ProductRow[]>([]);
  readonly loading = signal(true);
  readonly notFound = signal(false);
  /** The product could not be loaded (not a 404): offer to try again. */
  readonly loadFailed = signal(false);
  private readonly history = signal<GroupHistory | null>(null);
  readonly series = computed(() => {
    const visible = new Set(this.row()?.offers.map(o => o.ref));
    return this.history()?.series.filter(s => visible.has(s.ref)) ?? [];
  });
  private groupId: string | null = null;
  private ref: string | null = null;
  readonly alertTarget = signal('');

  readonly description = computed(() => this.texts().find((o) => o.description)?.description ?? null);
  readonly ingredients = computed(() => this.texts().find((o) => o.ingredients)?.ingredients ?? null);
  readonly categoryPath = computed(() => this.row()?.offers.find((o) => o.category_path.length)?.category_path ?? []);
  /** The page of the product's shared category, when an offer has one. */
  readonly categoryPage = computed(() => {
    const category = this.row()?.offers.find((offer) => offer.category)?.category;
    return category ? categoryLink(category) : null;
  });

  ngOnInit(): void {
    this.route.paramMap.subscribe((params) => {
      this.groupId = params.get('groupId');
      this.ref = params.get('ref');
      this.alertTarget.set(this.groupId ?? this.ref ?? '');
      this.load();
    });
  }

  ngOnDestroy(): void {
    this.requests.unsubscribe();
    this.related?.unsubscribe();
  }

  load(): void {
    this.requests.unsubscribe();
    this.requests = new Subscription();
    this.related?.unsubscribe();
    this.texts.set([]);
    this.product.set(null);
    this.history.set(null);
    this.loading.set(true);
    this.notFound.set(false);
    this.loadFailed.set(false);
    this.requests.add(this.stores
      .load()
      .pipe(switchMap(() => this.fetch()))
      .subscribe((result) => {
        this.loading.set(false);
        if (result === 'failed') {
          // Not a missing product: the page stays indexable (see fetch()).
          this.loadFailed.set(true);
          return;
        }
        if (!result) {
          this.notFound.set(true);
          this.seo.update({
            title: this.seo.lang === 'hu' ? 'A termék nem található | Price Tracker' : 'Product not found | Price Tracker',
            description: this.seo.lang === 'hu' ? 'A keresett termék nem található.' : 'The requested product could not be found.',
            robots: 'noindex, nofollow',
          });
          return;
        }
        this.product.set(result.row);
        this.history.set(result.history);
        this.describe(result.row);
        // The individual offer response already includes descriptions and ingredients.
        if (this.ref) this.texts.set(result.row.offers);
        else this.loadTexts(result.row);
        this.loadSimilar();
      }));
  }

  /** Title, description and product data for search engines and link previews. */
  private describe(row: ProductRow): void {
    const storeName = (id: string) => this.stores.stores().find((store) => store.id === id)?.name ?? id;
    const hu = this.seo.lang === 'hu';
    const storeNames = [...new Set(row.offers.map((offer) => storeName(offer.store)))].join(hu ? ' és ' : ' and ');
    const name = (row.name ?? (hu ? 'Termék' : 'Product')).trim();
    const best = row.best_price?.toLocaleString('hu-HU');
    this.seo.update(hu
      ? {
          title: `${name} ára: ${storeNames} | Price Tracker`,
          description: `Hasonlítsd össze a(z) ${name} árát (${storeNames}) akciókkal, hűségkártyás árakkal és ártörténettel.${best ? ` Már ${best} Ft-tól.` : ''}`,
        }
      : {
          title: `${name} - price at ${storeNames} | Price Tracker`,
          description: `Compare the price of ${name} at ${storeNames}, with promotions, card prices and price history.${best ? ` From ${best} Ft.` : ''}`,
        });
    const path = this.groupId ? `/p/${this.groupId}` : `/o/${this.ref}`;
    this.seo.setStructuredData(productStructuredData({
      url: this.seo.url(path),
      name,
      image: row.image_url,
      brand: row.brand,
      gtin: row.gtin,
      offers: row.offers.map((offer) => ({
        store: storeName(offer.store),
        price: offer.effective_price,
        url: offer.url,
      })),
    }));
  }

  /**
   * The product, null when the API says it does not exist (404), or 'failed'
   * for any other error. Only a missing product makes the page noindex.
   */
  private fetch(): Observable<{ row: ProductRow; history: GroupHistory } | null | 'failed'> {
    if (this.groupId) {
      const id = this.groupId;
      return forkJoin({
        row: this.catalog.group(id, ''),
        history: this.catalog.groupHistory(id, '').pipe(catchError(() => of({ group_id:id, series:[] }))),
      }).pipe(catchError((err) => of(notFoundOrFailed(err))));
    }
    if (this.ref) {
      const ref = this.ref;
      return forkJoin({ offer: this.catalog.offer(ref), history: this.catalog.offerHistory(ref).pipe(catchError(() => of({ref,history:[]}))) }).pipe(
        map(({ offer, history }) => ({
          row: {
            group_id: offer.group_id, gtin: offer.gtin, name: offer.name, brand: offer.brand,
            image_url: offer.image_url, best_price: offer.effective_price,
            cheapest_stores: [offer.store], store_count: 1, offers: [offer],
          },
          history: { group_id: offer.group_id ?? ref, series: [{ store: offer.store, ref, history: history.history }] },
        })),
        catchError((err) => of(notFoundOrFailed(err))),
      );
    }
    return of(null);
  }

  private loadTexts(row: ProductRow): void {
    this.requests.add(forkJoin(row.offers.map((o) => this.catalog.offer(o.ref).pipe(catchError(() => of(null))))).subscribe(
      (offers) => this.texts.set(offers.filter((o): o is OfferWithText => o !== null)),
    ));
  }

  showAll(): void {
    this.stores.selectAll();
    this.loadSimilar();
  }

  loadSimilar(): void {
    this.related?.unsubscribe();
    this.similar.set([]);
    const target = this.alertTarget();
    if (!target || !this.product()) return;
    this.related = this.catalog
      .similar(target, this.stores.storesParam(), 8)
      .pipe(catchError(() => of({ results: [] as ProductRow[] })))
      .subscribe((res) => this.similar.set(res.results ?? []));
  }

  cheapestNames(row: ProductRow): string {
    return row.cheapest_stores.map((id) => this.stores.name(id)).join(', ');
  }

  kind(offer: Offer): string {
    return bestPriceKind(offer.prices) ?? 'regular';
  }

  accent(storeId: string): string {
    return storeAccent(storeId);
  }

  isCheapest(offer: Offer): boolean {
    const r = this.row();
    return !!r && r.offers.length > 1 && offer.effective_price !== null && offer.effective_price === r.best_price;
  }

}

/** null for a 404 (the product does not exist), 'failed' for any other error. */
function notFoundOrFailed(err: unknown): null | 'failed' {
  return (err as { status?: number } | null)?.status === 404 ? null : 'failed';
}
