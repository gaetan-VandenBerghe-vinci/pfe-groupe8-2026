import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import {
  ClientGestionnaire,
  GestionnaireService,
  InscriptionGestionnaire,
  PeriodeFermetureGestionnaire,
  ProfilGestionnaire,
  ResultatFermetureGestionnaire,
  SeanceAnnuleeGestionnaire,
  SeanceGestionnaire,
} from '../../services/gestionnaire.service';

type EtatGestionnaire = 'verification' | 'connexion' | 'tableau' | 'erreur';
type SectionGestionnaire = 'apercu' | 'seances' | 'clients' | 'fermetures';

@Component({
  selector: 'app-gestionnaire',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './gestionnaire.html',
})
export class Gestionnaire {
  private readonly api = inject(GestionnaireService);
  private readonly route = inject(ActivatedRoute);
  private readonly formBuilder = inject(FormBuilder);
  private readonly formulaire = this.formBuilder.nonNullable.group({
    email: ['gestionnaire@kineline.test', [Validators.required, Validators.email]],
    mot_de_passe: ['', Validators.required],
  });
  protected readonly formulairePeriodeFermeture = this.formBuilder.nonNullable.group({
    date_debut: ['', Validators.required],
    date_fin: ['', Validators.required],
    motif: ['', Validators.required],
  });

  protected readonly etat = signal<EtatGestionnaire>('verification');
  protected readonly profil = signal<ProfilGestionnaire | null>(null);
  protected readonly erreur = signal('');
  protected readonly sectionActive = signal<SectionGestionnaire>(this.lireSectionRoute());
  protected readonly connexionEnCours = signal(false);
  protected readonly chargementGestionnaire = signal(false);
  protected readonly chargementInscriptions = signal(false);
  protected readonly operationEnCours = signal(false);
  protected readonly messageSucces = signal('');
  protected readonly seances = signal<SeanceGestionnaire[]>([]);
  protected readonly seancesAnnulees = signal<SeanceAnnuleeGestionnaire[]>([]);
  protected readonly clients = signal<ClientGestionnaire[]>([]);
  protected readonly inscriptions = signal<InscriptionGestionnaire[]>([]);
  protected readonly seanceSelectionneeId = signal<number | null>(null);
  protected readonly clientSelectionneId = signal<number | null>(null);
  protected readonly inscriptionEnConfirmation = signal<number | null>(null);
  protected readonly chargementHistorique = signal(false);
  protected readonly operationReactivationId = signal<number | null>(null);
  protected readonly erreurHistorique = signal('');
  protected readonly messageHistorique = signal('');
  protected readonly periodesFermeture = signal<PeriodeFermetureGestionnaire[]>([]);
  protected readonly chargementFermetures = signal(false);
  protected readonly operationFermetureEnCours = signal(false);
  protected readonly periodeEnModification = signal<number | null>(null);
  protected readonly periodeEnSuppression = signal<number | null>(null);
  protected readonly erreurFermeture = signal('');
  protected readonly messageFermeture = signal('');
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

  protected reactiverSeance(seance: SeanceAnnuleeGestionnaire): void {
    if (seance.motif_blocage_reactivation !== null || this.operationReactivationId() !== null) {
      return;
    }

    this.operationReactivationId.set(seance.seance_id);
    this.erreurHistorique.set('');
    this.messageHistorique.set('');
    this.api.reactiverSeance(seance.seance_id).subscribe({
      next: () => {
        this.operationReactivationId.set(null);
        this.messageHistorique.set(
          'Séance réactivée. Les inscriptions annulées ne sont pas restaurées ; vous pouvez inscrire à nouveau les clients.',
        );
        this.chargerDonneesGestionnaire();
      },
      error: (error: HttpErrorResponse) => {
        this.operationReactivationId.set(null);
        if (error.status === 409) {
          this.chargerHistoriqueSeances();
        }
        this.erreurHistorique.set(this.messageErreurReactivation(error));
      },
    });
  }

  protected enregistrerPeriodeFermeture(): void {
    const formulaire = this.formulairePeriodeFermeture;
    if (formulaire.invalid) {
      formulaire.markAllAsTouched();
      this.erreurFermeture.set('Complétez toutes les informations de la période.');
      return;
    }

    const periode = formulaire.getRawValue();
    if (periode.date_debut > periode.date_fin || !periode.motif.trim()) {
      this.erreurFermeture.set(
        'La date de début doit précéder la date de fin et le motif ne peut pas être vide.',
      );
      return;
    }

    this.operationFermetureEnCours.set(true);
    this.erreurFermeture.set('');
    this.messageFermeture.set('');
    const idPeriode = this.periodeEnModification();
    const requete =
      idPeriode === null
        ? this.api.creerPeriodeFermeture(periode)
        : this.api.modifierPeriodeFermeture(idPeriode, periode);

    requete.subscribe({
      next: (resultat) => this.fermetureEnregistree(resultat),
      error: (error: HttpErrorResponse) => {
        this.operationFermetureEnCours.set(false);
        this.erreurFermeture.set(this.messageErreurFermeture(error));
      },
    });
  }

  protected modifierPeriodeFermeture(periode: PeriodeFermetureGestionnaire): void {
    this.periodeEnModification.set(periode.periode_fermeture_id);
    this.periodeEnSuppression.set(null);
    this.erreurFermeture.set('');
    this.messageFermeture.set('');
    this.formulairePeriodeFermeture.setValue({
      date_debut: periode.date_debut,
      date_fin: periode.date_fin,
      motif: periode.motif,
    });
  }

