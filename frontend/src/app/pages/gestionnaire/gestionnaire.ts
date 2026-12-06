import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import {
  ClientGestionnaire,
  GestionnaireService,
  InscriptionGestionnaire,
  ProfilGestionnaire,
  SeanceGestionnaire,
} from '../../services/gestionnaire.service';

type EtatGestionnaire = 'verification' | 'connexion' | 'tableau' | 'erreur';

@Component({
  selector: 'app-gestionnaire',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './gestionnaire.html',
})
export class Gestionnaire {
  private readonly api = inject(GestionnaireService);
  private readonly formBuilder = inject(FormBuilder);
  private readonly formulaire = this.formBuilder.nonNullable.group({
    email: ['gestionnaire@kineline.test', [Validators.required, Validators.email]],
    mot_de_passe: ['', Validators.required],
  });

  protected readonly etat = signal<EtatGestionnaire>('verification');
  protected readonly profil = signal<ProfilGestionnaire | null>(null);
  protected readonly erreur = signal('');
  protected readonly connexionEnCours = signal(false);
  protected readonly chargementGestionnaire = signal(false);
  protected readonly chargementInscriptions = signal(false);
  protected readonly operationEnCours = signal(false);
  protected readonly messageSucces = signal('');
  protected readonly seances = signal<SeanceGestionnaire[]>([]);
  protected readonly clients = signal<ClientGestionnaire[]>([]);
  protected readonly inscriptions = signal<InscriptionGestionnaire[]>([]);
  protected readonly seanceSelectionneeId = signal<number | null>(null);
  protected readonly clientSelectionneId = signal<number | null>(null);
  protected readonly inscriptionEnConfirmation = signal<number | null>(null);
  protected readonly seanceSelectionnee = computed(
    () => this.seances().find((seance) => seance.seance_id === this.seanceSelectionneeId()) ?? null,
  );
  protected readonly clientsDisponibles = computed(() => {
    const idsInscrits = new Set(this.inscriptions().map((inscription) => inscription.client_id));
    return this.clients().filter((client) => !idsInscrits.has(client.client_id));
  });

  constructor() {
    this.verifierSession();
  }

  protected connecter(): void {
    this.erreur.set('');
    if (this.formulaire.invalid) {
      this.formulaire.markAllAsTouched();
      return;
    }

    this.connexionEnCours.set(true);
    const { email, mot_de_passe } = this.formulaire.getRawValue();
    this.api.connexion(email, mot_de_passe).subscribe({
      next: (profil) => {
        this.profil.set(profil);
        this.etat.set('tableau');
        this.connexionEnCours.set(false);
        this.chargerDonneesGestionnaire();
      },
      error: (error: HttpErrorResponse) => {
        this.erreur.set(
          error.status === 401
            ? 'Adresse e-mail ou mot de passe incorrect.'
            : 'Le service est momentanément indisponible. Réessayez dans un instant.',
        );
        this.connexionEnCours.set(false);
      },
    });
  }

  protected deconnecter(): void {
    this.api.deconnexion().subscribe({
      next: () => {
        this.profil.set(null);
        this.formulaire.controls.mot_de_passe.reset('');
        this.etat.set('connexion');
      },
      error: () => this.erreur.set('La déconnexion n’a pas pu être confirmée.'),
    });
  }

  protected reessayer(): void {
    this.etat.set('verification');
    this.erreur.set('');
    this.verifierSession();
  }

  protected changerSeance(idSeance: string): void {
    const id = Number(idSeance);
    const idValide = Number.isInteger(id) && id > 0 ? id : null;
    this.seanceSelectionneeId.set(idValide);
    this.clientSelectionneId.set(null);
    this.inscriptionEnConfirmation.set(null);
    this.messageSucces.set('');
    this.inscriptions.set([]);

    if (idValide !== null) {
      this.chargerInscriptions(idValide);
    } else {
      this.chargementInscriptions.set(false);
    }
  }

  protected changerClient(idClient: string): void {
    const id = Number(idClient);
    this.clientSelectionneId.set(Number.isInteger(id) && id > 0 ? id : null);
  }

