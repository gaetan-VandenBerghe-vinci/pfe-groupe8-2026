export type UserRole = 'client' | 'etudiant' | 'gestionnaire';

export interface AuthUser {
  id: number;
  name: string;
  prenom?: string | null;
  nom?: string;
  date_naissance?: string | null;
  email: string;
  role: UserRole;
}

export interface AuthResponse {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  user: AuthUser;
}

export interface RegisterRequest {
  prenom: string;
  nom: string;
  date_naissance: string;
  email: string;
  password: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface ApiError {
  error: string;
}
