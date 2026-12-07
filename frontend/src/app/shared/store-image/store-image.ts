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

/**
 * `<img [storeImage]="offer.image_url">` loads a store's product image
 * through this site, and falls back to the store's own address if that fails,
 * so a proxy problem never leaves an empty frame.
 */
@Directive({
  selector: 'img[storeImage]',
  host: { '[src]': 'src()', '(error)': 'fallBack()' },
})
export class StoreImage {
  readonly storeImage = input<string | null | undefined>();
  /** Reset for every new image. */
  private readonly failed = linkedSignal({ source: this.storeImage, computation: () => false });

  readonly src = computed(() => {
    const original = this.storeImage() ?? '';
    return this.failed() ? original : localImageUrl(original);
  });

  fallBack(): void {
    const original = this.storeImage() ?? '';
    if (!this.failed() && localImageUrl(original) !== original) this.failed.set(true);
  }
}
