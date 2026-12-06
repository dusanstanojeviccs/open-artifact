use crate::error::{Error, Result};
use serde::Deserialize;
use std::{collections::HashMap, env, net::IpAddr, path::PathBuf};

pub const HELP: &str = "Open Artifact\nUsage: open-artifact [--config FILE] [OPTIONS]\n\nOptions (CLI > environment > JSON config > defaults):\n  --allow-outside-requests true|false  ALLOW_OUTSIDE_REQUESTS (default false)\n  --host IP                          HOST (127.0.0.1, or 0.0.0.0 if outside allowed)\n  --port NUMBER                      PORT (3000)\n  --public-url ORIGIN                PUBLIC_URL (http://localhost:PORT)\n  --data-dir PATH                    DATA_DIR (data; code, assets, databases)\n  --app-dir PATH                     APP_DIR (runtime installation directory)\n  --username VALUE                   ARTIFACT_USERNAME\n  --password VALUE                   ARTIFACT_PASSWORD (prefer config/env)\n  --api-token VALUE                  ARTIFACT_API_TOKEN (optional; prefer config/env)\n  --max-artifact-bytes NUMBER         MAX_ARTIFACT_BYTES (268435456)\n  --max-asset-bytes NUMBER            MAX_ASSET_BYTES (16777216)\n  --config FILE                      ARTIFACT_CONFIG (JSON; unknown fields rejected)\n  --check-config                     Validate without starting the server\n  --help / --version\n";
#[derive(Clone)]
pub struct Config {
    pub username: String,
    pub password: String,
    pub api_token: String,
    pub public_url: String,
    pub data_dir: PathBuf,
    pub app_dir: PathBuf,
    pub host: String,
    pub port: u16,
    pub allow_outside_requests: bool,
    pub max_artifact_bytes: u64,
    pub max_asset_bytes: usize,
}
#[derive(Default, Deserialize)]
#[serde(default, deny_unknown_fields)]
struct FileConfig {
    username: Option<String>,
    password: Option<String>,
    api_token: Option<String>,
    public_url: Option<String>,
    data_dir: Option<String>,
    app_dir: Option<String>,
    host: Option<String>,
    port: Option<u16>,
    allow_outside_requests: Option<bool>,
    max_artifact_bytes: Option<u64>,
    max_asset_bytes: Option<usize>,
}
impl Config {
    pub fn from_env() -> Result<Self> {
        Self::load(env::args().skip(1).collect(), &env::vars().collect())
    }
    fn load(args: Vec<String>, vars: &HashMap<String, String>) -> Result<Self> {
        let mut cli = HashMap::new();
        let mut iter = args.into_iter();
        while let Some(arg) = iter.next() {
            if arg == "--check-config" {
                continue;
            }
            let (key, value) = if let Some((key, value)) = arg.split_once('=') {
                (key.to_owned(), value.to_owned())
            } else {
                let value = iter
                    .next()
                    .ok_or_else(|| Error::bad("Every option requires a value; see --help"))?;
                (arg, value)
            };
            if ![
                "--config",
                "--username",
                "--password",
                "--api-token",
                "--public-url",
                "--data-dir",
                "--app-dir",
                "--host",
                "--port",
                "--allow-outside-requests",
                "--max-artifact-bytes",
                "--max-asset-bytes",
            ]
            .contains(&key.as_str())
            {
                return Err(Error::bad("Unknown option; see --help"));
            }
            if cli.insert(key, value).is_some() {
                return Err(Error::bad("Duplicate command-line option"));
            }
        }
        let file_path = cli.get("--config").or_else(|| vars.get("ARTIFACT_CONFIG"));
        let f: FileConfig = if let Some(path) = file_path {
            serde_json::from_slice(&std::fs::read(path)?)
                .map_err(|_| Error::bad("Invalid JSON config or unknown field (see --help)"))?
        } else {
            FileConfig::default()
        };
        let choose = |key: &str, env: &str, file: Option<String>| {
            cli.get(key).or_else(|| vars.get(env)).cloned().or(file)
        };
        let parse_err =
            || Error::bad("Invalid configuration value; check booleans, ports, and byte limits");
        let allow_outside_requests = choose(
            "--allow-outside-requests",
            "ALLOW_OUTSIDE_REQUESTS",
            f.allow_outside_requests.map(|x| x.to_string()),
        )
        .unwrap_or("false".into())
        .parse::<bool>()
        .map_err(|_| parse_err())?;
        let port = choose("--port", "PORT", f.port.map(|x| x.to_string()))
            .unwrap_or("3000".into())
            .parse::<u16>()
            .map_err(|_| parse_err())?;
        let host = choose("--host", "HOST", f.host).unwrap_or_else(|| {
            if allow_outside_requests {
                "0.0.0.0"
            } else {
                "127.0.0.1"
            }
            .into()
        });
        let ip: IpAddr = host
            .parse()
            .map_err(|_| Error::bad("HOST must be an IPv4 or IPv6 address"))?;
        if !allow_outside_requests && !ip.is_loopback() {
            return Err(Error::bad(
                "Non-loopback HOST requires ALLOW_OUTSIDE_REQUESTS=true",
            ));
        }
        let config = Self {
            username: choose("--username", "ARTIFACT_USERNAME", f.username).unwrap_or_default(),
            password: choose("--password", "ARTIFACT_PASSWORD", f.password).unwrap_or_default(),
            api_token: choose("--api-token", "ARTIFACT_API_TOKEN", f.api_token).unwrap_or_default(),
            public_url: choose("--public-url", "PUBLIC_URL", f.public_url)
                .or_else(|| {
                    vars.get("RAILWAY_PUBLIC_DOMAIN")
                        .map(|domain| format!("https://{domain}"))
                })
                .unwrap_or_else(|| format!("http://localhost:{port}"))
                .trim_end_matches('/')
                .into(),
            data_dir: choose("--data-dir", "DATA_DIR", f.data_dir)
                .unwrap_or("data".into())
                .into(),
            app_dir: choose("--app-dir", "APP_DIR", f.app_dir)
                .map(PathBuf::from)
                .unwrap_or(env::current_dir()?),
            host,
            port,
            allow_outside_requests,
            max_artifact_bytes: choose(
                "--max-artifact-bytes",
                "MAX_ARTIFACT_BYTES",
                f.max_artifact_bytes.map(|x| x.to_string()),
            )
            .unwrap_or("268435456".into())
            .parse()
            .map_err(|_| parse_err())?,
            max_asset_bytes: choose(
                "--max-asset-bytes",
                "MAX_ASSET_BYTES",
                f.max_asset_bytes.map(|x| x.to_string()),
            )
            .unwrap_or("16777216".into())
            .parse()
            .map_err(|_| parse_err())?,
        };
        if config.username.trim().is_empty()
            || config.username.len() > 160
            || config.password.chars().count() < 6
            || (!config.api_token.is_empty() && config.api_token.len() < 32)
        {
            return Err(Error::bad(
                "Username is required (<=160 bytes); password must be >=6 characters. Optional API token must be >=32 characters",
            ));
        }
        if port == 0
            || config.max_artifact_bytes < 1024 * 1024
            || config.max_artifact_bytes > 1024 * 1024 * 1024 * 1024
            || config.max_asset_bytes == 0
            || config.max_asset_bytes > 256 * 1024 * 1024
            || config.max_asset_bytes as u64 > config.max_artifact_bytes
        {
            return Err(Error::bad(
                "Port must be nonzero; artifact limit 1 MiB–1 TiB; asset limit 1 byte–256 MiB and no larger than artifact limit",
            ));
        }
        let uri: http::Uri = config
            .public_url
            .parse()
            .map_err(|_| Error::bad("Invalid PUBLIC_URL"))?;
        if !matches!(uri.scheme_str(), Some("http" | "https"))
            || uri.host().is_none()
            || uri.path() != "/"
            || uri.query().is_some()
            || uri.authority().is_some_and(|a| a.as_str().contains('@'))
        {
            return Err(Error::bad(
                "PUBLIC_URL must be an http(s) origin without a path or credentials",
            ));
        }
        if uri.scheme_str() == Some("http") && !local_host(uri.host().unwrap()) {
            return Err(Error::bad("PUBLIC_URL requires HTTPS except on localhost"));
        }
        if !allow_outside_requests && !local_host(uri.host().unwrap()) {
            return Err(Error::bad(
                "A public PUBLIC_URL requires ALLOW_OUTSIDE_REQUESTS=true",
            ));
        }
        Ok(config)
    }
    pub fn secure(&self) -> bool {
        self.public_url.starts_with("https://")
    }
    pub fn node(&self) -> PathBuf {
        let bundled = self.app_dir.join(if cfg!(windows) {
            "bin/node.exe"
        } else {
            "bin/node"
        });
        if bundled.is_file() {
            bundled
        } else {
            PathBuf::from("node")
        }
    }
}
pub fn local_host(host: &str) -> bool {
    host.eq_ignore_ascii_case("localhost")
        || host
            .trim_matches(['[', ']'])
            .parse::<IpAddr>()
            .is_ok_and(|ip| ip.is_loopback())
}
#[cfg(test)]
mod tests {
    use super::*;
    fn vars() -> HashMap<String, String> {
        [
            ("ARTIFACT_USERNAME", "owner"),
            ("ARTIFACT_PASSWORD", "test-password-long"),
            ("ARTIFACT_API_TOKEN", "test-api-token-32-characters-long"),
        ]
        .into_iter()
        .map(|(k, v)| (k.into(), v.into()))
        .collect()
    }
    #[test]
    fn precedence_and_defaults() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("config.json");
        std::fs::write(
            &path,
            r#"{"port":4000,"max_asset_bytes":1000,"data_dir":"/tmp/artifact-data"}"#,
        )
        .unwrap();
        let mut env = vars();
        env.insert("PORT".into(), "4001".into());
        let c = Config::load(
            vec![
                "--config".into(),
                path.display().to_string(),
                "--port=4002".into(),
            ],
            &env,
        )
        .unwrap();
        assert_eq!(c.port, 4002);
        assert_eq!(c.max_asset_bytes, 1000);
        assert!(!c.allow_outside_requests);
        assert_eq!(c.host, "127.0.0.1");
        assert_eq!(c.data_dir, PathBuf::from("/tmp/artifact-data"));
    }
    #[test]
    fn passwords_accept_six_characters_without_composition_rules() {
        let mut env = vars();
        for (password, valid) in [
            ("abcde", false),
            ("abcdef", true),
            ("ééé", false),
            ("éééééé", true),
        ] {
            env.insert("ARTIFACT_PASSWORD".into(), password.into());
            assert_eq!(Config::load(vec![], &env).is_ok(), valid);
        }
    }

    #[test]
    fn outside_and_invalid() {
        let mut env = vars();
        env.insert("HOST".into(), "0.0.0.0".into());
        assert!(Config::load(vec![], &env).is_err());
        env.insert("ALLOW_OUTSIDE_REQUESTS".into(), "true".into());
        assert!(Config::load(vec![], &env).is_ok());
        for args in [
            vec!["--max-asset-bytes=0"],
            vec!["--port=65536"],
            vec!["--unknown=password"],
            vec!["--allow-outside-requests=yes"],
            vec!["--public-url=https://user:pass@example.com"],
        ] {
            assert!(Config::load(args.iter().map(|x| x.to_string()).collect(), &env).is_err());
        }
    }
    #[test]
    fn admin_login_is_enough_and_railway_sets_the_origin() {
        let mut env = vars();
        env.remove("ARTIFACT_API_TOKEN");
        assert!(Config::load(vec![], &env).unwrap().api_token.is_empty());
        env.insert("ALLOW_OUTSIDE_REQUESTS".into(), "true".into());
        env.insert(
            "RAILWAY_PUBLIC_DOMAIN".into(),
            "example.up.railway.app".into(),
        );
        let c = Config::load(vec![], &env).unwrap();
        assert_eq!(c.public_url, "https://example.up.railway.app");
        assert_eq!(c.host, "0.0.0.0");
        env.insert("PUBLIC_URL".into(), "https://custom.example".into());
        assert_eq!(
            Config::load(vec![], &env).unwrap().public_url,
            "https://custom.example"
        );
        env.insert("PUBLIC_URL".into(), "http://remote.example".into());
        assert!(Config::load(vec![], &env).is_err());
        env.insert("ARTIFACT_API_TOKEN".into(), "short".into());
        assert!(Config::load(vec![], &env).is_err());
    }
    #[test]
    fn unknown_file_field_does_not_leak_secrets() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("c.json");
        std::fs::write(&p, r#"{"secret-typo":"private-password"}"#).unwrap();
        let e = Config::load(vec!["--config".into(), p.display().to_string()], &vars())
            .err()
            .unwrap();
        assert!(!e.1.contains("private-password"));
    }
}
