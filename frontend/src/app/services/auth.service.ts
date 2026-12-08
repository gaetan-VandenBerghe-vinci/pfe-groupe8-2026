import { HttpClient } from '@angular/common/http';
import { computed, DestroyRef, inject, Injectable, PLATFORM_ID, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { map, Observable, switchMap } from 'rxjs';
import { AuthResponse, AuthUser, LoginRequest, RegisterRequest } from '../models/auth.model';
import { API_BASE_URL } from './api-url';
import { GestionnaireService } from './gestionnaire.service';

const STORAGE_KEY = 'kineline.auth-session';

interface StoredSession {
  access_token: string;
  expires_at: number;
  user: AuthUser;
}

export class SessionStorageError extends Error {
  constructor() {
    super('Could not persist the authentication session.');
    this.name = 'SessionStorageError';
  }
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly gestionnaire = inject(GestionnaireService);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly sessionState = signal<StoredSession | null>(this.readStoredSession());
  private expirationTimer: number | null = null;

  readonly session = this.sessionState.asReadonly();
  readonly user = computed(() => this.sessionState()?.user ?? null);
  readonly accessToken = computed(() => this.sessionState()?.access_token ?? null);
  readonly isAuthenticated = computed(() => this.sessionState() !== null);

  constructor() {
    this.scheduleExpiration();
    if (this.isBrowser) {
      window.addEventListener('storage', this.synchroniserSession);
      inject(DestroyRef).onDestroy(() => {
        window.removeEventListener('storage', this.synchroniserSession);
        if (this.expirationTimer !== null) window.clearTimeout(this.expirationTimer);
      });
    }
  }

  register(request: RegisterRequest): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>(`${API_BASE_URL}/auth/register`, request)
      .pipe(switchMap((response) => this.fermerSessionGestionnaire(response)));
  }

  login(request: LoginRequest): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>(`${API_BASE_URL}/auth/login`, request)
      .pipe(switchMap((response) => this.fermerSessionGestionnaire(response)));
  }

  storeSession(response: AuthResponse): void {
    const session: StoredSession = {
      access_token: response.access_token,
      expires_at: Date.now() + response.expires_in * 1000,
      user: response.user,
    };

    if (!Number.isFinite(session.expires_at) || response.expires_in <= 0) {
      throw new Error('Le serveur a renvoyé une durée de session invalide.');
    }

    if (this.isBrowser) {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
      } catch {
        throw new SessionStorageError();
      }
    }

    this.sessionState.set(session);
    this.scheduleExpiration();
  }

  logout(): void {
    if (this.expirationTimer !== null) {
      window.clearTimeout(this.expirationTimer);
      this.expirationTimer = null;
    }

    if (this.isBrowser) {
      localStorage.removeItem(STORAGE_KEY);
    }

    this.sessionState.set(null);
  }

  private fermerSessionGestionnaire(response: AuthResponse): Observable<AuthResponse> {
    return this.gestionnaire.deconnexion().pipe(map(() => response));
  }

  private readonly synchroniserSession = (event: StorageEvent): void => {
    if (event.storageArea === localStorage && (event.key === STORAGE_KEY || event.key === null)) {
      this.sessionState.set(this.readStoredSession());
      this.scheduleExpiration();
    }
  };

  private readStoredSession(): StoredSession | null {
    if (!this.isBrowser) {
      return null;
    }

    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) {
      return null;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(stored);
    } catch {
      localStorage.removeItem(STORAGE_KEY);
      return null;
    }

    if (!isStoredSession(parsed) || parsed.expires_at <= Date.now()) {
      localStorage.removeItem(STORAGE_KEY);
      return null;
    }

    return parsed;
  }

  private scheduleExpiration(): void {
    if (!this.isBrowser) {
      return;
    }

    if (this.expirationTimer !== null) {
      window.clearTimeout(this.expirationTimer);
      this.expirationTimer = null;
    }

    const session = this.sessionState();
    if (session) {
      this.expirationTimer = window.setTimeout(
        () => this.logout(),
        Math.max(0, session.expires_at - Date.now()),
      );
    }
  }
}

function isStoredSession(value: unknown): value is StoredSession {
  if (typeof value !== 'object' || value === null) {
    return false;
  }

  if (!('access_token' in value) || !('expires_at' in value) || !('user' in value)) {
    return false;
  }

  const user = value.user;
  return (
    typeof value.access_token === 'string' &&
    typeof value.expires_at === 'number' &&
    typeof user === 'object' &&
    user !== null &&
    'id' in user &&
    typeof user.id === 'number' &&
    'name' in user &&
    typeof user.name === 'string' &&
    (!('prenom' in user) || typeof user.prenom === 'string' || user.prenom === null) &&
    (!('nom' in user) || typeof user.nom === 'string') &&
    (!('date_naissance' in user) ||
      typeof user.date_naissance === 'string' ||
      user.date_naissance === null) &&
    'email' in user &&
    typeof user.email === 'string' &&
    'role' in user &&
    (user.role === 'client' || user.role === 'etudiant' || user.role === 'gestionnaire')
  );
}
