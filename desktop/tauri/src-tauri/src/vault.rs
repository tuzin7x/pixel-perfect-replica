use crate::api::Snapshot;
use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Serialize, Deserialize)]
struct Cached {
    account: String,
    snapshot: Snapshot,
}

pub fn write_cache(file: &Path, account: &str, snapshot: &Snapshot) -> Result<(), String> {
    let data = serde_json::to_vec(&serde_json::json!({"account":account,"snapshot":snapshot})).map_err(|_| "Cache inválido.")?;
    let encrypted = platform::dpapi(&data, true)?;
    if let Some(parent) = file.parent() {
        std::fs::create_dir_all(parent).map_err(|_| "Não foi possível guardar o cache.")?;
    }
    std::fs::write(file, encrypted).map_err(|_| "Não foi possível guardar o cache.".into())
}

pub fn read_cache(file: &Path, account: &str) -> Option<Snapshot> {
    let input = std::fs::read(file).ok()?;
    let decrypted = platform::dpapi(&input, false).ok()?;
    let value: Cached = serde_json::from_slice(&decrypted).ok()?;
    (value.account == account).then_some(value.snapshot)
}

pub fn clear_cache(file: &Path) -> Result<(), String> {
    match std::fs::remove_file(file) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(_) => Err("Não foi possível limpar o cache.".into()),
    }
}

pub use platform::{forget, saved, store};

#[cfg(all(windows, test))]
mod tests {
    use super::platform::dpapi;

    #[test]
    fn dpapi_round_trip() {
        let plain = b"cache de teste";
        let sealed = dpapi(plain, true).expect("criptografia DPAPI");
        assert_ne!(plain.as_slice(), sealed);
        assert_eq!(dpapi(&sealed, false).expect("leitura DPAPI"), plain);
    }
}

#[cfg(windows)]
mod platform {
    use std::{ptr, slice};
    use windows_sys::Win32::{
        Foundation::LocalFree,
        Security::Cryptography::{CryptProtectData, CryptUnprotectData, CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN},
    };

    const TARGET: &str = "7x Intelligence/session";
    const SERVICE: &str = "7x Intelligence";

    fn entry(email: &str) -> Result<keyring::Entry, String> {
        keyring::Entry::new_with_target(TARGET, SERVICE, email).map_err(|_| "Cofre do Windows indisponível.".into())
    }

    fn account() -> Result<Option<String>, String> {
        match entry("7x")?.get_attributes() {
            Ok(attributes) => Ok(attributes.get("username").filter(|s| !s.is_empty()).cloned()),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(_) => Err("Não foi possível ler a sessão lembrada.".into()),
        }
    }

    pub fn saved() -> Result<Option<(String, String)>, String> {
        let Some(email) = account()? else { return Ok(None); };
        match entry(&email)?.get_secret() {
            Ok(token) => Ok(Some((email, String::from_utf8(token)
                .map_err(|_| "Sessão lembrada inválida.")?))),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(_) => Err("Não foi possível ler a sessão lembrada.".into()),
        }
    }

    pub fn store(email: &str, token: &str) -> Result<(), String> {
        entry(email)?.set_secret(token.as_bytes()).map_err(|_| "Não foi possível lembrar a sessão.".into())
    }

    pub fn forget() -> Result<(), String> {
        let Some(email) = account()? else { return Ok(()); };
        match entry(&email)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(_) => Err("Não foi possível limpar a sessão lembrada.".into()),
        }
    }

    pub fn dpapi(data: &[u8], encrypt: bool) -> Result<Vec<u8>, String> {
        let input = CRYPT_INTEGER_BLOB { cbData: u32::try_from(data.len()).map_err(|_| "Cache grande demais.")?, pbData: data.as_ptr().cast_mut() };
        let mut output = CRYPT_INTEGER_BLOB { cbData: 0, pbData: ptr::null_mut() };
        let okay = unsafe {
            let flags = CRYPTPROTECT_UI_FORBIDDEN;
            if encrypt {
                CryptProtectData(&input, ptr::null(), ptr::null(), ptr::null(), ptr::null(), flags, &mut output)
            } else {
                CryptUnprotectData(&input, ptr::null_mut(), ptr::null(), ptr::null(), ptr::null(), flags, &mut output)
            }
        };
        if okay == 0 || output.pbData.is_null() { return Err("Proteção do cache indisponível.".into()); }
        let result = unsafe {
            let value = slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
            ptr::write_bytes(output.pbData, 0, output.cbData as usize);
            LocalFree(output.pbData.cast());
            value
        };
        Ok(result)
    }
}

#[cfg(not(windows))]
mod platform {
    pub fn saved() -> Result<Option<(String, String)>, String> { Ok(None) }
    pub fn store(_: &str, _: &str) -> Result<(), String> { Err("Cofre disponível no Windows.".into()) }
    pub fn forget() -> Result<(), String> { Ok(()) }
    pub fn dpapi(_: &[u8], _: bool) -> Result<Vec<u8>, String> { Err("Cache disponível no Windows.".into()) }
}
