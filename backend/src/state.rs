use sqlx::PgPool;

use crate::services::notifications::ServiceNotifications;

#[derive(Clone)]
pub struct AppState {
    pub db: PgPool,
    pub jwt_secret: String,
    pub notifications: ServiceNotifications,
    pub mollie_api_key: Option<String>,
    pub mollie_webhook_url: Option<String>,
    pub mollie_return_url: Option<String>,
}
