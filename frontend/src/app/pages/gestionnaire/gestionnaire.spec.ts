import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Gestionnaire } from './gestionnaire';

describe('Gestionnaire', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Gestionnaire],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
  });

  it('affiche la connexion quand aucune session gestionnaire n’existe', async () => {
    const fixture = TestBed.createComponent(Gestionnaire);
    await fixture.whenStable();

    TestBed.inject(HttpTestingController)
      .expectOne('http://localhost:3000/gestionnaire/auth/me')
      .flush({}, { status: 401, statusText: 'Non autorisé' });
    await fixture.whenStable();

    expect((fixture.nativeElement as HTMLElement).querySelector('h2')?.textContent).toContain(
      'Content de vous revoir',
    );
  });

  it('ouvre le tableau de bord après une authentification réussie', async () => {
    const fixture = TestBed.createComponent(Gestionnaire);
    const http = TestBed.inject(HttpTestingController);
    await fixture.whenStable();
    http
      .expectOne('http://localhost:3000/gestionnaire/auth/me')
      .flush({}, { status: 401, statusText: 'Non autorisé' });
    await fixture.whenStable();

    const page = fixture.nativeElement as HTMLElement;
    const motDePasse = page.querySelector<HTMLInputElement>('#gestionnaire-password')!;
    motDePasse.value = 'mot-de-passe-de-test';
    motDePasse.dispatchEvent(new Event('input'));
    page
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await fixture.whenStable();

    const login = http.expectOne('http://localhost:3000/gestionnaire/auth/login');
    expect(login.request.withCredentials).toBe(true);
    expect(login.request.body.email).toBe('gestionnaire@kineline.test');
    login.flush({
      admin_id: 1,
      nom: 'Gestionnaires',
      prenom: 'Équipe',
      email: 'gestionnaire@kineline.test',
    });
    await fixture.whenStable();

    expect(page.querySelector('h1')?.textContent).toContain('Bonjour');
    expect(page.textContent).toContain('Actions rapides');
    expect(page.querySelectorAll('button:disabled').length).toBeGreaterThan(0);
  });
});
