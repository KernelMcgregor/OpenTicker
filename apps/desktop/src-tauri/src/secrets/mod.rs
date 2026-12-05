//! API keys in the OS keychain (ADR 0008): Keychain Services on macOS, Credential Manager on
//! Windows. Keys never go in the config, logs, plugin code or the webview: [`Secret`] never prints
//! its value, and errors never carry one.
//!
//! Each key is stored under the service [`SERVICE`] and the account `<plugin>/<name>`, so one
//! plugin can't reach another's keys. Calls block on the OS; async callers should run them on a
//! blocking thread.

use std::collections::HashMap;
use std::sync::Arc;

use keyring_core::{CredentialStore, Error};

/// The keychain service. Dev builds get their own, so they never touch an installed app's keys.
pub const SERVICE: &str = if cfg!(debug_assertions) {
    "dev.openticker.desktop.dev"
} else {
    "dev.openticker.desktop"
};

/// The longest value accepted, in UTF-8 bytes. Windows stores values as UTF-16 in at most 2560
/// bytes, and every UTF-16 unit is at least one UTF-8 byte, so this always fits. API keys and
/// tokens are far shorter.
pub const MAX_VALUE_BYTES: usize = 1280;

/// The longest plugin id or key name accepted.
const MAX_NAME_LEN: usize = 64;

/// A secret value. `Debug` hides it; read it with [`Secret::expose`].
#[derive(Clone, PartialEq, Eq)]
pub struct Secret(String);

impl Secret {
    pub fn expose(&self) -> &str {
        &self.0
    }
}

impl std::fmt::Debug for Secret {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Secret(***)")
    }
}

/// Why a keychain call failed. Never carries a secret.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SecretError {
    /// A plugin id or key name that's empty, too long, or has characters other than
    /// `A-Z a-z 0-9 . _ -`.
    BadName,
    /// An empty value, or one longer than [`MAX_VALUE_BYTES`].
    BadValue,
    /// The keychain can't be reached (locked, denied, or missing).
    Unavailable(String),
    /// Anything else the keychain reported.
    Failed(String),
}

impl std::fmt::Display for SecretError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            SecretError::BadName => write!(f, "not a valid plugin id or key name"),
            SecretError::BadValue => write!(f, "a key must be 1 to {MAX_VALUE_BYTES} bytes"),
            SecretError::Unavailable(err) => write!(f, "keychain unavailable: {err}"),
            SecretError::Failed(err) => write!(f, "keychain error: {err}"),
        }
    }
}

impl std::error::Error for SecretError {}

impl From<Error> for SecretError {
    fn from(err: Error) -> Self {
        // By kind only: some variants (BadEncoding, BadDataFormat) carry the stored bytes.
        match err {
            Error::PlatformFailure(err) | Error::NoStorageAccess(err) => {
                SecretError::Unavailable(err.to_string())
            }
            Error::NoDefaultStore => SecretError::Unavailable("no keychain".into()),
            Error::BadEncoding(_) | Error::BadDataFormat(..) => {
                SecretError::Failed("the stored value is unreadable".into())
            }
            Error::TooLong(..) => SecretError::BadValue,
            Error::Invalid(..) => SecretError::BadName,
            Error::Ambiguous(_) => SecretError::Failed("more than one matching entry".into()),
            _ => SecretError::Failed("unexpected keychain error".into()),
        }
    }
}

/// The app's keys.
pub struct Secrets {
    store: Result<Arc<CredentialStore>, String>,
    /// Store-specific options for every entry.
    modifiers: HashMap<&'static str, &'static str>,
}

impl Secrets {
    /// The OS keychain. If it can't be opened, every call returns [`SecretError::Unavailable`].
    pub fn open() -> Self {
        match platform_store() {
            Ok(store) => Secrets {
                store: Ok(store),
                modifiers: platform_modifiers(),
            },
            Err(err) => {
                let err = SecretError::from(err).to_string();
                eprintln!("{err}");
                Self::unavailable(&err)
            }
        }
    }

    /// Keys in `store` (tests use keyring-core's mock store).
    pub fn with_store(store: Arc<CredentialStore>) -> Self {
        Secrets {
            store: Ok(store),
            modifiers: HashMap::new(),
        }
    }

    /// No keychain: every call fails with `reason`.
    pub fn unavailable(reason: &str) -> Self {
        Secrets {
            store: Err(reason.to_owned()),
            modifiers: HashMap::new(),
        }
    }

    fn entry(&self, plugin: &str, name: &str) -> Result<keyring_core::Entry, SecretError> {
        if !valid_name(plugin) || !valid_name(name) {
            return Err(SecretError::BadName);
        }
        let store = self
            .store
            .as_ref()
            .map_err(|err| SecretError::Unavailable(err.clone()))?;
        let modifiers = (!self.modifiers.is_empty()).then_some(&self.modifiers);
        Ok(store.build(SERVICE, &format!("{plugin}/{name}"), modifiers)?)
    }

    /// `plugin`'s key `name`, if set.
    pub fn get(&self, plugin: &str, name: &str) -> Result<Option<Secret>, SecretError> {
        match self.entry(plugin, name)?.get_password() {
            Ok(value) => Ok(Some(Secret(value))),
            Err(Error::NoEntry) => Ok(None),
            Err(err) => Err(err.into()),
        }
    }

    /// Whether `plugin`'s key `name` is set, for the settings window (which never sees the value).
    /// It reads the value, so it may bring up the same keychain prompt as [`Secrets::get`].
    pub fn is_set(&self, plugin: &str, name: &str) -> Result<bool, SecretError> {
        self.get(plugin, name).map(|secret| secret.is_some())
    }

    /// Sets `plugin`'s key `name` to `value`, replacing any old one.
    pub fn set(&self, plugin: &str, name: &str, value: &str) -> Result<(), SecretError> {
        if value.is_empty() || value.len() > MAX_VALUE_BYTES {
            return Err(SecretError::BadValue);
        }
        Ok(self.entry(plugin, name)?.set_password(value)?)
    }

    /// Deletes `plugin`'s key `name`. Deleting a key that isn't set is fine.
    pub fn delete(&self, plugin: &str, name: &str) -> Result<(), SecretError> {
        match self.entry(plugin, name)?.delete_credential() {
            Ok(()) | Err(Error::NoEntry) => Ok(()),
            Err(err) => Err(err.into()),
        }
    }
}

/// A plugin id or key name: 1 to 64 of `A-Z a-z 0-9 . _ -`, and not `.` or `..`. No `/`, which
/// separates them in the account name.
fn valid_name(name: &str) -> bool {
    (1..=MAX_NAME_LEN).contains(&name.len())
        && name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
        && name != "."
        && name != ".."
}

#[cfg(target_os = "macos")]
fn platform_store() -> Result<Arc<CredentialStore>, Error> {
    Ok(apple_native_keyring_store::keychain::Store::new()?)
}

#[cfg(target_os = "windows")]
fn platform_store() -> Result<Arc<CredentialStore>, Error> {
    Ok(windows_native_keyring_store::Store::new()?)
}

/// On Windows, keys stay on this machine instead of roaming with a domain profile.
fn platform_modifiers() -> HashMap<&'static str, &'static str> {
    if cfg!(target_os = "windows") {
        HashMap::from([("persistence", "Local")])
    } else {
        HashMap::new()
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn platform_store() -> Result<Arc<CredentialStore>, Error> {
    Err(Error::NoDefaultStore)
}

#[cfg(test)]
mod tests;
