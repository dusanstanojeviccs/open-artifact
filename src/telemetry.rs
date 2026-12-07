//! Export only bounded operation metadata. Request targets, tool arguments, SQL parameters
//! and error strings can contain credentials or private artifact content.
use crate::error::{Error, Result};
use axum::{
    extract::{MatchedPath, Request, State},
    middleware::Next,
    response::Response,
};
use opentelemetry::{
    Context, KeyValue,
    context::FutureExt,
    global,
    logs::{LogRecord, Logger, LoggerProvider, Severity},
    metrics::{Counter, MeterProvider},
    propagation::{Extractor, TextMapPropagator},
    trace::{SpanKind, Status, TraceContextExt, Tracer, TracerProvider},
};
use opentelemetry_sdk::{
    Resource,
    logs::{SdkLogger, SdkLoggerProvider},
    metrics::SdkMeterProvider,
    propagation::TraceContextPropagator,
    trace::SdkTracerProvider,
};
use std::{future::Future, sync::Arc};

pub struct Backend {
    traces: SdkTracerProvider,
    logs: SdkLoggerProvider,
    metrics: SdkMeterProvider,
    logger: SdkLogger,
    operations: Counter<u64>,
}

impl Backend {
    pub fn from_env() -> Result<Option<Arc<Self>>> {
        if env("OTEL_EXPORTER_OTLP_ENDPOINT").is_none()
            || env("OTEL_SDK_DISABLED").is_some_and(|s| s.eq_ignore_ascii_case("true"))
        {
            return Ok(None);
        }
        let resource = Resource::builder()
            .with_service_name(env("OTEL_SERVICE_NAME").unwrap_or_else(|| "open-artifact".into()))
            .with_attribute(KeyValue::new("service.version", env!("CARGO_PKG_VERSION")))
            .build();
        let traces = SdkTracerProvider::builder()
            .with_resource(resource.clone())
            .with_batch_exporter(
                opentelemetry_otlp::SpanExporter::builder()
                    .with_http()
                    .build()
                    .map_err(|_| Error::bad("Invalid OTLP trace exporter configuration"))?,
            )
            .build();
        let logs = SdkLoggerProvider::builder()
            .with_resource(resource.clone())
            .with_batch_exporter(
                opentelemetry_otlp::LogExporter::builder()
                    .with_http()
                    .build()
                    .map_err(|_| Error::bad("Invalid OTLP log exporter configuration"))?,
            )
            .build();
        let metrics = SdkMeterProvider::builder()
            .with_resource(resource)
            .with_periodic_exporter(
                opentelemetry_otlp::MetricExporter::builder()
                    .with_http()
                    .build()
                    .map_err(|_| Error::bad("Invalid OTLP metric exporter configuration"))?,
            )
            .build();
        let operations = metrics
            .meter("open-artifact")
            .u64_counter("open_artifact.tool.calls")
            .with_description("Completed artifact tool calls")
            .build();
        let logger = logs.logger("open-artifact");
        global::set_tracer_provider(traces.clone());
        Ok(Some(Arc::new(Self {
            traces,
            logs,
            metrics,
            logger,
            operations,
        })))
    }
    pub fn shutdown(&self) {
        for result in [
            self.traces.shutdown(),
            self.logs.shutdown(),
            self.metrics.shutdown(),
        ] {
            if result.is_err() {
                tracing::warn!("Telemetry exporter shutdown failed");
            }
        }
    }
    pub fn tool_finished(&self, success: bool) {
        self.operations.add(
            1,
            &[KeyValue::new(
                "outcome",
                if success { "ok" } else { "error" },
            )],
        );
    }
}

fn env(name: &str) -> Option<String> {
    std::env::var(name).ok().filter(|v| !v.trim().is_empty())
}

