import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ProfilGestionnaire, GestionnaireService } from '../../services/gestionnaire.service';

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

  protected get formulaireConnexion() {
    return this.formulaire;
  }

  private verifierSession(): void {
    this.api.profil().subscribe({
      next: (profil) => {
        this.profil.set(profil);
        this.etat.set('tableau');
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
