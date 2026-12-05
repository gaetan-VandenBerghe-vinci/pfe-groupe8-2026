use axum::http::{HeaderMap, StatusCode, header};
use jsonwebtoken::{Algorithm, DecodingKey, Validation, decode};
use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize, Serialize)]
pub(crate) struct Claims {
    pub(crate) sub: String,
    pub(crate) exp: usize,
    pub(crate) iat: usize,
}

pub(crate) fn authenticated_client_id(
    headers: &HeaderMap,
    jwt_secret: &str,
) -> Result<i32, StatusCode> {
    let token = headers
        .get(header::AUTHORIZATION)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.strip_prefix("Bearer "))
        .ok_or(StatusCode::UNAUTHORIZED)?;
    let claims = decode::<Claims>(
        token,
        &DecodingKey::from_secret(jwt_secret.as_bytes()),
        &Validation::new(Algorithm::HS256),
    )
    .map_err(|_| StatusCode::UNAUTHORIZED)?
    .claims;

    claims
        .sub
        .parse::<i32>()
        .map_err(|_| StatusCode::UNAUTHORIZED)
}

#[cfg(test)]
mod tests {
    use super::*;
    use jsonwebtoken::{EncodingKey, Header, encode};

    #[test]
    fn authenticated_client_id_reads_the_signed_subject() {
        let secret = "a-secure-test-secret-with-at-least-32-bytes";
        let token = encode(
            &Header::new(Algorithm::HS256),
            &Claims {
                sub: "42".to_owned(),
                exp: 4_102_444_800,
                iat: 1_700_000_000,
            },
            &EncodingKey::from_secret(secret.as_bytes()),
        )
        .unwrap();
        let mut headers = HeaderMap::new();
        headers.insert(
            header::AUTHORIZATION,
            format!("Bearer {token}").parse().unwrap(),
        );

        assert_eq!(authenticated_client_id(&headers, secret), Ok(42));
    }

    #[test]
    fn authenticated_client_id_rejects_missing_or_invalid_tokens() {
        let headers = HeaderMap::new();
        assert_eq!(
            authenticated_client_id(&headers, "a-secure-test-secret-with-at-least-32-bytes"),
            Err(StatusCode::UNAUTHORIZED)
        );
    }
}
