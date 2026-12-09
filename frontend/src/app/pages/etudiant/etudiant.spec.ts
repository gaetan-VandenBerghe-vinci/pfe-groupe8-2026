import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Etudiant } from './etudiant';
import { authInterceptor } from '../../services/auth.interceptor';
import { AuthService } from '../../services/auth.service';

describe('Etudiant', () => {
  beforeEach(async () => {
    localStorage.removeItem('kineline.auth-session');
    vi.setSystemTime(new Date('2026-03-30T09:00:00Z'));
    await TestBed.configureTestingModule({
      imports: [Etudiant],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    }).compileComponents();

    TestBed.inject(AuthService).storeSession({
      access_token: 'jeton-etudiant',
      token_type: 'Bearer',
      expires_in: 3600,
      user: { id: 21, name: 'Étudiante Test', email: 'etudiante@test.test', role: 'etudiant' },
    });
  });

  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    TestBed.inject(AuthService).logout();
    vi.useRealTimers();
  });

  it('charge les inscrits, enregistre leur présence et leur paiement et inscrit un invité', async () => {
    const fixture = TestBed.createComponent(Etudiant);
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;
    const http = TestBed.inject(HttpTestingController);
    const api = 'http://localhost:3000';
    const camille = {
      inscription_seance_id: 30,
      nom: 'Camille Client',
      present: false,
      paiement_effectue: false,
    };

    const seances = http.expectOne(`${api}/seances?du=2026-03-30&au=2026-04-05`);
    expect(seances.request.headers.get('Authorization')).toBe('Bearer jeton-etudiant');
    const seanceVendredi = {
      seance_id: 12,
      activite: 'aquabike',
      date: '2026-04-03',
      heure_debut: '18:30',
      heure_fin: '19:15',
      etat: 'planifiee' as const,
      motif_annulation: null,
      places_max: 16,
      places_restantes: 15,
    };
    seances.flush([
      seanceVendredi,
      {
        ...seanceVendredi,
        seance_id: 13,
        activite: 'aquagym',
        date: '2026-04-04',
      },
    ]);
    http.expectOne(`${api}/etudiant/seances/12/presences`).flush([camille]);
    await fixture.whenStable();

    expect(page.querySelector('h1')?.textContent).toContain('Présences aux séances');
    expect(page.querySelector('.attendee-name')?.textContent).toContain('Camille Client');
    expect(page.querySelector('.absent-button')?.getAttribute('aria-pressed')).toBe('true');
    expect(page.querySelector('.session-card')?.textContent).toContain('Aquabike');
    expect(page.querySelectorAll('.session-card')).toHaveLength(1);

    const dayButtons = page.querySelectorAll<HTMLButtonElement>('.day-button');
    expect(dayButtons).toHaveLength(7);
    expect(dayButtons[4].getAttribute('aria-pressed')).toBe('true');
    dayButtons[5].click();
    http.expectOne(`${api}/etudiant/seances/13/presences`).flush([
      { inscription_seance_id: 40, nom: 'Autre inscrite', present: false, paiement_effectue: true },
    ]);
    await fixture.whenStable();
    expect(page.querySelector('.session-card')?.textContent).toContain('Aquagym');
    expect(page.querySelector('.attendee-name')?.textContent).toContain('Autre inscrite');
    expect(page.querySelector('.payment-confirmed')?.textContent).toContain('Payé');
    expect(page.querySelector('.payment-button')).toBeNull();

    dayButtons[4].click();
    http.expectOne(`${api}/etudiant/seances/12/presences`).flush([camille]);
    await fixture.whenStable();

    page.querySelector<HTMLButtonElement>('.present-button')!.click();
    const pointage = http.expectOne({
      method: 'PATCH',
      url: `${api}/etudiant/seances/12/presences/30`,
    });
    expect(pointage.request.body).toEqual({ present: true });
    pointage.flush(null, { status: 204, statusText: 'No Content' });
    http.expectOne(`${api}/etudiant/seances/12/presences`).flush([{ ...camille, present: true }]);
    await fixture.whenStable();
    expect(page.querySelector('.present-button')?.getAttribute('aria-pressed')).toBe('true');

    page.querySelector<HTMLButtonElement>('.payment-button')!.click();
    const paiement = http.expectOne({
      method: 'PATCH',
      url: `${api}/etudiant/seances/12/presences/30`,
    });
    expect(paiement.request.body).toEqual({ paiement_effectue: true });
    paiement.flush(null, { status: 204, statusText: 'No Content' });
    const camilleEnRegle = { ...camille, present: true, paiement_effectue: true };
    http.expectOne(`${api}/etudiant/seances/12/presences`).flush([camilleEnRegle]);
    await fixture.whenStable();
    expect(page.querySelector('.present-button')?.getAttribute('aria-pressed')).toBe('true');
    expect(page.querySelector('.payment-confirmed')?.textContent).toContain('Payé');

    const champNom = page.querySelector<HTMLInputElement>('#nom-invite')!;
    champNom.value = 'Sans Compte';
    champNom.dispatchEvent(new Event('input'));
    const champPrenom = page.querySelector<HTMLInputElement>('#prenom-invite')!;
    champPrenom.value = 'Alex';
    champPrenom.dispatchEvent(new Event('input'));
    page.querySelector<HTMLFormElement>('.guest-form')!.dispatchEvent(new Event('submit'));
    const inscription = http.expectOne({
      method: 'POST',
      url: `${api}/etudiant/seances/12/presences`,
    });
    expect(inscription.request.body).toEqual({ nom: 'Alex Sans Compte' });
    inscription.flush({ inscription_seance_id: 31 }, { status: 201, statusText: 'Created' });
    http.expectOne(`${api}/etudiant/seances/12/presences`).flush([
      camilleEnRegle,
      { inscription_seance_id: 31, nom: 'Alex Sans Compte', present: false, paiement_effectue: false },
    ]);
    await fixture.whenStable();

    expect(page.querySelectorAll('.attendee')).toHaveLength(2);
    expect(page.textContent).toContain('Alex Sans Compte a été inscrit à la séance.');
    expect(page.textContent).toContain('14 place(s) restante(s)');
  });
});
