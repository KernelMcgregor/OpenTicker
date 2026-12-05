use super::*;

fn secrets() -> Secrets {
    Secrets::with_store(keyring_core::mock::Store::new().unwrap())
}

#[test]
fn round_trips_a_secret() {
    let secrets = secrets();
    assert_eq!(secrets.get("stocks", "apiKey").unwrap(), None);
    assert!(!secrets.is_set("stocks", "apiKey").unwrap());

    secrets.set("stocks", "apiKey", "k-123").unwrap();
    assert_eq!(
        secrets.get("stocks", "apiKey").unwrap().unwrap().expose(),
        "k-123"
    );
    assert!(secrets.is_set("stocks", "apiKey").unwrap());

    secrets.set("stocks", "apiKey", "k-456").unwrap();
    assert_eq!(
        secrets.get("stocks", "apiKey").unwrap().unwrap().expose(),
        "k-456"
    );

    secrets.delete("stocks", "apiKey").unwrap();
    assert_eq!(secrets.get("stocks", "apiKey").unwrap(), None);
    // Deleting what isn't there is fine.
    secrets.delete("stocks", "apiKey").unwrap();
}

#[test]
fn keeps_plugins_apart() {
    let secrets = secrets();
    secrets.set("stocks", "apiKey", "mine").unwrap();
    assert_eq!(secrets.get("odds", "apiKey").unwrap(), None);
    assert_eq!(secrets.get("stocks", "other").unwrap(), None);
}

#[test]
fn rejects_names_that_could_reach_another_plugin() {
    let secrets = secrets();
    for (plugin, name) in [
        ("stocks/x", "apiKey"),
        ("stocks", "x/apiKey"),
        ("", "apiKey"),
        ("stocks", ""),
        ("stocks", "api key"),
        ("../odds", "apiKey"),
        ("stocks", &"k".repeat(65)),
    ] {
        assert!(
            matches!(secrets.set(plugin, name, "v"), Err(SecretError::BadName)),
            "{plugin:?} {name:?}"
        );
        assert!(matches!(
            secrets.get(plugin, name),
            Err(SecretError::BadName)
        ));
    }
    // Ids and names as plugins use them are fine.
    secrets.set("hacker-news", "api_key.v2", "v").unwrap();
}

#[test]
fn rejects_empty_and_oversized_values() {
    let secrets = secrets();
    assert_eq!(
        secrets.set("stocks", "apiKey", ""),
        Err(SecretError::BadValue)
    );
    assert_eq!(
        secrets.set("stocks", "apiKey", &"k".repeat(MAX_VALUE_BYTES + 1)),
        Err(SecretError::BadValue)
    );
    secrets
        .set("stocks", "apiKey", &"k".repeat(MAX_VALUE_BYTES))
        .unwrap();
}

#[test]
fn never_prints_a_secret() {
    let secrets = secrets();
    secrets.set("stocks", "apiKey", "SECRET-123").unwrap();
    let secret = secrets.get("stocks", "apiKey").unwrap();
    let printed = format!("{secret:?}");
    assert!(!printed.contains("SECRET-123"), "{printed}");
}

#[test]
fn an_unavailable_keychain_errors_instead_of_panicking() {
    let secrets = Secrets::unavailable("no keychain here");
    assert!(matches!(
        secrets.get("stocks", "apiKey"),
        Err(SecretError::Unavailable(_))
    ));
    assert!(matches!(
        secrets.set("stocks", "apiKey", "v"),
        Err(SecretError::Unavailable(_))
    ));
}

/// Writes, reads and deletes a secret in this machine's real keychain. Run by hand on macOS and
/// Windows (`cargo test -- --ignored real_keychain`); CI runners' keychains can prompt or be locked.
#[test]
#[ignore = "touches the real OS keychain"]
fn real_keychain_round_trip() {
    let secrets = Secrets::open();
    let name = format!("test-{}", std::process::id());
    secrets.set("openticker-test", &name, "s3cret").unwrap();
    assert_eq!(
        secrets
            .get("openticker-test", &name)
            .unwrap()
            .unwrap()
            .expose(),
        "s3cret"
    );
    secrets.delete("openticker-test", &name).unwrap();
    assert_eq!(secrets.get("openticker-test", &name).unwrap(), None);
}
