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
use chrono::{NaiveDate, Utc};
use jsonwebtoken::{Algorithm, EncodingKey, Header, encode};
use rand_core::OsRng;

use crate::{
    auth::{Claims, authenticated_client_id},
    models::user::{ApiError, AuthResponse, LoginRequest, RegisterRequest, Role, User},
    state::AppState,
};

const TOKEN_LIFETIME_SECONDS: u64 = 24 * 60 * 60;
const INVALID_CREDENTIALS: &str = "Email ou mot de passe invalide.";

type ApiResult<T> = Result<T, (StatusCode, Json<ApiError>)>;

pub async fn register(
    State(state): State<AppState>,
    Json(payload): Json<RegisterRequest>,
) -> ApiResult<(StatusCode, Json<AuthResponse>)> {
    let prenom = payload.prenom.trim();
    let nom = payload.nom.trim();
    let email = payload.email.trim().to_lowercase();

    if !is_valid_registration(&payload.prenom, &payload.nom, payload.date_naissance) {
        return Err(api_error(
            StatusCode::BAD_REQUEST,
            "Prénom, nom ou date de naissance invalide.",
        ));
    }

    if !is_valid_email(&email) {
        return Err(api_error(
            StatusCode::BAD_REQUEST,
            "Adresse email invalide.",
        ));
    }

    if payload.role == Role::Gestionnaire {
        return Err(api_error(
            StatusCode::BAD_REQUEST,
            "Le rôle gestionnaire ne peut pas être attribué lors de l'inscription.",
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
        "INSERT INTO clients (prenom, nom, date_naissance, email, password_hash, role)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING client_id, concat_ws(' ', NULLIF(prenom, ''), nom) AS name,
                   prenom, nom, date_naissance, email, role",
    )
    .bind(prenom)
    .bind(nom)
    .bind(payload.date_naissance)
    .bind(&email)
    .bind(password_hash)
    .bind(payload.role)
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
    let account = sqlx::query_as::<
        _,
        (
            i32,
            String,
            Option<String>,
            String,
            Option<NaiveDate>,
            String,
            Option<String>,
            Role,
        ),
    >(
        "SELECT client_id, concat_ws(' ', NULLIF(prenom, ''), nom) AS name,
                prenom, nom, date_naissance, email, password_hash, role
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

    let Some((client_id, name, prenom, nom, date_naissance, email, Some(password_hash), role)) =
        account
    else {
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
            name,
            prenom,
            nom,
            date_naissance,
            email,
            role,
        },
    }))
}

pub async fn get_current_user(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<User>> {
    let client_id = authenticated_client_id(&headers, &state.jwt_secret).map_err(|_| {
        api_error(
            StatusCode::UNAUTHORIZED,
            "Jeton d'authentification manquant ou invalide.",
        )
    })?;

    let user = sqlx::query_as::<_, User>(
        "SELECT client_id, concat_ws(' ', NULLIF(prenom, ''), nom) AS name,
                prenom, nom, date_naissance, email, role
         FROM clients WHERE client_id = $1",
    )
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
    .ok_or_else(|| api_error(StatusCode::UNAUTHORIZED, INVALID_CREDENTIALS))?;

    Ok(Json(user))
}

pub(super) fn is_valid_email(email: &str) -> bool {
    if email.len() > 254 {
        return false;
    }

    let mut parts = email.split('@');
    matches!(
        (parts.next(), parts.next(), parts.next()),
        (Some(local), Some(domain), None) if !local.is_empty() && domain.contains('.')
    )
}

fn is_valid_registration(prenom: &str, nom: &str, date_naissance: NaiveDate) -> bool {
    let prenom = prenom.trim();
    let nom = nom.trim();
    !prenom.is_empty()
        && prenom.chars().count() <= 100
        && !nom.is_empty()
        && nom.chars().count() <= 100
        && date_naissance <= Utc::now().date_naive()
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
    use super::{create_token, hash_password, is_valid_registration, verify_password};
    use crate::auth::Claims;
    use chrono::{Duration, Utc};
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

    #[test]
    fn registration_requires_two_names_and_a_non_future_birth_date() {
        let today = Utc::now().date_naive();

        assert!(is_valid_registration("Camille", "Dupont", today));
        assert!(!is_valid_registration("", "Dupont", today));
        assert!(!is_valid_registration("Camille", " ", today));
        assert!(!is_valid_registration(
            "Camille",
            "Dupont",
            today + Duration::days(1)
        ));
    }
}
