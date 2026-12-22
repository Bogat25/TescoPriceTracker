import { ApplicationRef, Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { ImageViewer } from './shared/store-image/product-image';
import { LanguageFlag } from './shared/language-flag';
import { AuthService } from './services/auth.service';
import { ThemeService } from './services/theme.service';
import { TranslationService } from './services/translation.service';
import { SeoService } from './services/seo.service';
import { Sidebar } from './sidebar/sidebar';
import { TranslatePipe } from './shared/translate.pipe';
import { Brand, Icon } from './shared/icon';

@Component({
  selector: 'app-root',
  imports: [
    LanguageFlag,
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    Sidebar,
    Brand,
    Icon,
    TranslatePipe,
    ImageViewer,
  ],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  readonly auth = inject(AuthService);
  readonly theme = inject(ThemeService);
  readonly tl = inject(TranslationService);
  private readonly app = inject(ApplicationRef);
  readonly compact = signal(false);
  /** The footer waits for the first page, so it never shows at the top and then jumps away. */
  readonly opened = signal(false);
  readonly scroll = viewChild.required<ElementRef<HTMLElement>>('scroll');
  readonly tabs = [
    ['/', 'home', 'nav.dashboard'],
    ['/search', 'search', 'nav.search'],
    ['/products', 'list', 'nav.list'],
    ['/statistics', 'stats', 'nav.stats'],
    ['/alerts', 'bell', 'nav.alerts'],
  ] as const;

  constructor() {
    inject(SeoService).start();
    this.auth.checkSession().subscribe();
    const router = inject(Router);
    let lastPath = '';
    router.events.pipe(takeUntilDestroyed()).subscribe((event) => {
      if (!(event instanceof NavigationEnd)) return;
      const path = event.urlAfterRedirects.split(/[?#]/)[0];
      if (router.parseUrl(event.urlAfterRedirects).fragment === 'extension' && path === '/') {
        void router.navigateByUrl('/extension', { replaceUrl: true });
      } else if (lastPath !== path || path === '/') {
        this.scroll().nativeElement.scrollTop = 0;
      }
      lastPath = path;
    });
  }

  /**
   * The router creates a page before its texts are filled in. Without this, a
   * frame with empty texts can be painted first and the page then jumps.
   */
  pageOpened(): void {
    this.opened.set(true);
    queueMicrotask(() => {
      if (!this.app.destroyed) this.app.tick();
    });
  }
}
