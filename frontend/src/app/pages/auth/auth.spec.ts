import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { AuthResponse } from '../../models/auth.model';
import { authInterceptor } from '../../services/auth.interceptor';
import { AuthService } from '../../services/auth.service';
import { Auth } from './auth';

describe('Auth', () => {
  beforeEach(async () => {
    localStorage.removeItem('kineline.auth-session');
    await TestBed.configureTestingModule({
      imports: [Auth],
      providers: [
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              queryParamMap: convertToParamMap({
                returnUrl: '/seances/aquabike?seance_id=44&abonnement_id=7',
              }),
            },
          },
        },
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
  });

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    TestBed.inject(AuthService).logout();
    localStorage.removeItem('kineline.auth-session');
  });

  it('creates an account and persists the returned session', async () => {
    const fixture = TestBed.createComponent(Auth);
    const host = fixture.nativeElement as HTMLElement;
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('.mode-switch button:last-child')?.click();
    fixture.detectChanges();

    setField(host, '#register-prenom', 'Test');
    setField(host, '#register-nom', 'User');
    setField(host, '#register-date-naissance', '1990-05-12');
    setField(host, '#register-email', 'test@example.com');
    setField(host, '#register-password', 'correct horse');
    setField(host, '#register-confirm-password', 'correct horse');
    submitForm(host);

    const http = TestBed.inject(HttpTestingController);
    const request = http.expectOne('http://localhost:3000/auth/register');
    expect(request.request.body).toEqual({
      prenom: 'Test',
      nom: 'User',
      date_naissance: '1990-05-12',
      email: 'test@example.com',
      password: 'correct horse',
    });
    request.flush(authResponse);

    expect(TestBed.inject(AuthService).isAuthenticated()).toBe(false);
    const deconnexionGestionnaire = http.expectOne({
      method: 'POST',
      url: 'http://localhost:3000/gestionnaire/auth/logout',
    });
    expect(deconnexionGestionnaire.request.withCredentials).toBe(true);
    deconnexionGestionnaire.flush(null, { status: 204, statusText: 'No Content' });
    await fixture.whenStable();

    expect(JSON.parse(localStorage.getItem('kineline.auth-session') ?? '{}').access_token).toBe(
      authResponse.access_token,
    );
    expect(navigate).toHaveBeenCalledWith('/seances/aquabike?seance_id=44&abonnement_id=7');
  });

  it('rejects a registration when password confirmation does not match', () => {
    const fixture = TestBed.createComponent(Auth);
    const host = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('.mode-switch button:last-child')?.click();
    fixture.detectChanges();

    setField(host, '#register-prenom', 'Test');
    setField(host, '#register-nom', 'User');
    setField(host, '#register-date-naissance', '1990-05-12');
    setField(host, '#register-email', 'test@example.com');
    setField(host, '#register-password', 'correct horse');
    setField(host, '#register-confirm-password', 'different password');
    submitForm(host);
    fixture.detectChanges();

    expect(host.querySelector('.field-error')?.textContent).toContain(
      'Les mots de passe doivent être identiques.',
    );
    TestBed.inject(HttpTestingController).expectNone('http://localhost:3000/auth/register');
  });

  it('rejects a birth date in the future', () => {
    const fixture = TestBed.createComponent(Auth);
    const host = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('.mode-switch button:last-child')?.click();
    fixture.detectChanges();

    const futureDate = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    setField(host, '#register-prenom', 'Test');
    setField(host, '#register-nom', 'User');
    setField(host, '#register-date-naissance', futureDate);
    setField(host, '#register-email', 'test@example.com');
    setField(host, '#register-password', 'correct horse');
    setField(host, '#register-confirm-password', 'correct horse');
    submitForm(host);
    fixture.detectChanges();

    expect(host.querySelector('#register-date-naissance-error')?.textContent).toContain(
      'qui n’est pas dans le futur.',
    );
    TestBed.inject(HttpTestingController).expectNone('http://localhost:3000/auth/register');
  });
});

function setField(host: HTMLElement, selector: string, value: string): void {
  const input = host.querySelector<HTMLInputElement>(selector);
  if (!input) {
    throw new Error(`Input not found: ${selector}`);
  }

  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function submitForm(host: HTMLElement): void {
  const form = host.querySelector('form');
  if (!form) {
    throw new Error('Authentication form not found.');
  }

  form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
}

const authResponse: AuthResponse = {
  access_token: 'registered-token',
  token_type: 'Bearer',
  expires_in: 3600,
  user: {
    id: 21,
    name: 'Test User',
    prenom: 'Test',
    nom: 'User',
    date_naissance: '1990-05-12',
    email: 'test@example.com',
    role: 'client',
  },
};
