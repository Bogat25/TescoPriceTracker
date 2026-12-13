import { Directive, computed, input, linkedSignal } from '@angular/core';

/**
 * Store image hosts that this site's nginx proxies and caches under /img/
 * (nginx.conf.template). Loading the images from our own domain keeps the
 * stores' image servers from setting third-party cookies, and the cache makes
 * repeat views faster.
 */
const PROXIED_HOSTS: Record<string, string> = {
  'digitalcontent.api.tesco.com': '/img/tesco',
  'ahuazurewebblob0-d2geauehc9ekc7ey.z01.azurefd.net': '/img/auchan',
};

/** The local /img/ address of a store image, or the URL unchanged when it is not a known store host. */
export function localImageUrl(url: string | null | undefined): string {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    const prefix = PROXIED_HOSTS[parsed.hostname];
    return prefix && parsed.protocol === 'https:' ? prefix + parsed.pathname + parsed.search : url;
  } catch {
    return url;
  }
}

/** Request a separate cached rendition only when someone enlarges a photo. */
export function fullImageUrl(url: string): string {
  const local = localImageUrl(url);
  if (local.startsWith('/img/tesco/')) {
    const source = new URL(url, document.baseURI);
    for (const key of ['w', 'h']) {
      if (source.searchParams.has(key) && Number(source.searchParams.get(key)) < 1000) {
        source.searchParams.set(key, '1000');
      }
    }
    return localImageUrl(source.toString());
  }
  if (local.startsWith('/img/auchan/'))
    return local.replace(/\/product_(medium|list)\//, '/product_large/');
  return local;
}

/**
 * `<img [storeImage]="offer.image_url">` loads a store's product image
 * through this site.
 *
 * nginx redirects to the store when the store cannot be reached, and answers
 * an image the store does not have with an empty one, so an image rarely
 * fails here. One that still does is hidden, keeping its frame, instead of
 * showing a broken image icon.
 */
@Directive({
  selector: 'img[storeImage]',
  host: {
    '[src]': 'src()',
    '[style.visibility]': 'failed() ? "hidden" : null',
    '(error)': 'failed.set(true)',
  },
})
export class StoreImage {
  readonly storeImage = input<string | null | undefined>();
  /** Reset for every new image. */
  protected readonly failed = linkedSignal({ source: this.storeImage, computation: () => false });

  readonly src = computed(() => localImageUrl(this.storeImage()));
}
