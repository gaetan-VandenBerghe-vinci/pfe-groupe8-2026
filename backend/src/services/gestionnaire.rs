use std::env;

use axum::{
    Json,
    extract::State,
    http::{HeaderMap, HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
};
use serde::{Deserialize, Serialize};

use crate::state::AppState;

const COOKIE_NAME: &str = "gestionnaire_session";
const DUREE_SESSION_SECONDES: i64 = 8 * 60 * 60;

#[derive(Deserialize)]
pub struct IdentifiantsGestionnaire {
    email: String,
    mot_de_passe: String,
}

#[derive(Serialize, sqlx::FromRow)]
pub struct ProfilGestionnaire {
    admin_id: i32,
    nom: String,
    prenom: String,
    email: String,
}

fn jeton_cookie(headers: &HeaderMap) -> Option<String> {
    headers
        .get(header::COOKIE)?
        .to_str()
        .ok()?
        .split(';')
        .filter_map(|cookie| cookie.trim().split_once('='))
        .find_map(|(nom, valeur)| (nom == COOKIE_NAME).then(|| valeur.to_owned()))
}

fn cookie_session(jeton: &str) -> Result<HeaderValue, StatusCode> {
    let secure =
        env::var("ADMIN_COOKIE_SECURE").is_ok_and(|valeur| valeur.eq_ignore_ascii_case("true"));
    let secure_attribute = if secure { "; Secure" } else { "" };

    HeaderValue::from_str(&format!(
        "{COOKIE_NAME}={jeton}; HttpOnly; SameSite=Strict; Path=/gestionnaire/auth; Max-Age={DUREE_SESSION_SECONDES}{secure_attribute}"
    ))
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)
}

fn cookie_session_efface() -> HeaderValue {
    HeaderValue::from_static(
        "gestionnaire_session=; HttpOnly; SameSite=Strict; Path=/gestionnaire/auth; Max-Age=0",
    )
}

pub async fn connexion(
    State(state): State<AppState>,
    Json(identifiants): Json<IdentifiantsGestionnaire>,
) -> Result<Response, StatusCode> {
    let email = identifiants.email.trim().to_lowercase();
    if email.is_empty() || identifiants.mot_de_passe.is_empty() {
        return Err(StatusCode::BAD_REQUEST);
    }

    let profil = sqlx::query_as::<_, ProfilGestionnaire>(
        "SELECT admin_id, nom, prenom, email
         FROM administrateurs
         WHERE lower(email) = $1
           AND mot_de_passe_hash = crypt($2, mot_de_passe_hash)",
    )
    .bind(email)
    .bind(&identifiants.mot_de_passe)
    .fetch_optional(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
    .ok_or(StatusCode::UNAUTHORIZED)?;

    let jeton: String = sqlx::query_scalar("SELECT gen_random_uuid()::text")
        .fetch_one(&state.db)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    sqlx::query("DELETE FROM sessions_gestionnaire WHERE expire_le <= CURRENT_TIMESTAMP")
        .execute(&state.db)
        .await
        .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    sqlx::query(
        "INSERT INTO sessions_gestionnaire (token_hash, admin_id, expire_le)
         VALUES (md5($1), $2, CURRENT_TIMESTAMP + ($3 * INTERVAL '1 second'))",
    )
    .bind(&jeton)
    .bind(profil.admin_id)
    .bind(DUREE_SESSION_SECONDES)
    .execute(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    let mut response = Json(profil).into_response();
    response
        .headers_mut()
        .insert(header::SET_COOKIE, cookie_session(&jeton)?);
    Ok(response)
}

pub async fn profil(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<ProfilGestionnaire>, StatusCode> {
    let jeton = jeton_cookie(&headers).ok_or(StatusCode::UNAUTHORIZED)?;
    let profil = sqlx::query_as::<_, ProfilGestionnaire>(
        "SELECT a.admin_id, a.nom, a.prenom, a.email
         FROM sessions_gestionnaire AS sg
         JOIN administrateurs AS a ON a.admin_id = sg.admin_id
         WHERE sg.token_hash = md5($1) AND sg.expire_le > CURRENT_TIMESTAMP",
    )
    .bind(jeton)
    .fetch_optional(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?
    .ok_or(StatusCode::UNAUTHORIZED)?;

    Ok(Json(profil))
}

pub async fn deconnexion(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Response, StatusCode> {
    if let Some(jeton) = jeton_cookie(&headers) {
        sqlx::query("DELETE FROM sessions_gestionnaire WHERE token_hash = md5($1)")
            .bind(jeton)
            .execute(&state.db)
            .await
            .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;
    }

    let mut response = StatusCode::NO_CONTENT.into_response();
    response
        .headers_mut()
        .insert(header::SET_COOKIE, cookie_session_efface());
    Ok(response)
}

#[cfg(test)]
mod tests {
    use super::jeton_cookie;
    use axum::http::{HeaderMap, HeaderValue, header};

    #[test]
    fn lit_le_cookie_gestionnaire_parmi_les_autres_cookies() {
        let mut headers = HeaderMap::new();
        headers.insert(
            header::COOKIE,
            HeaderValue::from_static("theme=sombre; gestionnaire_session=abc123"),
        );

        assert_eq!(jeton_cookie(&headers).as_deref(), Some("abc123"));
    }
}
