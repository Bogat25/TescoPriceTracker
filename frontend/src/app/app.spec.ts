import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { of } from 'rxjs';
import { vi } from 'vitest';
import { App } from './app';
import { AuthService } from './services/auth.service';
import { ThemeService } from './services/theme.service';

@Component({ template: '<h1>{{ title }}</h1>' })
class Page {
  title = 'Prices';
}

describe('App shell', () => {
  // jsdom has no <dialog> methods, and the photo viewer closes on navigation.
  const close = HTMLDialogElement.prototype.close;
  beforeEach(() => (HTMLDialogElement.prototype.close = () => {}));
  afterEach(() => (HTMLDialogElement.prototype.close = close));

  it('shows the footer with the first page, whose text is ready before the next frame', async () => {
    TestBed.configureTestingModule({
      imports: [App],
      providers: [
        provideRouter([{ path: 'page', component: Page }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: ThemeService, useValue: { theme: signal('light'), toggleTheme: () => {} } },
        {
          provide: AuthService,
          useValue: {
            checkSession: () => of(null),
            authenticated: signal(false),
            loadingAuthState: signal(false),
            userName: signal(null),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(App);
    const root: HTMLElement = fixture.nativeElement;
    TestBed.tick();
    expect(root.querySelector('footer')).toBeNull();

    const ticks = vi.spyOn(fixture.componentInstance['app'], 'tick');
    await TestBed.inject(Router).navigateByUrl('/page');
    await Promise.resolve();
    expect(ticks).toHaveBeenCalled();
    await fixture.whenStable();
    expect(root.querySelector('main h1')?.textContent).toBe('Prices');
    expect(root.querySelector('footer')).not.toBeNull();
  });
});