  protected ajouterClient(): void {
    const idSeance = this.seanceSelectionneeId();
    const idClient = this.clientSelectionneId();
    if (idSeance === null || idClient === null) {
      return;
    }

    this.operationEnCours.set(true);
    this.erreur.set('');
    this.messageSucces.set('');
    this.api.ajouterClient(idSeance, idClient).subscribe({
      next: (resultat) => {
        this.operationEnCours.set(false);
        this.clientSelectionneId.set(null);
        this.messageSucces.set(
          resultat.seances_restantes === null
            ? 'Client ajouté à la séance sans utiliser de crédit.'
            : `Client ajouté. Il reste ${resultat.seances_restantes} crédit(s) à son abonnement.`,
        );
        this.chargerInscriptions(idSeance);
        this.rafraichirPlacesSeance();
      },
      error: (error: HttpErrorResponse) => {
        this.operationEnCours.set(false);
        this.erreur.set(this.messageErreurInscription(error));
      },
    });
  }

  protected demanderRetrait(idInscription: number): void {
    this.inscriptionEnConfirmation.set(idInscription);
    this.messageSucces.set('');
  }

  protected annulerRetrait(): void {
    this.inscriptionEnConfirmation.set(null);
  }

  protected confirmerRetrait(inscription: InscriptionGestionnaire): void {
    const idSeance = this.seanceSelectionneeId();
    if (idSeance === null) {
      return;
    }

    this.operationEnCours.set(true);
    this.erreur.set('');
    this.api.retirerClient(inscription.inscription_seance_id).subscribe({
      next: (resultat) => {
        this.operationEnCours.set(false);
        this.inscriptionEnConfirmation.set(null);
        this.messageSucces.set(
          resultat.seances_restantes === null
            ? 'Client retiré de la séance.'
            : `Client retiré. Un crédit a été restitué (solde : ${resultat.seances_restantes}).`,
        );
        this.chargerInscriptions(idSeance);
        this.rafraichirPlacesSeance();
      },
      error: (error: HttpErrorResponse) => {
        this.operationEnCours.set(false);
        this.erreur.set(this.messageErreurInscription(error));
      },
    });
  }

  protected get formulaireConnexion() {
    return this.formulaire;
  }

  private chargerDonneesGestionnaire(): void {
    this.chargementGestionnaire.set(true);
    this.erreur.set('');
    forkJoin({
      seances: this.api.listerSeances(),
      clients: this.api.listerClients(),
    }).subscribe({
      next: ({ seances, clients }) => {
        this.seances.set(seances);
        this.clients.set(clients);
        this.chargementGestionnaire.set(false);
        const premiereSeance = seances[0];
        this.seanceSelectionneeId.set(premiereSeance?.seance_id ?? null);
        if (premiereSeance) {
          this.chargerInscriptions(premiereSeance.seance_id);
        } else {
          this.inscriptions.set([]);
        }
      },
      error: () => {
        this.chargementGestionnaire.set(false);
        this.erreur.set('Impossible de charger les séances et les clients. Réessayez.');
      },
    });
  }

  private chargerInscriptions(idSeance: number): void {
    this.chargementInscriptions.set(true);
    this.api.listerInscriptions(idSeance).subscribe({
      next: (inscriptions) => {
        if (this.seanceSelectionneeId() === idSeance) {
          this.inscriptions.set(inscriptions);
          this.chargementInscriptions.set(false);
        }
      },
      error: () => {
        this.chargementInscriptions.set(false);
        this.erreur.set('Impossible de charger les clients inscrits à cette séance.');
      },
    });
  }

  private rafraichirPlacesSeance(): void {
    this.api.listerSeances().subscribe({
      next: (seances) => this.seances.set(seances),
      error: () =>
        this.erreur.set('L’opération a réussi, mais les places n’ont pas pu être actualisées.'),
    });
  }

  private messageErreurInscription(error: HttpErrorResponse): string {
    if (error.status === 401) {
      return 'Votre session gestionnaire a expiré. Reconnectez-vous.';
    }
    if (error.status === 404) {
      return 'La séance ou le client demandé n’existe plus.';
    }
    if (error.status === 409) {
      return 'Cette action est impossible : séance complète, client déjà inscrit ou séance indisponible.';
    }
    return 'L’opération n’a pas pu être effectuée. Réessayez.';
  }

  private verifierSession(): void {
    this.api.profil().subscribe({
      next: (profil) => {
        this.profil.set(profil);
        this.etat.set('tableau');
        this.chargerDonneesGestionnaire();
      },
      error: (error: HttpErrorResponse) => {
        if (error.status === 401) {
          this.etat.set('connexion');
          return;
        }
        this.erreur.set('Impossible de joindre le serveur. Vérifiez que l’API est démarrée.');
        this.etat.set('erreur');
      },
    });
  }
}
