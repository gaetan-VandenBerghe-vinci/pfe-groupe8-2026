import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthResponse } from '../models/auth.model';
import { API_BASE_URL } from './api-url';
import { authInterceptor } from './auth.interceptor';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  let auth: AuthService;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.removeItem('kineline.auth-session');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });

    auth = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    auth.logout();
    localStorage.removeItem('kineline.auth-session');
  });

  it('persists and restores a valid session', () => {
    auth.storeSession(response);

    const restored = TestBed.runInInjectionContext(() => new AuthService());

    expect(restored.user()).toEqual(response.user);
    expect(restored.accessToken()).toBe(response.access_token);
    expect(restored.isAuthenticated()).toBe(true);

    restored.logout();
  });

  it('clears expired sessions from local storage', () => {
    localStorage.setItem(
      'kineline.auth-session',
      JSON.stringify({
        access_token: 'expired-token',
        expires_at: Date.now() - 1,
        user: response.user,
      }),
    );

    const restored = TestBed.runInInjectionContext(() => new AuthService());

    expect(restored.isAuthenticated()).toBe(false);
    expect(localStorage.getItem('kineline.auth-session')).toBeNull();
    restored.logout();
  });

  it('attaches the bearer token only to requests to the backend', () => {
    auth.storeSession(response);

    let apiRequestFinished = false;
    let externalRequestFinished = false;
    TestBed.inject(HttpClient)
      .get<void>(`${API_BASE_URL}/auth/me`)
      .subscribe(() => (apiRequestFinished = true));
    TestBed.inject(HttpClient)
      .get<void>('https://example.test/data')
      .subscribe(() => (externalRequestFinished = true));

    const apiRequest = http.expectOne(`${API_BASE_URL}/auth/me`);
    expect(apiRequest.request.headers.get('Authorization')).toBe('Bearer valid-test-token');
    apiRequest.flush(null);
    const externalRequest = http.expectOne('https://example.test/data');
    expect(externalRequest.request.headers.has('Authorization')).toBe(false);
    externalRequest.flush(null);

    expect(apiRequestFinished).toBe(true);
    expect(externalRequestFinished).toBe(true);
  });

  it('closes the manager session before returning a successful client login', () => {
    let activeSession: AuthResponse | undefined;
    auth.login({ email: 'test@example.com', password: 'mot-de-passe-de-test' }).subscribe({
      next: (session) => (activeSession = session),
    });
    http.expectOne(`${API_BASE_URL}/auth/login`).flush(response);
    expect(activeSession).toBeUndefined();

    const deconnexion = http.expectOne({
      method: 'POST',
      url: `${API_BASE_URL}/gestionnaire/auth/logout`,
    });
    expect(deconnexion.request.withCredentials).toBe(true);
    deconnexion.flush(null, { status: 204, statusText: 'No Content' });
    expect(activeSession).toEqual(response);
  });

  it('reflects client logout triggered in another tab', () => {
    const cleSession = 'kineline.auth-session';
    auth.storeSession(response);
    localStorage.removeItem(cleSession);
    window.dispatchEvent(
      new StorageEvent('storage', { key: cleSession, storageArea: localStorage }),
    );

    expect(auth.isAuthenticated()).toBe(false);
  });
});

const response: AuthResponse = {
  access_token: 'valid-test-token',
  token_type: 'Bearer',
  expires_in: 3600,
  user: { id: 8, name: 'Test User', email: 'test@example.com', role: 'client' },
};
