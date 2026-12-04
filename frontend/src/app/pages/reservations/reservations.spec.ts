import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { AuthService } from '../../services/auth.service';
import { Reservations } from './reservations';

const reservation = {
  seance_id: 12,
  activite: 'aquabike',
  date: '2026-12-07',
  heure_debut: '18:30',
  heure_fin: '19:15',
  etat: 'planifiee',
  motif_annulation: null,
  reservation_annulee: false,
  annulable: true,
  inscrite_le: '2026-12-01 12:00',
};

describe('Reservations', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Reservations],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    TestBed.inject(AuthService).logout();
    vi.restoreAllMocks();
  });

  it('affiche les réservations du compte temporaire', async () => {
    const fixture = TestBed.createComponent(Reservations);
    await fixture.whenStable();

    const http = TestBed.inject(HttpTestingController);
    http.expectOne('http://localhost:3000/reservations/temporaire').flush([reservation]);
    await fixture.whenStable();

    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('h1')?.textContent).toContain('Mes réservations');
    expect(page.querySelector('.reservation h2')?.textContent).toBe('Aquabike');
    expect(page.querySelector('.status')?.textContent).toContain('Confirmée');
    expect(page.querySelector('.cancel-button')).toBeNull();
  });

  it('annule une inscription du compte connecté et actualise son statut', async () => {
    TestBed.inject(AuthService).storeSession({
      access_token: 'jeton-de-test',
      token_type: 'Bearer',
      expires_in: 60,
      user: { id: 8, name: 'Client de test', email: 'client@kineline.test' },
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const fixture = TestBed.createComponent(Reservations);
    await fixture.whenStable();

    const http = TestBed.inject(HttpTestingController);
    http.expectOne('http://localhost:3000/reservations').flush([reservation]);
    await fixture.whenStable();

    const page = fixture.nativeElement as HTMLElement;
    page.querySelector<HTMLButtonElement>('.cancel-button')?.click();
    http
      .expectOne({ method: 'POST', url: 'http://localhost:3000/reservations/12/annulation' })
      .flush(null, { status: 204, statusText: 'No Content' });
    http
      .expectOne('http://localhost:3000/reservations')
      .flush([{ ...reservation, reservation_annulee: true, annulable: false }]);
    await fixture.whenStable();

    expect(page.querySelector('.status')?.textContent).toContain('Inscription annulée');
    expect(page.querySelector('[role="status"]')?.textContent).toContain('a été annulée');
    expect(page.querySelector('.cancel-button')).toBeNull();
  });

  it('indique comment créer le compte temporaire absent', async () => {
    const fixture = TestBed.createComponent(Reservations);
    await fixture.whenStable();
    TestBed.inject(HttpTestingController)
      .expectOne('http://localhost:3000/reservations/temporaire')
      .flush({}, { status: 404, statusText: 'Not Found' });
    await fixture.whenStable();

    expect(fixture.nativeElement.textContent).toContain(
      'backend/examples/reservations_client_temporaire.sql',
    );
  });
});
