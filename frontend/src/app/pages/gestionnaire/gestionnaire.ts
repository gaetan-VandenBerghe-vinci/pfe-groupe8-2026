import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { AuthService } from '../../services/auth.service';
import { dateLocaleVersIso } from '../calendrier-semaines';
import {
  ClientGestionnaire,
  ClientRetireGestionnaire,
  AbonnementGestionnaire,
  GestionnaireService,
  InscriptionGestionnaire,
  PeriodeFermetureGestionnaire,
  PeriodeStatistiquesGestionnaire,
  ProfilGestionnaire,
  ResultatProlongationAbonnement,
  ResultatFermetureGestionnaire,
  SeanceAnnuleeGestionnaire,
  SeanceGestionnaire,
  StatistiquesGestionnaire,
  StatutAbonnementGestionnaire,
  UniteProlongationAbonnement,
} from '../../services/gestionnaire.service';
import { SelectionSeance } from './selection-seance';
import { LangueService, type MessageTraduisible } from '../../services/langue.service';

type EtatGestionnaire = 'verification' | 'tableau' | 'erreur';
type SectionGestionnaire =
  'apercu' | 'seances' | 'clients' | 'abonnements' | 'statistiques' | 'fermetures';
type ModeInscriptionClient = 'credit' | 'gratuite';
type FiltreStatutAbonnement = 'tous' | StatutAbonnementGestionnaire;
type FiltreClients = 'tous' | 'inactifs';

