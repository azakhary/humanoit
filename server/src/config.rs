//! Command line options, checked before anything starts.

use std::{collections::HashMap, path::PathBuf};

use anyhow::{Context, anyhow, bail};

/// Where the backend listens and which folders it may read.
#[derive(Debug, PartialEq)]
pub struct Config {
    /// The loopback port. 0 picks a free one.
    pub port: u16,
    /// The built editor.
    pub site: PathBuf,
    /// `routes.json` and the `objects` folder from `scripts/server-data.mjs`.
    pub data: PathBuf,
    /// Verified library files, named by their hash.
    pub library: PathBuf,
    /// The Projects folder. Only its `Hairstyles` folder is read.
    pub projects: PathBuf,
    /// The project database. It is created when missing.
    pub database: PathBuf,
}

impl Config {
    /// Reads `--name=value` options. Every option is required.
    pub fn from_args(args: impl IntoIterator<Item = String>) -> anyhow::Result<Self> {
        let mut options = HashMap::new();
        for arg in args {
            let (name, value) = arg
                .strip_prefix("--")
                .and_then(|option| option.split_once('='))
                .ok_or_else(|| anyhow!("Use --name=value, not {arg}"))?;
            if !["port", "site", "data", "library", "projects", "database"].contains(&name) {
                bail!("Unknown option --{name}");
            }
            options.insert(name.to_owned(), value.to_owned());
        }
        let mut take = |name: &str| {
            options.remove(name).filter(|value| !value.is_empty()).ok_or_else(|| anyhow!("Missing --{name}=…"))
        };
        Ok(Self {
            port: take("port")?.parse().context("Choose a valid port")?,
            site: folder(take("site")?)?,
            data: folder(take("data")?)?,
            library: folder(take("library")?)?,
            projects: take("projects")?.into(),
            database: take("database")?.into(),
        })
    }
}

// Static files are compared with their real path, so the root must be real too.
fn folder(path: String) -> anyhow::Result<PathBuf> {
    PathBuf::from(&path).canonicalize().context(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn args(changes: &[(&str, &str)]) -> Vec<String> {
        let mut options = HashMap::from([
            ("port", "5850"),
            ("site", "."),
            ("data", "."),
            ("library", "."),
            ("projects", "Projects"),
            ("database", "a=b.sqlite"),
        ]);
        options.extend(changes.iter().copied());
        options.iter().map(|(name, value)| format!("--{name}={value}")).collect()
    }
    fn message(args: Vec<String>) -> String {
        format!("{:#}", Config::from_args(args).unwrap_err())
    }

    #[test]
    fn complete_options_are_accepted() {
        let config = Config::from_args(args(&[])).unwrap();
        assert_eq!((config.port, config.database), (5850, "a=b.sqlite".into()));
        assert!(config.site.is_absolute());
    }

    #[test]
    fn a_missing_option_is_named() {
        assert!(message(args(&[("database", "")])).contains("--database"));
    }

    #[test]
    fn a_missing_folder_is_named() {
        assert!(message(args(&[("site", "no/such/folder")])).contains("no/such/folder"));
    }

    #[test]
    fn a_port_out_of_range_is_refused() {
        assert!(message(args(&[("port", "70000")])).contains("valid port"));
    }

    #[test]
    fn the_address_cannot_be_changed() {
        assert!(message(args(&[("host", "0.0.0.0")])).contains("--host"));
    }
}
