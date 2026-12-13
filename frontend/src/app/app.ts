import { Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  NavigationEnd,
  NavigationSkipped,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet,
} from '@angular/router';
import { AuthService } from './services/auth.service';
import { ThemeService } from './services/theme.service';
import { TranslationService } from './services/translation.service';
import { SeoService } from './services/seo.service';
import { Sidebar } from './sidebar/sidebar';
import { TranslatePipe } from './shared/translate.pipe';
import { Brand, Icon } from './shared/icon';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, Sidebar, Brand, Icon, TranslatePipe],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  readonly auth = inject(AuthService);
  readonly theme = inject(ThemeService);
  readonly tl = inject(TranslationService);
  readonly compact = signal(false);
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
      if (event instanceof NavigationSkipped && event.url === '/#extension') this.showExtension();
      if (!(event instanceof NavigationEnd)) return;
      const path = event.urlAfterRedirects.split(/[?#]/)[0];
      if (router.parseUrl(event.urlAfterRedirects).fragment === 'extension' && path === '/') {
        requestAnimationFrame(() => this.showExtension());
      } else if (lastPath !== path || path === '/') {
        this.scroll().nativeElement.scrollTop = 0;
      }
      lastPath = path;
    });
  }

  showExtension() {
    this.scroll().nativeElement.querySelector('#extension')?.scrollIntoView();
  }
}
