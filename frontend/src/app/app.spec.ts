import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { App } from './app';
import { routes } from './app.routes';
import { Seance } from './models/aqualine.model';
import { AuthService } from './services/auth.service';

describe('App', () => {
  beforeEach(async () => {
    localStorage.removeItem('kineline.auth-session');
    // Il est déjà lundi à Bruxelles, même si la date UTC est encore dimanche.
    vi.setSystemTime(new Date('2026-03-29T22:30:00Z'));
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter(routes), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    TestBed.inject(AuthService).logout();
    vi.useRealTimers();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('affiche un lien vers les séances de chacune des trois activités', async () => {
    const fixture = TestBed.createComponent(App);
    await TestBed.inject(Router).navigateByUrl('/');
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h1')?.textContent).toContain('Trois façons de bouger');
    const destinations = Array.from(compiled.querySelectorAll('a.schedule-link'), (lien) =>
      lien.getAttribute('href'),
    );
    expect(destinations).toEqual(['/seances/aquabike', '/seances/aquapower', '/seances/aquagym']);
  });

  it('affiche Mes réservations uniquement lorsque le client est connecté', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;

    expect(page.querySelector('a[href="/reservations"]')).toBeNull();

    TestBed.inject(AuthService).storeSession({
      access_token: 'demo-token',
      token_type: 'Bearer',
      expires_in: 3600,
      user: { id: 8, name: 'Test User', email: 'test@example.com' },
    });
    fixture.detectChanges();

    expect(page.querySelector('a[href="/reservations"]')?.textContent).toContain(
      'Mes réservations',
    );
  });

  it('charge la semaine de Bruxelles puis permet de passer à la suivante et de revenir', async () => {
    const fixture = TestBed.createComponent(App);
    const http = TestBed.inject(HttpTestingController);
    await TestBed.inject(Router).navigateByUrl('/seances/aquabike');
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;

    const navigation = page.querySelectorAll<HTMLAnchorElement>('.topbar nav a');
    expect(Array.from(navigation, (lien) => lien.getAttribute('href'))).toEqual([
      '/#aquabike',
      '/#aquapower',
      '/#aquagym',
      '/gestionnaire',
      '/connexion',
      '/seances/aquabike#contact',
    ]);
    expect(page.querySelector('footer#contact')?.textContent).toContain('info@kineline.be');
    expect(page.querySelector('h1')?.textContent).toContain('Séances Aquabike');
    expect(page.querySelector('[role="status"]')?.textContent).toContain('Chargement');
    const premiereSemaine =
      'http://localhost:3000/reservations/seances?activite=aquabike&du=2026-03-30&au=2026-04-05';
    const joursFeries = 'http://localhost:3000/seances/jours-feries';
    const seance: Seance = {
      seance_id: 1,
      activite: 'aquabike',
      date: '2026-03-30',
      heure_debut: '18:30',
      heure_fin: '19:15',
      etat: 'planifiee',
      motif_annulation: null,
      places_max: 16,
      places_restantes: 15,
    };
    http.expectOne(premiereSemaine).flush([
      { ...seance, seance_id: 2, heure_debut: '00:00', heure_fin: '00:45' },
      seance,
      { ...seance, seance_id: 3, heure_debut: '19:30', heure_fin: '20:15', etat: 'annulee' },
      {
        ...seance,
        seance_id: 4,
        heure_debut: '20:15',
        heure_fin: '21:00',
        places_restantes: 0,
      },
    ]);
    http.expectOne(`${joursFeries}?du=2026-03-30&au=2026-04-05`).flush([]);
    await fixture.whenStable();

    const dates = Array.from(page.querySelectorAll('.day h3 time'), (jour) =>
      jour.getAttribute('datetime'),
    );
    expect(dates).toEqual([
      '2026-03-30',
      '2026-03-31',
      '2026-04-01',
      '2026-04-02',
      '2026-04-03',
      '2026-04-04',
      '2026-04-05',
    ]);
    expect(page.querySelector('time[aria-current="date"]')?.getAttribute('datetime')).toBe(
      dates[0],
    );
    expect(page.querySelectorAll('.day li')).toHaveLength(3);
    expect(page.querySelector('.day h3 time')?.getAttribute('datetime')).toBe('2026-03-30');
    expect(page.querySelector('.day ul')?.textContent).toContain('Annulée');
    expect(page.querySelector('.day ul')?.textContent).not.toContain('00:00');
    expect(page.querySelector<HTMLButtonElement>('.session-actions button')?.disabled).toBe(false);
    expect(page.querySelectorAll<HTMLButtonElement>('.session-actions button')[1].disabled).toBe(
      true,
    );
    const [precedente, suivante] = page.querySelectorAll<HTMLButtonElement>('.week-actions button');
    expect(precedente.getAttribute('aria-disabled')).toBe('true');

    suivante.click();
    await fixture.whenStable();
    http
      .expectOne(
        'http://localhost:3000/reservations/seances?activite=aquabike&du=2026-04-06&au=2026-04-12',
      )
      .flush([]);
    http
      .expectOne(`${joursFeries}?du=2026-04-06&au=2026-04-12`)
      .flush([{ date: '2026-04-06', nom: 'Lundi de Pâques' }]);
    await fixture.whenStable();
    expect(page.querySelectorAll('.day')).toHaveLength(7);
    expect(page.querySelector('.day.today')).toBeNull();
    expect(page.querySelector('.day.holiday time')?.getAttribute('datetime')).toBe('2026-04-06');
    expect(page.querySelector('.holiday-label')?.textContent).toContain('Jour férié');
    expect(page.querySelector('.holiday-label')?.textContent).toContain('Lundi de Pâques');
    expect(page.querySelector('[role="status"]')?.textContent).toContain('Aucune séance à venir');
    expect(precedente.getAttribute('aria-disabled')).toBe('false');

    precedente.click();
    await fixture.whenStable();
    http.expectOne(`${joursFeries}?du=2026-03-30&au=2026-04-05`).flush([]);
    http.expectOne(premiereSemaine).flush(null, { status: 500, statusText: 'Erreur serveur' });
    await fixture.whenStable();
    expect(page.querySelector('[role="alert"]')?.textContent).toContain('Impossible de charger');

    navigation[2].click();
    await fixture.whenStable();
    expect(TestBed.inject(Router).url).toBe('/#aquagym');
    expect(page.querySelectorAll('footer#contact')).toHaveLength(1);
  });
});
