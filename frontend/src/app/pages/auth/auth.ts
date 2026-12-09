import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import {
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { finalize } from 'rxjs';
import { ApiError, AuthResponse } from '../../models/auth.model';
import { AuthService, SessionStorageError } from '../../services/auth.service';
import { LangueService } from '../../services/langue.service';

type AuthMode = 'login' | 'register';

@Component({
  selector: 'app-auth',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './auth.html',
  styleUrl: './auth.scss',
})
export class Auth {
  protected readonly langue = inject(LangueService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly mode = signal<AuthMode>('login');
  protected readonly loading = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly dateAujourdhui = formatDateAujourdhui();

  protected readonly loginForm = new FormGroup({
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.email, Validators.maxLength(254)],
    }),
    password: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });

  protected readonly registerForm = new FormGroup(
    {
      prenom: new FormControl('', {
        nonNullable: true,
        validators: [Validators.required, Validators.maxLength(100)],
      }),
      nom: new FormControl('', {
        nonNullable: true,
        validators: [Validators.required, Validators.maxLength(100)],
      }),
      date_naissance: new FormControl('', {
        nonNullable: true,
        validators: [Validators.required, dateNaissanceValide],
      }),
      email: new FormControl('', {
        nonNullable: true,
        validators: [Validators.required, Validators.email, Validators.maxLength(254)],
      }),
      password: new FormControl('', {
        nonNullable: true,
        validators: [Validators.required, Validators.minLength(8), Validators.maxLength(128)],
      }),
      confirmPassword: new FormControl('', {
        nonNullable: true,
        validators: [Validators.required],
      }),
    },
    { validators: samePasswords },
  );

  protected texteErreur(message: string): string {
    const texte = this.langue.t(message);
    return this.langue.langue() === 'nl' && texte === message
      ? this.langue.t('Impossible de traiter la demande. Vérifiez vos informations et réessayez.')
      : texte;
  }

  protected setMode(mode: AuthMode): void {
    this.mode.set(mode);
    this.errorMessage.set(null);
  }

  protected submitLogin(): void {
    if (this.loginForm.invalid) {
      this.loginForm.markAllAsTouched();
      return;
    }

    this.loading.set(true);
    this.errorMessage.set(null);
    this.auth
      .login(this.loginForm.getRawValue())
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: (response) => this.onAuthenticated(response),
        error: (error: unknown) => this.errorMessage.set(readErrorMessage(error)),
      });
  }

  protected submitRegister(): void {
    if (this.registerForm.invalid) {
      this.registerForm.markAllAsTouched();
      return;
    }

    const { prenom, nom, date_naissance, email, password } = this.registerForm.getRawValue();
    this.loading.set(true);
    this.errorMessage.set(null);
    this.auth
      .register({ prenom: prenom.trim(), nom: nom.trim(), date_naissance, email, password })
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: (response) => this.onAuthenticated(response),
        error: (error: unknown) => this.errorMessage.set(readErrorMessage(error)),
      });
  }

  private onAuthenticated(response: AuthResponse): void {
    try {
      this.auth.storeSession(response);
      const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
      const destination =
        returnUrl ??
        (response.user.role === 'gestionnaire'
          ? '/gestionnaire'
          : response.user.role === 'etudiant'
            ? '/etudiant'
            : '/');
      void this.router.navigateByUrl(this.urlRetourSecurisee(destination));
    } catch (error: unknown) {
      if (!(error instanceof SessionStorageError)) {
        throw error;
      }

      this.errorMessage.set('La session ne peut pas être enregistrée dans ce navigateur.');
    }
  }

  private urlRetourSecurisee(returnUrl: string | null): string {
    if (
      returnUrl &&
      returnUrl.startsWith('/') &&
      !returnUrl.startsWith('//') &&
      !returnUrl.includes('\\')
    ) {
      return returnUrl;
    }
    return '/';
  }
}

const samePasswords: ValidatorFn = (control: AbstractControl): ValidationErrors | null => {
  const password = control.get('password')?.value;
  const confirmation = control.get('confirmPassword')?.value;

  return !confirmation || password === confirmation ? null : { passwordMismatch: true };
};

const dateNaissanceValide: ValidatorFn = (control: AbstractControl): ValidationErrors | null => {
  const value: unknown = control.value;
  if (typeof value !== 'string' || value === '') {
    return null;
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return { invalidDate: true };
  }

  const [year, month, day] = value.split('-').map(Number);
  const parsedDate = new Date(Date.UTC(year, month - 1, day));
  if (parsedDate.toISOString().slice(0, 10) !== value) {
    return { invalidDate: true };
  }

  return value <= formatDateAujourdhui() ? null : { futureDate: true };
};

function formatDateAujourdhui(): string {
  const today = new Date();
  const year = today.getFullYear();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function readErrorMessage(error: unknown): string {
  if (!(error instanceof HttpErrorResponse)) {
    return 'Une erreur inattendue est survenue. Réessayez.';
  }

  const body: unknown = error.error;
  if (typeof body === 'object' && body !== null && 'error' in body) {
    const apiError = body as Partial<ApiError>;
    if (typeof apiError.error === 'string') {
      return apiError.error;
    }
  }

  if (error.status === 0) {
    return 'Le serveur est indisponible. Vérifiez votre connexion et réessayez.';
  }

  return 'Impossible de traiter la demande. Vérifiez vos informations et réessayez.';
}
