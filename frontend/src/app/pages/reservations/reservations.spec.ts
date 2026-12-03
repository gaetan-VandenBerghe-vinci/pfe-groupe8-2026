import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Reservations } from './reservations';

describe('Reservations', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Reservations],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
  });

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
  });

  it('affiche les réservations du compte temporaire', async () => {
    const fixture = TestBed.createComponent(Reservations);
    await fixture.whenStable();

    const http = TestBed.inject(HttpTestingController);
    http.expectOne('http://localhost:3000/reservations/temporaire').flush([
      {
        seance_id: 12,
        activite: 'aquabike',
        date: '2026-12-07',
        heure_debut: '18:30',
        heure_fin: '19:15',
        etat: 'planifiee',
        motif_annulation: null,
        reservation_annulee: false,
        inscrite_le: '2026-12-01 12:00',
      },
    ]);
    await fixture.whenStable();

    const page = fixture.nativeElement as HTMLElement;
    expect(page.querySelector('h1')?.textContent).toContain('Mes réservations');
    expect(page.querySelector('.reservation h2')?.textContent).toBe('Aquabike');
    expect(page.querySelector('.status')?.textContent).toContain('Confirmée');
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
