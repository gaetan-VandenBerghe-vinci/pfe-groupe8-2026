use sqlx::PgPool;

use crate::services::notifications::ServiceNotifications;

#[derive(Clone)]
pub struct AppState {
    pub db: PgPool,
    pub jwt_secret: String,
    pub notifications: ServiceNotifications,
}
