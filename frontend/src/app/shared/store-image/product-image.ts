import {
  Component,
  ElementRef,
  Injectable,
  afterRenderEffect,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { NavigationStart, Router } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Icon } from '../icon';
import { TranslatePipe } from '../translate.pipe';
import { StoreImage, localImageUrl, fullImageUrl } from './store-image';

@Injectable({ providedIn: 'root' })
class ImagePreview {
  readonly photo = signal<{ url: string; name: string } | null>(null);
}

@Component({
  selector: 'pt-product-image',
  imports: [StoreImage, TranslatePipe],
  template: `
    <button
      type="button"
      aria-haspopup="dialog"
      [attr.aria-label]="('image.open' | translate) + ' · ' + name()"
      (click)="preview.photo.set({ url: url(), name: name() })"
    >
      <img [storeImage]="url()" [alt]="name()" fetchpriority="high" referrerpolicy="no-referrer" />
    </button>
  `,
  styles: [
    `
      :host {
        display: block;
        flex: none;
        overflow: hidden;
        background: white;
      }
      button,
      img {
        display: block;
        width: 100%;
        height: 100%;
      }
      button {
        cursor: zoom-in;
      }
      button:focus-visible {
        outline-offset: -3px;
      }
      img {
        object-fit: contain;
      }
    `,
  ],
})
export class ProductImage {
  readonly preview = inject(ImagePreview);
  readonly url = input.required<string>();
  readonly name = input.required<string>();
}

/** One native dialog for enlarged product photos. */
@Component({
  selector: 'pt-image-viewer',
  imports: [Icon, TranslatePipe],
  template: `
    <dialog
      #viewer
      aria-labelledby="photo-name"
      (close)="preview.photo.set(null)"
      (click)="closeOnBackdrop($event)"
    >
      @if (preview.photo(); as photo) {
        <div class="caption">
          <h2 id="photo-name">{{ photo.name || ('home.product' | translate) }}</h2>
          <button
            type="button"
            autofocus
            [attr.aria-label]="'nav.close' | translate"
            (click)="viewer.close()"
          >
            <pt-icon name="close" />
          </button>
        </div>
        <img
          [src]="large(photo.url)"
          [alt]="photo.name"
          referrerpolicy="no-referrer"
          (error)="fallback($event, photo.url)"
          (load)="checkSize($event, photo.url)"
        />
      }
    </dialog>
  `,
  styles: [
    `
      dialog {
        margin: auto;
        padding: 0;
        border: 0;
        border-radius: 12px;
        color: var(--text-primary);
        background: var(--surface-card);
        width: min(92vw, 840px);
        max-height: 94dvh;
        overscroll-behavior: contain;
      }
      dialog::backdrop {
        background: #04101ed9;
      }
      .caption {
        display: flex;
        gap: 10px;
        align-items: center;
        justify-content: space-between;
        padding: 10px 14px 10px 20px;
      }
      h2 {
        font-weight: 600;
        overflow-wrap: anywhere;
      }
      button {
        flex: none;
        display: grid;
        place-items: center;
        width: 42px;
        height: 42px;
        border-radius: 6px;
        cursor: pointer;
      }
      button:hover {
        background: var(--hover-bg);
      }
      img {
        background: white;
        width: 100%;
        height: min(72dvh, 800px);
        object-fit: contain;
        padding: 14px;
      }
    `,
  ],
})
export class ImageViewer {
  readonly preview = inject(ImagePreview);
  readonly viewer = viewChild<ElementRef<HTMLDialogElement>>('viewer');

  constructor() {
    afterRenderEffect(() => {
      if (this.preview.photo()) this.viewer()?.nativeElement.showModal();
    });
    inject(Router)
      .events.pipe(takeUntilDestroyed())
      .subscribe((event) => {
        if (event instanceof NavigationStart) this.viewer()?.nativeElement.close();
      });
  }

  readonly large = fullImageUrl;

  checkSize(event: Event, url: string) {
    // The proxy represents a missing rendition as a transparent pixel.
    if ((event.target as HTMLImageElement).naturalWidth <= 1) this.fallback(event, url);
  }

  fallback(event: Event, url: string) {
    const img = event.target as HTMLImageElement;
    const original = localImageUrl(url);
    if (img.getAttribute('src') !== original) img.src = original;
  }

  closeOnBackdrop(event: MouseEvent) {
    const dialog = this.viewer()?.nativeElement;
    if (dialog && event.target === dialog) dialog.close();
  }
}
