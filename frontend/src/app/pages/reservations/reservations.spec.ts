import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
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
      user: { id: 8, name: 'Client de test', email: 'client@kineline.test', role: 'client' },
    });
  });

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    TestBed.inject(AuthService).logout();
  });

  it('affiche les réservations du client connecté', async () => {
    const fixture = TestBed.createComponent(Reservations);
    await fixture.whenStable();

    const http = TestBed.inject(HttpTestingController);
    http.expectOne('http://localhost:3000/reservations/liste-attente').flush([]);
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
    const http = TestBed.inject(HttpTestingController);
    http.expectOne('http://localhost:3000/reservations/liste-attente').flush([]);
    http
      .expectOne('http://localhost:3000/reservations')
      .flush({}, { status: 401, statusText: 'Unauthorized' });
    await fixture.whenStable();

    expect(TestBed.inject(Router).url).toBe('/connexion');
    expect(TestBed.inject(AuthService).isAuthenticated()).toBe(false);
  });

  it('demande confirmation dans le dialogue avant d’annuler et de recharger la liste', async () => {
    const fixture = TestBed.createComponent(Reservations);
    await fixture.whenStable();

    const http = TestBed.inject(HttpTestingController);
    http.expectOne('http://localhost:3000/reservations/liste-attente').flush([]);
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
    const dialogue = page.querySelector('dialog')!;
    dialogue.showModal = () => dialogue.setAttribute('open', '');
    dialogue.close = () => {
      dialogue.removeAttribute('open');
      dialogue.dispatchEvent(new Event('close'));
    };

    const boutonAnnuler = page.querySelector<HTMLButtonElement>('.reservation .cancel-button')!;
    boutonAnnuler.click();
    await fixture.whenStable();
    expect(dialogue.open).toBe(true);
    expect(dialogue.textContent).toContain('Aquabike');
    http.expectNone({ method: 'DELETE', url: 'http://localhost:3000/reservations/12' });

    dialogue.querySelector<HTMLButtonElement>('.keep-button')!.click();
    await fixture.whenStable();
    expect(dialogue.open).toBe(false);
    http.expectNone({ method: 'DELETE', url: 'http://localhost:3000/reservations/12' });

    boutonAnnuler.click();
    await fixture.whenStable();
    dialogue.querySelector<HTMLButtonElement>('.confirm-button')!.click();
    http
      .expectOne({ method: 'DELETE', url: 'http://localhost:3000/reservations/12' })
      .flush({ seance_id: 12, seances_restantes: 4 });
    await fixture.whenStable();
    expect(dialogue.open).toBe(false);
    http.expectOne('http://localhost:3000/reservations').flush([]);
    http.expectOne('http://localhost:3000/reservations/liste-attente').flush([]);
    await fixture.whenStable();

    expect(page.textContent).toContain('Réservation annulée.');
    expect(page.querySelector('.reservation')).toBeNull();
    expect(page.textContent).toContain('Vous n’avez pas encore de réservation.');
  });

  it('permet de quitter la liste d’attente depuis Mes réservations', async () => {
    const fixture = TestBed.createComponent(Reservations);
    const http = TestBed.inject(HttpTestingController);
    const api = 'http://localhost:3000/reservations';
    await fixture.whenStable();
    http.expectOne(api).flush([]);
    http.expectOne(`${api}/liste-attente`).flush([
      {
        seance_id: 12,
        activite: 'aquabike',
        date: '2026-12-07',
        heure_debut: '18:30',
        heure_fin: '19:15',
      },
    ]);
    await fixture.whenStable();

    const page = fixture.nativeElement as HTMLElement;
    page.querySelector<HTMLButtonElement>('.liste-attente button')!.click();
    http
      .expectOne({ method: 'DELETE', url: `${api}/liste-attente/12` })
      .flush(null, { status: 204, statusText: 'No Content' });
    await fixture.whenStable();
    http.expectOne(api).flush([]);
    http.expectOne(`${api}/liste-attente`).flush([]);
    await fixture.whenStable();

    expect(page.querySelector('.liste-attente')).toBeNull();
    expect(page.textContent).toContain('Vous avez quitté la liste d’attente.');
  });
});
