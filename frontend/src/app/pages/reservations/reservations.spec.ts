import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { routes } from '../../app.routes';
import { AuthService } from '../../services/auth.service';
import { Reservations } from './reservations';

describe('Reservations', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Reservations],
      providers: [provideRouter(routes), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    TestBed.inject(AuthService).storeSession({
      access_token: 'jeton-de-test',
      token_type: 'Bearer',
      expires_in: 60,
      user: { id: 8, name: 'Client de test', email: 'client@kineline.test' },
    });
  });

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    TestBed.inject(AuthService).logout();
    vi.restoreAllMocks();
  });

  it('affiche les réservations du client connecté', async () => {
    const fixture = TestBed.createComponent(Reservations);
    await fixture.whenStable();

    const http = TestBed.inject(HttpTestingController);
    http.expectOne('http://localhost:3000/reservations').flush([
      {
        inscription_seance_id: 23,
        seance_id: 12,
        activite: 'aquabike',
        date: '2026-12-07',
        heure_debut: '18:30',
        heure_fin: '19:15',
        etat: 'planifiee',
        motif_annulation: null,
        reservation_annulee: false,
        annulation_possible: true,
        inscrite_le: '2026-12-01 12:00',
      },
    ]);
    await fixture.whenStable();

    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('h1')?.textContent).toContain('Mes réservations');
    expect(page.querySelector('.reservation h2')?.textContent).toBe('Aquabike');
    expect(page.querySelector('.status')?.textContent).toContain('Confirmée');
  });

  it('redirige vers la connexion quand la session est refusée par le serveur', async () => {
    const fixture = TestBed.createComponent(Reservations);
    await fixture.whenStable();
    TestBed.inject(HttpTestingController)
      .expectOne('http://localhost:3000/reservations')
      .flush({}, { status: 401, statusText: 'Unauthorized' });
    await fixture.whenStable();

    expect(TestBed.inject(Router).url).toBe('/connexion');
    expect(TestBed.inject(AuthService).isAuthenticated()).toBe(false);
  });

  it('annule une réservation autorisée et recharge la liste', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const fixture = TestBed.createComponent(Reservations);
    await fixture.whenStable();

    const http = TestBed.inject(HttpTestingController);
    http.expectOne('http://localhost:3000/reservations').flush([
      {
        inscription_seance_id: 23,
        seance_id: 12,
        activite: 'aquabike',
        date: '2026-12-07',
        heure_debut: '18:30',
        heure_fin: '19:15',
        etat: 'planifiee',
        motif_annulation: null,
        reservation_annulee: false,
        annulation_possible: true,
        inscrite_le: '2026-12-01 12:00',
      },
    ]);
    await fixture.whenStable();

    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('.cancel-button')
      ?.click();
    http
      .expectOne({ method: 'DELETE', url: 'http://localhost:3000/reservations/12' })
      .flush({ seance_id: 12, seances_restantes: 4 });
    await fixture.whenStable();
    http.expectOne('http://localhost:3000/reservations').flush([]);
    await fixture.whenStable();

    expect(fixture.nativeElement.textContent).toContain('Réservation annulée.');
  });
});