struct Headers<'a>(&'a http::HeaderMap);
impl Extractor for Headers<'_> {
    fn get(&self, key: &str) -> Option<&str> {
        self.0.get(key)?.to_str().ok()
    }
    fn keys(&self) -> Vec<&str> {
        self.0.keys().map(|k| k.as_str()).collect()
    }
}
pub async fn request(State(backend): State<Arc<Backend>>, req: Request, next: Next) -> Response {
    let route = req
        .extensions()
        .get::<MatchedPath>()
        .map_or("UNMATCHED", MatchedPath::as_str)
        .to_owned();
    let method = match req.method().as_str() {
        m @ ("GET" | "HEAD" | "POST" | "PUT" | "PATCH" | "DELETE" | "OPTIONS") => m.to_owned(),
        _ => "_OTHER".into(),
    };
    let parent = TraceContextPropagator::new().extract(&Headers(req.headers()));
    let tracer = backend.traces.tracer("open-artifact");
    let span = tracer
        .span_builder(format!("{method} {route}"))
        .with_kind(SpanKind::Server)
        .with_attributes([
            KeyValue::new("http.route", route.clone()),
            KeyValue::new("http.request.method", method.clone()),
        ])
        .start_with_context(&tracer, &parent);
    let cx = parent.with_span(span);
    let response = next.run(req).with_context(cx.clone()).await;
    let status = response.status();
    let span = cx.span();
    span.set_attribute(KeyValue::new(
        "http.response.status_code",
        i64::from(status.as_u16()),
    ));
    let failed = status.is_server_error();
    if failed {
        span.set_status(Status::error("Internal server error"));
        span.add_event(
            "exception",
            vec![
                KeyValue::new("exception.type", "OpenArtifactServerError"),
                KeyValue::new("exception.message", "Request failed on the server"),
            ],
        );
    }
    let mut record = backend.logger.create_log_record();
    let sc = span.span_context();
    record.set_trace_context(sc.trace_id(), sc.span_id(), Some(sc.trace_flags()));
    record.set_body("HTTP request completed".into());
    record.set_severity_number(if failed {
        Severity::Error
    } else {
        Severity::Info
    });
    record.set_severity_text(if failed { "ERROR" } else { "INFO" });
    record.add_attribute("http.route", route);
    record.add_attribute("http.request.method", method);
    record.add_attribute("http.response.status_code", i64::from(status.as_u16()));
    backend.logger.emit(record);
    span.end();
    response
}

pub async fn operation<T>(
    name: &'static str,
    attrs: Vec<KeyValue>,
    f: impl Future<Output = Result<T>>,
) -> Result<T> {
    let tracer = global::tracer("open-artifact");
    let cx = Context::current_with_span(
        tracer
            .span_builder(name)
            .with_attributes(attrs)
            .start(&tracer),
    );
    let result = f.with_context(cx.clone()).await;
    if result.is_err() {
        cx.span().set_status(Status::error("Operation failed"));
    }
    cx.span().end();
    result
}

#[derive(Clone)]
pub struct Browser {
    pub origin: String,
    pub token: String,
    pub url: String,
}
impl Browser {
    pub fn from_env() -> Result<Option<Self>> {
        let Some(token) = env("TRACEWAY_BROWSER_TOKEN") else {
            return Ok(None);
        };
        let url = url::Url::parse(
            &env("TRACEWAY_BROWSER_URL").unwrap_or_else(|| "https://cloud.tracewayapp.com".into()),
        )
        .map_err(|_| Error::bad("Invalid TRACEWAY_BROWSER_URL"))?;
        if !matches!(url.scheme(), "http" | "https")
            || !url.username().is_empty()
            || url.password().is_some()
            || url.query().is_some()
            || url.fragment().is_some()
        {
            return Err(Error::bad(
                "TRACEWAY_BROWSER_URL must be an HTTP(S) base URL without credentials, query, or fragment",
            ));
        }
        Ok(Some(Self {
            origin: url.origin().ascii_serialization(),
            url: url.to_string(),
            token,
        }))
    }
    pub fn script(&self) -> String {
        fn attr(s: &str) -> String {
            s.replace('&', "&amp;")
                .replace('"', "&quot;")
                .replace('<', "&lt;")
                .replace('>', "&gt;")
        }
        format!(
            r#"<script defer src="/static/telemetry.js" data-token="{}" data-url="{}" data-version="{}"></script>"#,
            attr(&self.token),
            attr(&self.url),
            env!("CARGO_PKG_VERSION")
        )
    }
}
