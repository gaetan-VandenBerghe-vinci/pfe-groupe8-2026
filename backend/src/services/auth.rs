use argon2::{
    Argon2,
    password_hash::{
        Error as PasswordHashError, PasswordHash, PasswordHasher, PasswordVerifier, SaltString,
    },
};
use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};
use chrono::Utc;
use jsonwebtoken::{Algorithm, DecodingKey, EncodingKey, Header, Validation, decode, encode};
use rand_core::OsRng;
use serde::{Deserialize, Serialize};

use crate::{
    models::user::{ApiError, AuthResponse, LoginRequest, RegisterRequest, User},
    state::AppState,
};

const TOKEN_LIFETIME_SECONDS: u64 = 24 * 60 * 60;
const INVALID_CREDENTIALS: &str = "Email ou mot de passe invalide.";

#[derive(Debug, Deserialize, Serialize)]
struct Claims {
    sub: String,
    exp: usize,
    iat: usize,
}

type ApiResult<T> = Result<T, (StatusCode, Json<ApiError>)>;

pub async fn register(
    State(state): State<AppState>,
    Json(payload): Json<RegisterRequest>,
) -> ApiResult<(StatusCode, Json<AuthResponse>)> {
    let name = payload.nom.trim();
    let email = payload.email.trim().to_lowercase();

    if name.is_empty() || name.chars().count() > 100 || !is_valid_email(&email) {
        return Err(api_error(
            StatusCode::BAD_REQUEST,
            "Nom ou adresse email invalide.",
        ));
    }

    if !(8..=128).contains(&payload.password.chars().count()) {
        return Err(api_error(
            StatusCode::BAD_REQUEST,
            "Le mot de passe doit contenir entre 8 et 128 caractères.",
        ));
    }

    let password_hash = hash_password(&payload.password).map_err(|error| {
        eprintln!("Password hashing failed: {error}");
        api_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Impossible de créer le compte.",
        )
    })?;

    let user = match sqlx::query_as::<_, User>(
        "INSERT INTO clients (nom, email, password_hash)
         VALUES ($1, $2, $3)
         RETURNING client_id, nom, email",
    )
    .bind(name)
    .bind(&email)
    .bind(password_hash)
    .fetch_one(&state.db)
    .await
    {
        Ok(user) => user,
        Err(sqlx::Error::Database(error)) if error.code().as_deref() == Some("23505") => {
            return Err(api_error(
                StatusCode::CONFLICT,
                "Un compte utilise déjà cette adresse email.",
            ));
        }
        Err(error) => {
            eprintln!("Registration database operation failed: {error}");
            return Err(api_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Impossible de créer le compte.",
            ));
        }
    };

    let token = create_token(user.client_id, &state.jwt_secret).map_err(|error| {
        eprintln!("JWT creation failed: {error}");
        api_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Impossible de créer le jeton d'authentification.",
        )
    })?;

    Ok((
        StatusCode::CREATED,
        Json(AuthResponse {
            access_token: token,
            token_type: "Bearer",
            expires_in: TOKEN_LIFETIME_SECONDS,
            user,
        }),
    ))
}

pub async fn login(
    State(state): State<AppState>,
    Json(payload): Json<LoginRequest>,
) -> ApiResult<Json<AuthResponse>> {
    let email = payload.email.trim().to_lowercase();
    let account = sqlx::query_as::<_, (i32, String, String, Option<String>)>(
        "SELECT client_id, nom, email, password_hash
         FROM clients
         WHERE email = $1",
    )
    .bind(email)
    .fetch_optional(&state.db)
    .await
    .map_err(|error| {
        eprintln!("Login database operation failed: {error}");
        api_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Impossible de traiter la connexion.",
        )
    })?;

    let Some((client_id, nom, email, Some(password_hash))) = account else {
        return Err(api_error(StatusCode::UNAUTHORIZED, INVALID_CREDENTIALS));
    };

    match verify_password(&payload.password, &password_hash) {
        Ok(true) => {}
        Ok(false) | Err(PasswordHashError::Password) => {
            return Err(api_error(StatusCode::UNAUTHORIZED, INVALID_CREDENTIALS));
        }
        Err(error) => {
            eprintln!("Stored password hash is invalid: {error}");
            return Err(api_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Impossible de traiter la connexion.",
            ));
        }
    }

    let token = create_token(client_id, &state.jwt_secret).map_err(|error| {
        eprintln!("JWT creation failed: {error}");
        api_error(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Impossible de créer le jeton d'authentification.",
        )
    })?;

    Ok(Json(AuthResponse {
        access_token: token,
        token_type: "Bearer",
        expires_in: TOKEN_LIFETIME_SECONDS,
        user: User {
            client_id,
            nom,
            email,
        },
    }))
}