@Component({
  selector: 'app-gestionnaire',
  imports: [ReactiveFormsModule, RouterLink, SelectionSeance],
  templateUrl: './gestionnaire.html',
})
export class Gestionnaire {
  protected readonly langue = inject(LangueService);
  private readonly api = inject(GestionnaireService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly formBuilder = inject(FormBuilder);
  protected readonly formulairePeriodeFermeture = this.formBuilder.nonNullable.group({
    date_debut: ['', Validators.required],
    date_fin: ['', Validators.required],
    motif: ['', Validators.required],
  });

  protected readonly etat = signal<EtatGestionnaire>('verification');
  protected readonly profil = signal<ProfilGestionnaire | null>(null);
  protected readonly erreur = signal('');
  protected readonly sectionActive = signal<SectionGestionnaire>(this.lireSectionRoute());
  protected readonly chargementGestionnaire = signal(false);
  protected readonly chargementInscriptions = signal(false);
  protected readonly chargementHistoriqueClients = signal(false);
  protected readonly erreurHistoriqueClients = signal('');
  protected readonly operationEnCours = signal(false);
  protected readonly messageSucces = signal<MessageTraduisible | null>(null);
  protected readonly seances = signal<SeanceGestionnaire[]>([]);
  protected readonly seancesAnnulees = signal<SeanceAnnuleeGestionnaire[]>([]);
  protected readonly clients = signal<ClientGestionnaire[]>([]);
  protected readonly abonnements = signal<AbonnementGestionnaire[]>([]);
  protected readonly statistiques = signal<StatistiquesGestionnaire | null>(null);
  protected readonly periodeStatistiques = signal<PeriodeStatistiquesGestionnaire>('90_jours');
  protected readonly chargementAbonnements = signal(false);
  protected readonly chargementStatistiques = signal(false);
  protected readonly erreurAbonnements = signal('');
  protected readonly erreurStatistiques = signal('');
  protected readonly rechercheAbonnement = signal('');
  protected readonly clientAbonnementChoisiId = signal<number | null>(null);
  protected readonly suggestionsAbonnementsOuvertes = signal(false);
  protected readonly filtreStatutAbonnement = signal<FiltreStatutAbonnement>('tous');
  protected readonly filtreActiviteAbonnement = signal('toutes');
  protected readonly filtreClients = signal<FiltreClients>(this.lireFiltreClientsRoute());
  protected readonly periodeClientsInactifs = signal<PeriodeStatistiquesGestionnaire>(
    this.lirePeriodeClientsRoute(),
  );
  protected readonly chargementClients = signal(false);
  protected readonly abonnementEnProlongation = signal<string | null>(null);
  protected readonly prolongationEnCours = signal<string | null>(null);
  protected readonly erreurProlongation = signal('');
  protected readonly messageProlongation = signal<MessageTraduisible | null>(null);
  protected readonly inscriptions = signal<InscriptionGestionnaire[]>([]);
  protected readonly clientsRetires = signal<ClientRetireGestionnaire[]>([]);
  protected readonly seanceSelectionneeId = signal<number | null>(null);
  protected readonly rechercheClient = signal('');
  protected readonly modeInscription = signal<ModeInscriptionClient>('credit');
  protected readonly clientChoisiId = signal<number | null>(null);
  protected readonly suggestionsClientsOuvertes = signal(false);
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
  protected readonly clientEnSuppression = signal<number | null>(null);
  protected readonly suppressionClientEnCours = signal<number | null>(null);
  protected readonly erreurSuppressionClient = signal('');
  protected readonly messageSuppressionClient = signal<MessageTraduisible | null>(null);
  protected readonly erreurFermeture = signal('');
  protected readonly messageFermeture = signal<MessageTraduisible | null>(null);
  protected readonly seanceSelectionnee = computed(
    () => this.seances().find((seance) => seance.seance_id === this.seanceSelectionneeId()) ?? null,
  );
  protected readonly abonnementsActifs = computed(() =>
    this.abonnements().filter((abonnement) => abonnement.statut === 'actif'),
  );
  protected readonly abonnementsPrevus = computed(() =>
    this.abonnements().filter(
      (abonnement) => abonnement.statut === 'en_attente' || abonnement.statut === 'a_venir',
    ),
  );
  protected readonly abonnementsAEcheanceProche = computed(() =>
    this.abonnementsActifs().filter(
      (abonnement) => abonnement.jours_restants >= 0 && abonnement.jours_restants <= 7,
    ),
  );
  protected readonly activitesAbonnements = computed(() =>
    [...new Set(this.abonnements().map((abonnement) => abonnement.activite))].sort((a, b) =>
      a.localeCompare(b, this.langue.localeDate()),
    ),
  );
  protected readonly abonnementsFiltres = computed(() => {
    const clientId = this.clientAbonnementChoisiId();
    const statut = this.filtreStatutAbonnement();
    const activite = this.filtreActiviteAbonnement();
    return this.abonnements().filter(
      (abonnement) =>
        (clientId === null || abonnement.client_id === clientId) &&
        (statut === 'tous' || abonnement.statut === statut) &&
        (activite === 'toutes' || abonnement.activite === activite),
    );
  });
  protected readonly clientsFiltresAbonnements = computed(() => {
    const recherche = this.rechercheAbonnement().trim().toLocaleLowerCase();
    return this.clients().filter(
      (client) =>
        !recherche ||
        client.nom.toLocaleLowerCase().includes(recherche) ||
        client.email.toLocaleLowerCase().includes(recherche),
    );
  });
  protected readonly clientsAffiches = computed(() => {
    if (this.filtreClients() === 'inactifs') {
      return this.clients().filter(
        (client) =>
          client.a_reservation_recente === false && (!client.role || client.role === 'client'),
      );
    }
    return this.clients();
  });
  protected readonly nombreClientsInscrits = computed(
    () => this.clients().filter((client) => !client.role || client.role === 'client').length,
  );
  protected readonly aideRechercheAbonnement = computed(() => {
    const recherche = this.rechercheAbonnement().trim().toLocaleLowerCase();
    if (!recherche) {
      return 'Tous les clients sont proposés. Saisissez un nom ou un e-mail pour filtrer.';
    }

    const clientsParNom = this.clients().filter(
      (client) => client.nom.trim().toLocaleLowerCase() === recherche,
    );
    if (clientsParNom.length > 1) {
      return 'Plusieurs clients portent ce nom. Sélectionnez le bon compte dans la liste.';
    }
    if (this.clientAbonnementChoisiId() !== null) {
      return 'Client sélectionné.';
    }
    return this.clientsFiltresAbonnements().length > 0
      ? 'Sélectionnez un compte dans la liste.'
      : 'Aucun client correspondant.';
  });
  protected readonly clientsDisponibles = computed(() => {
    const idsInscrits = new Set(this.inscriptions().map((inscription) => inscription.client_id));
    return this.clients().filter((client) => !idsInscrits.has(client.client_id));
  });
  protected readonly clientsFiltres = computed(() => {
    const recherche = this.rechercheClient().trim().toLocaleLowerCase();
    return this.clientsDisponibles().filter(
      (client) =>
        !recherche ||
        client.nom.toLocaleLowerCase().includes(recherche) ||
        client.email.toLocaleLowerCase().includes(recherche),
    );
  });
  protected readonly clientSelectionneId = computed(() => {
    const idChoisi = this.clientChoisiId();
    if (idChoisi !== null) {
      return this.clientsDisponibles().some((client) => client.client_id === idChoisi)
        ? idChoisi
        : null;
    }

    const recherche = this.rechercheClient().trim().toLocaleLowerCase();
    if (!recherche) {
      return null;
    }

    const clients = this.clientsDisponibles();
    const parEmail = clients.filter((client) => client.email.toLocaleLowerCase() === recherche);
    if (parEmail.length === 1) {
      return parEmail[0].client_id;
    }

    const parNom = clients.filter((client) => client.nom.trim().toLocaleLowerCase() === recherche);
    return parNom.length === 1 ? parNom[0].client_id : null;
  });
  protected readonly aideRechercheClient = computed(() => {
    const recherche = this.rechercheClient().trim().toLocaleLowerCase();
    if (!recherche) {
      return 'Tous les clients disponibles sont proposés. Saisissez un nom ou un e-mail pour filtrer.';
    }

    const clientsParNom = this.clientsDisponibles().filter(
      (client) => client.nom.trim().toLocaleLowerCase() === recherche,
    );
    if (clientsParNom.length > 1) {
      return 'Plusieurs clients portent ce nom. Sélectionnez le bon compte dans la liste.';
    }
    if (this.clientSelectionneId() !== null) {
      return 'Client sélectionné.';
    }
    return this.clientsFiltres().length > 0
      ? 'Sélectionnez un compte dans la liste.'
      : 'Aucun client correspondant.';
  });

  constructor() {
    this.verifierSession();
    effect(() => {
      const utilisateur = this.auth.user();
      if (
        this.etat() === 'tableau' &&
        (utilisateur?.role !== 'gestionnaire' || utilisateur.id !== this.profil()?.id)
      ) {
        this.profil.set(null);
        void this.router.navigateByUrl(utilisateur ? '/' : '/connexion');
      }
    });
  }

  protected deconnecter(): void {
    this.api.deconnexion().subscribe({
      next: () => {
        this.auth.logout();
      },
      error: () => this.erreur.set('La déconnexion n’a pas pu être confirmée.'),
    });
  }

  protected reessayer(): void {
    this.etat.set('verification');
    this.erreur.set('');
    this.verifierSession();
  }

  protected changerSeance(idSeance: number): void {
    if (this.operationEnCours() || this.seanceSelectionneeId() === idSeance) return;

    this.seanceSelectionneeId.set(idSeance);
    this.rechercheClient.set('');
    this.modeInscription.set('credit');
    this.clientChoisiId.set(null);
    this.suggestionsClientsOuvertes.set(false);
    this.inscriptionEnConfirmation.set(null);
    this.messageSucces.set(null);
    this.inscriptions.set([]);
    this.clientsRetires.set([]);
    this.erreurHistoriqueClients.set('');

    this.chargerInscriptions(idSeance);
    if (this.sectionActive() === 'seances') {
      this.chargerClientsRetires(idSeance);
    }
  }

  protected actualiserInscriptions(): void {
    const idSeance = this.seanceSelectionneeId();
    if (idSeance === null || this.chargementInscriptions()) {
      return;
    }

    this.chargerInscriptions(idSeance);
    this.rafraichirPlacesSeance();
  }

  protected changerRechercheClient(recherche: string): void {
    this.rechercheClient.set(recherche);
    this.clientChoisiId.set(null);
    this.suggestionsClientsOuvertes.set(true);
  }

  protected ouvrirSuggestionsClients(): void {
    this.suggestionsClientsOuvertes.set(true);
  }

  protected fermerSuggestionsClients(event: FocusEvent): void {
    if (
      event.currentTarget instanceof HTMLElement &&
      event.relatedTarget instanceof Node &&
      event.currentTarget.contains(event.relatedTarget)
    ) {
      return;
    }

    this.suggestionsClientsOuvertes.set(false);
  }

  protected selectionnerClient(client: ClientGestionnaire): void {
    this.clientChoisiId.set(client.client_id);
    this.rechercheClient.set(client.nom);
    this.suggestionsClientsOuvertes.set(false);
  }

  protected changerModeInscription(mode: ModeInscriptionClient): void {
    this.modeInscription.set(mode);
  }

  protected ajouterClient(): void {
    const idSeance = this.seanceSelectionneeId();
    const idClient = this.clientSelectionneId();
    if (idSeance === null || idClient === null) {
      return;
    }

    this.enregistrerAjoutClient(idSeance, idClient, this.modeInscription() === 'credit', false);
  }

  protected reinscrireClient(client: ClientRetireGestionnaire): void {
    const idSeance = this.seanceSelectionneeId();
    if (idSeance === null || this.operationEnCours()) {
      return;
    }

    this.enregistrerAjoutClient(
      idSeance,
      client.client_id,
      this.modeInscription() === 'credit',
      true,
    );
  }

  private enregistrerAjoutClient(
    idSeance: number,
    idClient: number,
    utiliserCredit: boolean,
    depuisHistorique: boolean,
  ): void {
    this.operationEnCours.set(true);
    this.erreur.set('');
    this.messageSucces.set(null);
    this.api.ajouterClient(idSeance, idClient, utiliserCredit).subscribe({
      next: (resultat) => {
        this.operationEnCours.set(false);
        this.modeInscription.set('credit');
        if (!depuisHistorique) {
          this.rechercheClient.set('');
          this.clientChoisiId.set(null);
          this.suggestionsClientsOuvertes.set(false);
        }
        this.messageSucces.set(
          resultat.seances_restantes === null
            ? {
                texte: depuisHistorique
                  ? 'Client réinscrit gratuitement (aucun crédit déduit).'
                  : 'Client ajouté gratuitement (aucun crédit déduit).',
              }
            : {
                texte: depuisHistorique
                  ? 'Client réinscrit. Il reste {1} crédit(s) à son abonnement.'
                  : 'Client ajouté. Il reste {1} crédit(s) à son abonnement.',
                parametres: { 1: resultat.seances_restantes },
              },
        );
        this.chargerInscriptions(idSeance);
        if (this.sectionActive() === 'seances') {
          this.chargerClientsRetires(idSeance);
        }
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
    this.messageSucces.set(null);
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
            ? { texte: 'Client retiré de la séance.' }
            : {
                texte: 'Client retiré. Un crédit a été restitué (solde : {1}).',
                parametres: { 1: resultat.seances_restantes },
              },
        );
        this.chargerInscriptions(idSeance);
        if (this.sectionActive() === 'seances') {
          this.chargerClientsRetires(idSeance);
        }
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

  protected dateVersIso(dateLocale: string): string {
    return dateLocaleVersIso(dateLocale) ?? '';
  }

  protected changerDateDepuisCalendrier(champ: 'date_debut' | 'date_fin', dateIso: string): void {
    if (dateIso) {
      this.formulairePeriodeFermeture.controls[champ].setValue(this.formaterDatePeriode(dateIso));
    }
  }

  protected ouvrirCalendrier(calendrier: HTMLInputElement): void {
    if (typeof calendrier.showPicker === 'function') {
      calendrier.showPicker();
      return;
    }

    calendrier.focus();
    calendrier.click();
  }

  protected enregistrerPeriodeFermeture(): void {
    const formulaire = this.formulairePeriodeFermeture;
    if (formulaire.invalid) {
      formulaire.markAllAsTouched();
      this.erreurFermeture.set('Complétez toutes les informations de la période.');
      return;
    }

    const periode = formulaire.getRawValue();
    const dateDebut = dateLocaleVersIso(periode.date_debut);
    const dateFin = dateLocaleVersIso(periode.date_fin);
    if (dateDebut === null || dateFin === null) {
      this.erreurFermeture.set('Saisissez les dates au format JJ/MM/AAAA.');
      return;
    }
    if (dateDebut > dateFin || !periode.motif.trim()) {
      this.erreurFermeture.set(
        'La date de début doit précéder la date de fin et le motif ne peut pas être vide.',
      );
      return;
    }

    this.operationFermetureEnCours.set(true);
    this.erreurFermeture.set('');
    this.messageFermeture.set(null);
    const idPeriode = this.periodeEnModification();
    const requetePeriode = {
      ...periode,
      date_debut: dateDebut,
      date_fin: dateFin,
    };
    const requete =
      idPeriode === null
        ? this.api.creerPeriodeFermeture(requetePeriode)
        : this.api.modifierPeriodeFermeture(idPeriode, requetePeriode);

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
    this.messageFermeture.set(null);
    this.formulairePeriodeFermeture.setValue({
      date_debut: this.formaterDatePeriode(periode.date_debut),
      date_fin: this.formaterDatePeriode(periode.date_fin),
      motif: periode.motif,
    });
  }

  protected annulerModificationPeriode(): void {
    this.periodeEnModification.set(null);
    this.formulairePeriodeFermeture.reset();
    this.erreurFermeture.set('');
    this.messageFermeture.set(null);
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
    this.messageFermeture.set(null);
    this.api.supprimerPeriodeFermeture(idPeriode).subscribe({
      next: () => {
        this.operationFermetureEnCours.set(false);
        this.periodeEnSuppression.set(null);
        this.messageFermeture.set({
          texte:
            'Période supprimée. Les séances déjà annulées ne sont pas réactivées automatiquement.',
        });
        this.chargerDonneesGestionnaire();
      },
      error: (error: HttpErrorResponse) => {
        this.operationFermetureEnCours.set(false);
        this.erreurFermeture.set(this.messageErreurFermeture(error));
      },
    });
  }

  protected formaterDatePeriode(date: string): string {
    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
    if (iso) {
      return `${iso[3]}/${iso[2]}/${iso[1]}`;
    }

    const locale = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(date);
    if (locale) {
      return `${locale[1].padStart(2, '0')}/${locale[2].padStart(2, '0')}/${locale[3]}`;
    }
    return date;
  }

  protected changerRechercheAbonnement(recherche: string): void {
    this.rechercheAbonnement.set(recherche);
    this.clientAbonnementChoisiId.set(null);
    this.suggestionsAbonnementsOuvertes.set(true);
  }

  protected ouvrirSuggestionsAbonnements(): void {
    this.suggestionsAbonnementsOuvertes.set(true);
  }

  protected fermerSuggestionsAbonnements(event: FocusEvent): void {
    if (
      event.currentTarget instanceof HTMLElement &&
      event.relatedTarget instanceof Node &&
      event.currentTarget.contains(event.relatedTarget)
    ) {
      return;
    }

    this.suggestionsAbonnementsOuvertes.set(false);
  }

  protected selectionnerClientAbonnement(client: ClientGestionnaire): void {
    this.clientAbonnementChoisiId.set(client.client_id);
    this.rechercheAbonnement.set(client.nom);
    this.suggestionsAbonnementsOuvertes.set(false);
  }

  protected filtrerClients(filtre: string): void {
    this.filtreClients.set(filtre === 'inactifs' ? 'inactifs' : 'tous');
  }

  protected changerPeriodeClientsInactifs(periode: string): void {
    this.periodeClientsInactifs.set(this.parserPeriodeStatistiques(periode));
    this.chargerClients();
  }

  protected demanderSuppressionClient(idClient: number): void {
    this.clientEnSuppression.set(idClient);
    this.erreurSuppressionClient.set('');
    this.messageSuppressionClient.set(null);
  }

  protected annulerSuppressionClient(): void {
    this.clientEnSuppression.set(null);
  }

  protected supprimerClient(idClient: number): void {
    this.suppressionClientEnCours.set(idClient);
    this.erreurSuppressionClient.set('');
    this.messageSuppressionClient.set(null);
    this.api.supprimerClient(idClient).subscribe({
      next: (resultat) => {
        this.suppressionClientEnCours.set(null);
        this.clientEnSuppression.set(null);
        this.clients.update((liste) => liste.filter((client) => client.client_id !== idClient));
        if (this.clientChoisiId() === idClient) {
          this.clientChoisiId.set(null);
        }
        if (this.clientAbonnementChoisiId() === idClient) {
          this.clientAbonnementChoisiId.set(null);
        }
        this.messageSuppressionClient.set(
          resultat.reservations_annulees > 0
            ? {
                texte: 'Compte client supprimé et anonymisé ({1} réservation(s) annulée(s)).',
                parametres: { 1: resultat.reservations_annulees },
              }
            : { texte: 'Compte client supprimé et anonymisé.' },
        );
      },
      error: (error: HttpErrorResponse) => {
        this.suppressionClientEnCours.set(null);
        if (error.status === 401) {
          this.auth.logout();
          return;
        }
        this.erreurSuppressionClient.set(
          error.status === 409
            ? 'Ce compte ne peut pas être supprimé depuis cet espace.'
            : 'Impossible de supprimer ce compte client.',
        );
      },
    });
  }

  protected filtrerAbonnementsParActivite(activite: string): void {
    this.filtreActiviteAbonnement.set(activite);
  }

  protected reessayerAbonnements(): void {
    this.chargerAbonnements();
  }

  protected filtrerAbonnementsParStatut(statut: string): void {
    switch (statut) {
      case 'tous':
      case 'actif':
      case 'a_venir':
      case 'epuise':
      case 'expire':
      case 'suspendu':
      case 'en_attente':
      case 'annule':
        this.filtreStatutAbonnement.set(statut);
        break;
      default:
        this.filtreStatutAbonnement.set('tous');
    }
  }

  protected libelleStatutAbonnement(statut: StatutAbonnementGestionnaire): string {
    switch (statut) {
      case 'actif':
        return 'Actif';
      case 'a_venir':
        return 'À venir';
      case 'epuise':
        return 'Épuisé';
      case 'expire':
        return 'Expiré';
      case 'suspendu':
        return 'Suspendu';
      case 'en_attente':
        return 'En attente';
      case 'annule':
        return 'Annulé';
    }
  }

  protected cleAbonnement(abonnement: AbonnementGestionnaire): string {
    return `${abonnement.source}-${abonnement.abonnement_id}`;
  }

  protected peutProlongerAbonnement(abonnement: AbonnementGestionnaire): boolean {
    return (
      abonnement.seances_restantes > 0 && ['actif', 'a_venir', 'expire'].includes(abonnement.statut)
    );
  }

  protected limiteProlongation(unite: string): number {
    switch (unite) {
      case 'jours':
        return 3650;
      case 'mois':
        return 120;
      case 'annees':
        return 10;
      default:
        return 0;
    }
  }

  protected ouvrirProlongation(abonnement: AbonnementGestionnaire): void {
    this.abonnementEnProlongation.set(this.cleAbonnement(abonnement));
    this.erreurProlongation.set('');
    this.messageProlongation.set(null);
  }

  protected fermerProlongation(): void {
    this.abonnementEnProlongation.set(null);
    this.erreurProlongation.set('');
  }

  protected prolongerAbonnement(
    abonnement: AbonnementGestionnaire,
    quantiteSaisie: string,
    uniteSaisie: string,
  ): void {
    const quantite = Number(quantiteSaisie);
    const limite = this.limiteProlongation(uniteSaisie);
    if (!Number.isSafeInteger(quantite) || quantite < 1 || quantite > limite) {
      this.erreurProlongation.set(
        'Saisissez une durée entière valide : 1 à 3650 jours, 1 à 120 mois ou 1 à 10 ans.',
      );
      return;
    }

    let unite: UniteProlongationAbonnement;
    switch (uniteSaisie) {
      case 'jours':
      case 'mois':
      case 'annees':
        unite = uniteSaisie;
        break;
      default:
        this.erreurProlongation.set('Choisissez une unité de durée valide.');
        return;
    }

    const cle = this.cleAbonnement(abonnement);
    this.prolongationEnCours.set(cle);
    this.erreurProlongation.set('');
    this.messageProlongation.set(null);
    this.api
      .prolongerAbonnement(abonnement.source, abonnement.abonnement_id, quantite, unite)
      .subscribe({
        next: (resultat) => this.prolongationEnregistree(abonnement, cle, resultat),
        error: (error: HttpErrorResponse) => {
          this.prolongationEnCours.set(null);
          this.erreurProlongation.set(this.messageErreurProlongation(error));
        },
      });
  }

  private chargerDonneesGestionnaire(): void {
    this.chargementGestionnaire.set(true);
    this.erreur.set('');
    this.chargerPeriodesFermeture();
    if (this.sectionActive() === 'seances') {
      this.chargerHistoriqueSeances();
    }
    if (this.sectionActive() === 'apercu' || this.sectionActive() === 'abonnements') {
      this.chargerAbonnements();
    }
    if (this.sectionActive() === 'statistiques') {
      this.chargerStatistiques();
    }
    forkJoin({
      seances: this.api.listerSeances(),
      clients: this.api.listerClients(this.periodeClientsInactifs()),
    }).subscribe({
      next: ({ seances, clients }) => {
        this.seances.set(seances);
        this.clients.set(clients);
        this.chargementGestionnaire.set(false);
        const premiereSeance = seances[0];
        this.seanceSelectionneeId.set(premiereSeance?.seance_id ?? null);
        if (premiereSeance) {
          this.chargerInscriptions(premiereSeance.seance_id);
          if (this.sectionActive() === 'seances') {
            this.chargerClientsRetires(premiereSeance.seance_id);
          }
        } else {
          this.inscriptions.set([]);
          this.clientsRetires.set([]);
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

  private chargerClients(): void {
    this.chargementClients.set(true);
    this.api.listerClients(this.periodeClientsInactifs()).subscribe({
      next: (clients) => {
        this.clients.set(clients);
        this.chargementClients.set(false);
      },
      error: (error: HttpErrorResponse) => {
        this.chargementClients.set(false);
        if (error.status === 401) {
          this.auth.logout();
          return;
        }
        this.erreur.set('Impossible de charger les séances et les clients. Réessayez.');
      },
    });
  }

  private lireFiltreClientsRoute(): FiltreClients {
    return this.route.snapshot.queryParamMap.get('filtre') === 'inactifs' ? 'inactifs' : 'tous';
  }

  private lirePeriodeClientsRoute(): PeriodeStatistiquesGestionnaire {
    return this.parserPeriodeStatistiques(this.route.snapshot.queryParamMap.get('periode'));
  }

  private parserPeriodeStatistiques(periode: string | null): PeriodeStatistiquesGestionnaire {
    switch (periode) {
      case 'aujourd_hui':
      case 'semaine':
      case 'mois':
      case '90_jours':
      case 'an':
        return periode;
      default:
        return '90_jours';
    }
  }

  private lireSectionRoute(): SectionGestionnaire {
    const chemin = this.route.snapshot.url[0]?.path;
    if (
      chemin === 'seances' ||
      chemin === 'clients' ||
      chemin === 'abonnements' ||
      chemin === 'statistiques' ||
      chemin === 'fermetures'
    ) {
      return chemin;
    }
    return 'apercu';
  }

  protected reessayerStatistiques(): void {
    this.chargerStatistiques();
  }

  protected changerPeriodeStatistiques(periode: string): void {
    this.periodeStatistiques.set(this.parserPeriodeStatistiques(periode));
    this.chargerStatistiques();
  }

  protected libellePeriodeStatistiques(): string {
    switch (this.periodeStatistiques()) {
      case 'aujourd_hui':
        return 'Aujourd’hui';
      case 'semaine':
        return '1 semaine';
      case 'mois':
        return '1 mois';
      case 'an':
        return '1 an';
      case '90_jours':
      default:
        return '90 derniers jours';
    }
  }

  protected formaterDateStatistiques(dateIso: string): string {
    const [annee, mois, jour] = dateIso.split('-');
    return `${jour}/${mois}/${annee}`;
  }

  protected formaterPourcentage(valeur: number): string {
    return `${new Intl.NumberFormat(this.langue.localeDate(), {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(valeur)} %`;
  }

  private chargerStatistiques(): void {
    this.chargementStatistiques.set(true);
    this.erreurStatistiques.set('');
    this.api.listerStatistiques(this.periodeStatistiques()).subscribe({
      next: (statistiques) => {
        this.statistiques.set(statistiques);
        this.chargementStatistiques.set(false);
      },
      error: (error: HttpErrorResponse) => {
        this.chargementStatistiques.set(false);
        this.erreurStatistiques.set(
          error.status === 401
            ? 'Votre session gestionnaire a expiré. Reconnectez-vous.'
            : 'Impossible de charger les statistiques. Vérifiez le backend et réessayez.',
        );
      },
    });
  }

  private chargerAbonnements(): void {
    this.chargementAbonnements.set(true);
    this.erreurAbonnements.set('');
    this.api.listerAbonnements().subscribe({
      next: (abonnements) => {
        this.abonnements.set(abonnements);
        this.chargementAbonnements.set(false);
      },
      error: (error: HttpErrorResponse) => {
        this.chargementAbonnements.set(false);
        this.erreurAbonnements.set(
          error.status === 401
            ? 'Votre session gestionnaire a expiré. Reconnectez-vous.'
            : 'Impossible de charger les abonnements. Réessayez.',
        );
      },
    });
  }

  private prolongationEnregistree(
    abonnement: AbonnementGestionnaire,
    cle: string,
    resultat: ResultatProlongationAbonnement,
  ): void {
    this.abonnements.update((abonnements) =>
      abonnements
        .map((item) =>
          this.cleAbonnement(item) === cle
            ? {
                ...item,
                date_fin: resultat.date_fin,
                statut: resultat.statut,
                jours_restants: resultat.jours_restants,
              }
            : item,
        )
        .sort(
          (a, b) =>
            a.date_fin.localeCompare(b.date_fin) ||
            a.nom.localeCompare(b.nom, 'fr') ||
            a.source.localeCompare(b.source),
        ),
    );
    this.prolongationEnCours.set(null);
    this.abonnementEnProlongation.set(null);
    this.messageProlongation.set({
      texte: '{1} · {2} : abonnement prolongé jusqu’au {3}.',
      parametres: {
        1: abonnement.nom,
        2: abonnement.activite,
        3: this.formaterDatePeriode(resultat.date_fin),
      },
    });
  }

  private messageErreurProlongation(error: HttpErrorResponse): string {
    if (error.status === 401) {
      return 'Votre session gestionnaire a expiré. Reconnectez-vous.';
    }
    if (error.status === 400) {
      return 'La durée saisie est invalide ou dépasse la limite autorisée.';
    }
    if (error.status === 404) {
      return 'Cet abonnement n’existe plus. Actualisez la page.';
    }
    if (error.status === 409) {
      return 'Cet abonnement ne peut pas être prolongé : vérifiez qu’il reste des crédits et qu’il n’est ni suspendu ni annulé.';
    }
    return 'La prolongation de l’abonnement a échoué. Réessayez.';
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
        if (this.seanceSelectionneeId() === idSeance) {
          this.chargementInscriptions.set(false);
          this.erreur.set('Impossible de charger les clients inscrits à cette séance.');
        }
      },
    });
  }

  private chargerClientsRetires(idSeance: number): void {
    this.chargementHistoriqueClients.set(true);
    this.erreurHistoriqueClients.set('');
    this.api.listerClientsRetires(idSeance).subscribe({
      next: (clients) => {
        if (this.seanceSelectionneeId() === idSeance) {
          this.clientsRetires.set(clients);
          this.chargementHistoriqueClients.set(false);
        }
      },
      error: (error: HttpErrorResponse) => {
        if (this.seanceSelectionneeId() === idSeance) {
          this.chargementHistoriqueClients.set(false);
          this.erreurHistoriqueClients.set(
            error.status === 401
              ? 'Votre session gestionnaire a expiré. Reconnectez-vous.'
              : 'Impossible de charger l’historique des clients retirés.',
          );
        }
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
    if (error.status === 422) {
      return 'Ce client n’a pas de crédit valide pour cette séance. Choisissez l’inscription gratuite ou vérifiez son abonnement.';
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
    this.messageFermeture.set({
      texte:
        'Période enregistrée : {1} séance(s) annulée(s), {2} inscription(s) annulée(s) et {3} crédit(s) restitué(s).',
      parametres: {
        1: resultat.seances_annulees,
        2: resultat.inscriptions_annulees,
        3: resultat.credits_restitues,
      },
    });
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
        if (profil.role !== 'gestionnaire' || profil.id !== this.auth.user()?.id) {
          this.auth.logout();
          void this.router.navigateByUrl('/');
          return;
        }

        this.ouvrirTableau(profil);
      },
      error: (error: HttpErrorResponse) => {
        if (error.status === 401) {
          this.auth.logout();
          void this.router.navigate(['/connexion'], {
            queryParams: { returnUrl: this.router.url },
          });
          return;
        }
        this.erreur.set('Impossible de joindre le serveur. Vérifiez que l’API est démarrée.');
        this.etat.set('erreur');
      },
    });
  }

  private ouvrirTableau(profil: ProfilGestionnaire): void {
    this.profil.set(profil);
    this.etat.set('tableau');
    this.chargerDonneesGestionnaire();
  }
}
