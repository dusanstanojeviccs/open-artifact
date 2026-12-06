use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use serde_json::{Value, json};

#[derive(Debug)]
pub struct Error(pub StatusCode, pub String, pub Option<Value>);
pub type Result<T> = std::result::Result<T, Error>;
impl Error {
    pub fn bad(message: impl Into<String>) -> Self {
        Self(StatusCode::BAD_REQUEST, message.into(), None)
    }
    pub fn diagnostics(mut self, details: Value) -> Self {
        self.2 = Some(details);
        self
    }
    pub fn unauthorized() -> Self {
        Self(
            StatusCode::UNAUTHORIZED,
            "Sign in or enter a valid share code".into(),
            None,
        )
    }
    pub fn missing() -> Self {
        Self(StatusCode::NOT_FOUND, "Not found".into(), None)
    }
    pub fn conflict() -> Self {
        Self(
            StatusCode::CONFLICT,
            "Version or revision changed; retrieve the artifact and retry".into(),
            None,
        )
    }
    pub fn internal(e: impl std::fmt::Display) -> Self {
        tracing::error!(error = %e, "operation failed");
        Self(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Internal server error".into(),
            None,
        )
    }
}
impl IntoResponse for Error {
    fn into_response(self) -> Response {
        let mut body = json!({"error": self.1});
        if let Some(details) = self.2 {
            body["diagnostics"] = details;
        }
        (self.0, Json(body)).into_response()
    }
}
impl From<rusqlite::Error> for Error {
    fn from(e: rusqlite::Error) -> Self {
        if matches!(&e, rusqlite::Error::SqliteFailure(code, _) if code.code == rusqlite::ErrorCode::DiskFull)
        {
            Self(
                StatusCode::PAYLOAD_TOO_LARGE,
                "Artifact database limit reached or storage is full".into(),
                None,
            )
        } else {
            Self::internal(e)
        }
    }
}
impl From<std::io::Error> for Error {
    fn from(e: std::io::Error) -> Self {
        Self::internal(e)
    }
}
impl From<serde_json::Error> for Error {
    fn from(e: serde_json::Error) -> Self {
        Self::bad(e.to_string())
    }
}