pub async fn get_current_user(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<User>> {
    utilisateur_authentifie(&state, &headers).await.map(Json)
}

pub async fn utilisateur_authentifie(state: &AppState, headers: &HeaderMap) -> ApiResult<User> {
    let token = headers
        .get(axum::http::header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "))
        .ok_or_else(|| {
            api_error(
                StatusCode::UNAUTHORIZED,
                "Jeton d'authentification manquant ou invalide.",
            )
        })?;

    let claims = decode::<Claims>(
        token,
        &DecodingKey::from_secret(state.jwt_secret.as_bytes()),
        &Validation::new(Algorithm::HS256),
    )
    .map_err(|_| {
        api_error(
            StatusCode::UNAUTHORIZED,
            "Jeton d'authentification manquant ou invalide.",
        )
    })?
    .claims;

    let client_id = claims.sub.parse::<i32>().map_err(|_| {
        api_error(
            StatusCode::UNAUTHORIZED,
            "Jeton d'authentification manquant ou invalide.",
        )
    })?;

    sqlx::query_as::<_, User>("SELECT client_id, nom, email FROM clients WHERE client_id = $1")
        .bind(client_id)
        .fetch_optional(&state.db)
        .await
        .map_err(|error| {
            eprintln!("Current user lookup failed: {error}");
            api_error(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Impossible de charger le compte.",
            )
        })?
        .ok_or_else(|| api_error(StatusCode::UNAUTHORIZED, INVALID_CREDENTIALS))
}

fn is_valid_email(email: &str) -> bool {
    if email.len() > 254 {
        return false;
    }

    let mut parts = email.split('@');
    matches!(
        (parts.next(), parts.next(), parts.next()),
        (Some(local), Some(domain), None) if !local.is_empty() && domain.contains('.')
    )
}

fn hash_password(password: &str) -> Result<String, PasswordHashError> {
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(password.as_bytes(), &salt)
        .map(|hash| hash.to_string())
}

fn verify_password(password: &str, password_hash: &str) -> Result<bool, PasswordHashError> {
    let parsed_hash = PasswordHash::new(password_hash)?;
    Ok(Argon2::default()
        .verify_password(password.as_bytes(), &parsed_hash)
        .is_ok())
}

fn create_token(client_id: i32, secret: &str) -> Result<String, jsonwebtoken::errors::Error> {
    let issued_at = Utc::now().timestamp() as usize;
    let claims = Claims {
        sub: client_id.to_string(),
        exp: issued_at + TOKEN_LIFETIME_SECONDS as usize,
        iat: issued_at,
    };
    encode(
        &Header::new(Algorithm::HS256),
        &claims,
        &EncodingKey::from_secret(secret.as_bytes()),
    )
}

fn api_error(status: StatusCode, message: &'static str) -> (StatusCode, Json<ApiError>) {
    (status, Json(ApiError { error: message }))
}

#[cfg(test)]
mod tests {
    use super::{Claims, create_token, hash_password, verify_password};
    use jsonwebtoken::{Algorithm, DecodingKey, Validation, decode};

    #[test]
    fn password_hash_verifies_only_the_original_password() {
        let hash = hash_password("correct horse battery staple").unwrap();

        assert!(verify_password("correct horse battery staple", &hash).unwrap());
        assert!(!verify_password("wrong password", &hash).unwrap());
        assert_ne!(hash, hash_password("correct horse battery staple").unwrap());
    }

    #[test]
    fn jwt_contains_the_client_id_and_an_expiration() {
        let token = create_token(42, "a-secure-test-secret-with-at-least-32-bytes").unwrap();
        let claims = decode::<Claims>(
            &token,
            &DecodingKey::from_secret(b"a-secure-test-secret-with-at-least-32-bytes"),
            &Validation::new(Algorithm::HS256),
        )
        .unwrap()
        .claims;

        assert_eq!(claims.sub, "42");
        assert!(claims.exp > claims.iat);
    }
}
