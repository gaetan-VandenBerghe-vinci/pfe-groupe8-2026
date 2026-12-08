use axum::{
    Json,
    extract::State,
    http::{HeaderMap, StatusCode},
};

use crate::{
    models::user::User, services::gestionnaire::verifier_acces_gestionnaire, state::AppState,
};

pub async fn get_users(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Json<Vec<User>>, StatusCode> {
    verifier_acces_gestionnaire(&headers, &state.db, &state.jwt_secret).await?;

    let users = sqlx::query_as::<_, User>(
        "SELECT client_id, concat_ws(' ', NULLIF(prenom, ''), nom) AS name,
                prenom, nom, date_naissance, email, role
         FROM clients",
    )
    .fetch_all(&state.db)
    .await
    .map_err(|_| StatusCode::INTERNAL_SERVER_ERROR)?;

    Ok(Json(users))
}
