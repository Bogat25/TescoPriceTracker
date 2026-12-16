import { Component, inject, model } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { LanguageFlag } from '../shared/language-flag';
import { AuthService } from '../services/auth.service';
import { ThemeService } from '../services/theme.service';
import { TranslationService } from '../services/translation.service';
import { AlertsService } from '../services/alerts.service';
import { TranslatePipe } from '../shared/translate.pipe';
import { Brand, Icon } from '../shared/icon';
import { toSignal } from '@angular/core/rxjs-interop';
import { map, of, switchMap } from 'rxjs';

@Component({
  selector: 'app-sidebar',
  imports: [LanguageFlag, RouterLink, RouterLinkActive, TranslatePipe, Brand, Icon],
  templateUrl: './sidebar.html',
  styleUrl: './sidebar.scss',
})
export class Sidebar {
  readonly auth = inject(AuthService);
  readonly theme = inject(ThemeService);
  readonly tl = inject(TranslationService);
  readonly compact = model(false);
  private alerts = inject(AlertsService);
  readonly count = toSignal(
    this.auth
      .checkSession()
      .pipe(
        switchMap((user) =>
          user ? this.alerts.overview.pipe(map((res) => res?.alerts.length ?? 0)) : of(0),
        ),
      ),
  );
  readonly links = [
    ['/', 'home', 'nav.dashboard'],
    ['/search', 'search', 'nav.search'],
    ['/deals', 'percent', 'nav.deals'],
    ['/products', 'list', 'nav.catalogue'],
    ['/statistics', 'stats', 'nav.analytics'],
    ['/alerts', 'bell', 'nav.alerts'],
  ] as const;
}
