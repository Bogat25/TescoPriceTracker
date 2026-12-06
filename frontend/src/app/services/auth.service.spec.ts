import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';

import { AuthService } from './auth.service';

describe('AuthService.checkSession', () => {
  let auth: AuthService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('treats 204 from the gateway as signed out', async () => {
    const session = firstValueFrom(auth.checkSession());
    http.expectOne('/auth/userinfo').flush(null, { status: 204, statusText: 'No Content' });
    expect(await session).toBeNull();
    expect(auth.authenticated()).toBe(false);
    expect(auth.loadingAuthState()).toBe(false);
  });

  it('still treats 401 as signed out', async () => {
    const session = firstValueFrom(auth.checkSession());
    http.expectOne('/auth/userinfo').flush(null, { status: 401, statusText: 'Unauthorized' });
    expect(await session).toBeNull();
    expect(auth.authenticated()).toBe(false);
  });

  it('signs in with the gateway profile', async () => {
    const session = firstValueFrom(auth.checkSession());
    http.expectOne('/auth/userinfo').flush({ name: 'Test', sub: 'abc', email: 'user@example.org', claims: [] });
    expect((await session)?.name).toBe('Test');
    expect(auth.authenticated()).toBe(true);
    expect(auth.userId()).toBe('abc');
  });
});
