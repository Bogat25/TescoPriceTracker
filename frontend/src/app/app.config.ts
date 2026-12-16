import { registerLocaleData } from '@angular/common';
import hu from '@angular/common/locales/hu';
import { pageLang } from './services/translation.service';
import {
  ApplicationConfig,
  Injectable,
  LOCALE_ID,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter, TitleStrategy } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { routes } from './app.routes';
import { authHttpInterceptor } from './auth/auth-http.interceptor';
import { alertsAuthInterceptor } from './auth/alerts-auth.interceptor';

/**
 * SeoService sets the title, in the page's language, on every navigation.
 * Angular's default strategy would overwrite it afterwards with the English
 * route title, so it is switched off.
 */
@Injectable()
class SeoTitleStrategy extends TitleStrategy {
  override updateTitle(): void {}
}

registerLocaleData(hu);

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes),
    { provide: LOCALE_ID, useFactory: () => (pageLang() === 'hu' ? 'hu-HU' : 'en-US') },
    { provide: TitleStrategy, useClass: SeoTitleStrategy },
    provideHttpClient(withInterceptors([alertsAuthInterceptor, authHttpInterceptor])),
  ],
};