  protected annulerModificationPeriode(): void {
    this.periodeEnModification.set(null);
    this.formulairePeriodeFermeture.reset();
    this.erreurFermeture.set('');
    this.messageFermeture.set('');
  }

  protected demanderSuppressionPeriode(idPeriode: number): void {
    this.periodeEnSuppression.set(idPeriode);
    this.periodeEnModification.set(null);
    this.formulairePeriodeFermeture.reset();
    this.erreurFermeture.set('');
  }

  protected annulerSuppressionPeriode(): void {
    this.periodeEnSuppression.set(null);
  }

  protected supprimerPeriodeFermeture(idPeriode: number): void {
    this.operationFermetureEnCours.set(true);
    this.erreurFermeture.set('');
    this.messageFermeture.set('');
    this.api.supprimerPeriodeFermeture(idPeriode).subscribe({
      next: () => {
        this.operationFermetureEnCours.set(false);
        this.periodeEnSuppression.set(null);
        this.messageFermeture.set(
          'Période supprimée. Les séances déjà annulées ne sont pas réactivées automatiquement.',
        );
        this.chargerDonneesGestionnaire();
      },
      error: (error: HttpErrorResponse) => {
        this.operationFermetureEnCours.set(false);
        this.erreurFermeture.set(this.messageErreurFermeture(error));
      },
    });
  }

  protected formaterDatePeriode(date: string): string {
    const [annee, mois, jour] = date.split('-');
    return annee && mois && jour ? `${jour}/${mois}/${annee}` : date;
  }

  protected get formulaireConnexion() {
    return this.formulaire;
  }

  private chargerDonneesGestionnaire(): void {
    this.chargementGestionnaire.set(true);
    this.erreur.set('');
    this.chargerPeriodesFermeture();
    if (this.sectionActive() === 'seances') {
      this.chargerHistoriqueSeances();
    }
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

  private chargerHistoriqueSeances(): void {
    this.chargementHistorique.set(true);
    this.erreurHistorique.set('');
    this.api.listerSeancesAnnulees().subscribe({
      next: (seances) => {
        this.seancesAnnulees.set(seances);
        this.chargementHistorique.set(false);
      },
      error: (error: HttpErrorResponse) => {
        this.chargementHistorique.set(false);
        this.erreurHistorique.set(this.messageErreurHistorique(error));
      },
    });
  }

  private lireSectionRoute(): SectionGestionnaire {
    const chemin = this.route.snapshot.url[0]?.path;
    if (chemin === 'seances' || chemin === 'clients' || chemin === 'fermetures') {
      return chemin;
    }
    return 'apercu';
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

  private chargerPeriodesFermeture(): void {
    this.chargementFermetures.set(true);
    this.api.listerPeriodesFermeture().subscribe({
      next: (periodes) => {
        this.periodesFermeture.set(periodes);
        this.chargementFermetures.set(false);
      },
      error: (error: HttpErrorResponse) => {
        this.chargementFermetures.set(false);
        this.erreurFermeture.set(this.messageErreurChargementFermetures(error));
      },
    });
  }

  private messageErreurChargementFermetures(error: HttpErrorResponse): string {
    if (error.status === 404) {
      return 'La route des périodes de fermeture est introuvable. Redémarrez le backend puis actualisez la page.';
    }
    return this.messageErreurFermeture(error);
  }

  private messageErreurHistorique(error: HttpErrorResponse): string {
    if (error.status === 401) {
      return 'Votre session gestionnaire a expiré. Reconnectez-vous.';
    }
    if (error.status === 404) {
      return 'L’historique des séances annulées est indisponible sur ce backend.';
    }
    return 'Impossible de charger l’historique des séances annulées.';
  }

  private messageErreurReactivation(error: HttpErrorResponse): string {
    if (error.status === 401) {
      return 'Votre session gestionnaire a expiré. Reconnectez-vous.';
    }
    if (error.status === 404) {
      return 'Cette séance annulée n’existe plus.';
    }
    if (error.status === 409) {
      return 'Cette séance est passée ou une période de fermeture couvre sa date. Elle ne peut pas être réactivée.';
    }
    return 'La séance n’a pas pu être réactivée. Réessayez.';
  }

  private fermetureEnregistree(resultat: ResultatFermetureGestionnaire): void {
    this.operationFermetureEnCours.set(false);
    this.periodeEnModification.set(null);
    this.formulairePeriodeFermeture.reset();
    this.messageFermeture.set(
      `Période enregistrée : ${resultat.seances_annulees} séance(s) annulée(s), ` +
        `${resultat.inscriptions_annulees} inscription(s) annulée(s) et ` +
        `${resultat.credits_restitues} crédit(s) restitué(s).`,
    );
    this.chargerDonneesGestionnaire();
  }

  private messageErreurFermeture(error: HttpErrorResponse): string {
    if (error.status === 401) {
      return 'Votre session gestionnaire a expiré. Reconnectez-vous.';
    }
    if (error.status === 400) {
      return 'Vérifiez les dates et le motif de la période.';
    }
    if (error.status === 404) {
      return 'Cette période n’existe plus. Actualisez la liste.';
    }
    return 'La gestion de cette période a échoué. Réessayez.';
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
