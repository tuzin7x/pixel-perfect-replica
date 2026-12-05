use reqwest::{Client, Method, StatusCode, Url};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::time::{Duration, Instant};
use tokio::sync::Mutex;

pub const ORIGIN: &str = "https://7x.70-34-199-35.sslip.io/";
const NO_ACCESS: &str = "Sua conta não tem acesso a esta área.";
const BAD_SESSION: &str = "Sessão inválida. Entre novamente.";
const EXPIRED_REFRESH: &str = "A sessão lembrada expirou. Entre com a senha.";
fn auth_error(message: &str) -> bool { message == NO_ACCESS || message == BAD_SESSION }

const APPROVAL: &str = "rest/v1/account_approvals?select=status&limit=1";
const DATASETS: &[(&str, &str)] = &[
    ("live", "rpc/sevenx_cito_match_board"),
    ("markets", "rpc/sevenx_bot_result_matches?p_market=true"),
    ("mind", "rpc/sevenx_bot_app_feed"),
    ("mindh", "rpc/sevenx_bot_app_history"),
    ("fix", "rpc/sevenx_integrity_board"),
    ("results", "rpc/sevenx_bot_dashboard"),
    ("ranks", "rpc/sevenx_cito_ranking"),
    ("sources", "rpc/sevenx_data_status"),
    ("elite", "elite_wallets?select=address,note,created_at&order=created_at.desc,address.asc&limit=100"),
    ("similar", "rpc/sevenx_bot_similar_v3"),
    ("notices", "notifications?select=id,title,body,created_at,read_at&order=created_at.desc&limit=25"),
];

#[derive(Deserialize)]
struct Tokens {
    access_token: String,
    refresh_token: String,
    expires_in: u64,
}

pub struct Session {
    pub email: String,
    access: String,
    refresh: String,
    expires: Instant,
    remembered: bool,
}

#[derive(Serialize, Deserialize, Default)]
pub struct Snapshot {
    pub data: BTreeMap<String, Vec<Value>>,
    pub error: String,
}

pub struct Backend {
    client: Client,
    session: Mutex<Option<Session>>,
    snapshot_lock: Mutex<()>,
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum LiveEvent {
    Ready,
    Offline,
    Quotes,
    Change,
    Frame { patch: Value },
}

fn live_event(kind: &str, data: &str) -> Option<LiveEvent> {
    match (kind, data) {
        ("ready", _) => Some(LiveEvent::Ready),
        ("change", "cito_live_odds") => Some(LiveEvent::Quotes),
        ("change", "matches" | "cito_polymarket_scope" | "fix_snapshots" | "sevenx_bot_decisions" | "wallet_trades" | "elite_wallets" | "shared_cache") => Some(LiveEvent::Change),
        ("match", data) if data.len() <= 16_000 => {
            let payload: Value = serde_json::from_str(data).ok()?;
            uuid::Uuid::parse_str(payload["id"].as_str()?).ok()?;
            let keys = ["id", "status", "map_name", "current_round", "round1", "round2", "bomb_planted",
                "captured_at", "map_seen_at", "round_clock", "round_clock_at", "bomb_detail", "players_at", "players"];
            let patch = keys.into_iter().filter_map(|key| payload.get(key).map(|value| (key.to_string(), value.clone()))).collect();
            Some(LiveEvent::Frame { patch: Value::Object(patch) })
        }
        _ => None,
    }
}

impl Backend {
    pub fn new() -> Self {
        Self {
            client: Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .connect_timeout(Duration::from_secs(6))
                .timeout(Duration::from_secs(25))
                .build()
                .expect("Cliente HTTPS"),
            session: Mutex::new(None),
            snapshot_lock: Mutex::new(()),
        }
    }

    async fn send(&self, method: Method, path: &str, bearer: Option<&str>, body: Option<Value>) -> Result<Value, String> {
        let base = Url::parse(ORIGIN).expect("URL fixa");
        let url = base.join(path).map_err(|_| "Endereço inválido.")?;
        if url.origin() != base.origin() {
            return Err("Endereço inválido.".into());
        }
        let mut request = self.client.request(method, url);
        if let Some(token) = bearer { request = request.bearer_auth(token); }
        if let Some(payload) = body { request = request.json(&payload); }
        let response = request.send().await.map_err(|_| "Não foi possível conectar ao 7x.")?;
        let status = response.status();
        if !status.is_success() {
            return Err(match status {
                StatusCode::UNAUTHORIZED => BAD_SESSION.into(),
                StatusCode::FORBIDDEN => NO_ACCESS.into(),
                StatusCode::BAD_REQUEST if path.contains("grant_type=password") => "Confira o e-mail e a senha da conta 7x.".into(),
                StatusCode::BAD_REQUEST if path.contains("grant_type=refresh_token") => EXPIRED_REFRESH.into(),
                _ => format!("O servidor retornou o código {}.", status.as_u16()),
            });
        }
        let bytes = response.bytes().await.map_err(|_| "Resposta incompleta.")?;
        if bytes.is_empty() { return Ok(Value::Null); }
        serde_json::from_slice(&bytes).map_err(|_| "Resposta inválida do servidor.".into())
    }

    async fn tokens(&self, resume: bool, payload: Value) -> Result<Tokens, String> {
        let grant = if resume { "refresh_token" } else { "password" };
        let value = self.send(Method::POST, &format!("auth/v1/token?grant_type={grant}"), None, Some(payload)).await?;
        serde_json::from_value(value).map_err(|_| "Sessão inválida.".into())
    }

    async fn approved(&self, access: &str) -> Result<(), String> {
        let rows = self.send(Method::GET, APPROVAL, Some(access), None).await?;
        if rows.get(0).and_then(|r| r.get("status")).and_then(Value::as_str) == Some("approved") {
            Ok(())
        } else {
            Err("Sua conta aguarda aprovação.".into())
        }
    }

    pub async fn authenticate(&self, email: String, secret: String, resume: bool, remember: bool) -> Result<String, String> {
        let mut session = self.session.lock().await;
        let payload = if resume { json!({"refresh_token": secret}) } else { json!({"email": email, "password": secret}) };
        let tokens = match self.tokens(resume, payload).await {
            Ok(tokens) => tokens,
            Err(err) => {
                if resume && (err == EXPIRED_REFRESH || auth_error(&err)) {
                    let _ = crate::vault::forget();
                }
                return Err(err);
            }
        };
        self.approved(&tokens.access_token).await?;
        if remember {
            crate::vault::store(&email, &tokens.refresh_token)?;
        } else {
            crate::vault::forget()?;
        }
        *session = Some(Session {
            email: email.clone(), access: tokens.access_token, refresh: tokens.refresh_token, remembered: remember,
            expires: Instant::now() + Duration::from_secs(tokens.expires_in.saturating_sub(45)),
        });
        Ok(email)
    }

    async fn active(&self) -> Result<(String, String), String> {
        let mut lock = self.session.lock().await;
        let s = lock.as_mut().ok_or_else(|| "Entre com a conta 7x.".to_string())?;
        if Instant::now() >= s.expires {
            let tokens = match self.tokens(true, json!({"refresh_token": s.refresh})).await {
                Ok(tokens) => tokens,
                Err(err) => {
                    if err == EXPIRED_REFRESH || auth_error(&err) {
                        if s.remembered { let _ = crate::vault::forget(); }
                        *lock = None;
                    }
                    return Err(err);
                }
            };
            self.approved(&tokens.access_token).await?;
            s.access = tokens.access_token;
            s.refresh = tokens.refresh_token;
            s.expires = Instant::now() + Duration::from_secs(tokens.expires_in.saturating_sub(45));
            if s.remembered { crate::vault::store(&s.email, &s.refresh)?; }
        }
        Ok((s.email.clone(), s.access.clone()))
    }

    pub async fn snapshot(&self, cache: &std::path::Path) -> Result<Snapshot, String> {
        let _request = self.snapshot_lock.lock().await;
        let (account, token) = self.active().await?;
        let mut snapshot = crate::vault::read_cache(cache, &account).unwrap_or_default();
        snapshot.error.clear();
        type DatasetResult = Option<(String, Result<Value, String>)>;
        let mut ordered: Vec<DatasetResult> = Vec::new();
        // Todas as fontes em paralelo (são 10 consultas leves).
        for batch in DATASETS.chunks(DATASETS.len()) {
            let mut pending = tokio::task::JoinSet::new();
            for &(name, resource) in batch {
                let client = self.client.clone();
                let token = token.clone();
                pending.spawn(async move {
                    let session = Backend { client, session: Mutex::new(None), snapshot_lock: Mutex::new(()) };
                    let path = format!("rest/v1/{resource}");
                    let mut value = session.send(Method::GET, &path, Some(&token), None).await;
                    for _ in 0..2 {
                        if !matches!(&value, Err(m) if !auth_error(m)) { break; }
                        tokio::time::sleep(std::time::Duration::from_millis(700)).await;
                        value = session.send(Method::GET, &path, Some(&token), None).await;
                    }
                    (name.to_string(), value)
                });
            }
            while let Some(result) = pending.join_next().await { ordered.push(result.ok()); }
        }
        let mut failed = false;
        for item in ordered {
            match item {
                Some((key, Ok(Value::Array(data)))) => { snapshot.data.insert(key, data); }
                Some((key, Ok(v @ Value::Object(_)))) => { snapshot.data.insert(key, vec![v]); }
                Some((key, Ok(Value::Null))) => { snapshot.data.insert(key, vec![]); }
                Some((_, Err(message))) if auth_error(&message) => {
                    crate::vault::clear_cache(cache)?;
                    return Err(message);
                }
                _ => failed = true,
            }
        }
        if failed { snapshot.error = "Algumas fontes estão indisponíveis. Exibindo o último dado salvo.".into(); }
        if self.session.lock().await.as_ref().is_some_and(|s| s.email == account && s.access == token) {
            crate::vault::write_cache(cache, &account, &snapshot)?;
        } else {
            return Err("A sessão foi encerrada.".into());
        }
        Ok(snapshot)
    }

    pub async fn room(&self, id: uuid::Uuid) -> Result<Value, String> {
        let (_, token) = self.active().await?;
        let result = self.send(Method::GET, &format!("rest/v1/rpc/sevenx_cito_match_room?fixture={id}"), Some(&token), None).await?;
        let mut detail = result.get(0).filter(|value| value.is_object()).cloned().unwrap_or_else(|| json!({}));
        if let Ok(analysis) = self.send(Method::GET, &format!("rest/v1/rpc/sevenx_bot_app_feed?p_fixture={id}"), Some(&token), None).await {
            detail["bot_analysis"] = analysis;
        }
        Ok(detail)
    }

    pub async fn live_board(&self) -> Result<Value, String> {
        let (_, token) = self.active().await?;
        self.send(Method::GET, "rest/v1/rpc/sevenx_cito_match_board", Some(&token), None).await
    }

    pub async fn integrity(&self, id: uuid::Uuid) -> Result<Value, String> {
        let (_, token) = self.active().await?;
        let result = self.send(Method::GET, &format!("rest/v1/rpc/sevenx_integrity_decision?p_match={id}"), Some(&token), None).await?;
        Ok(result.get(0).cloned().unwrap_or_else(|| json!({})))
    }

    pub async fn team_odd_profiles(&self) -> Result<Value, String> {
        let (_, token) = self.active().await?;
        self.send(Method::GET, "rest/v1/rpc/sevenx_team_odd_profiles", Some(&token), None).await
    }

    pub async fn deepweb_board(&self) -> Result<Value, String> {
        let (_, token) = self.active().await?;
        self.send(Method::GET, "rest/v1/rpc/sevenx_deepweb_board", Some(&token), None).await
    }

    pub async fn events(&self, channel: &tauri::ipc::Channel<LiveEvent>) -> Result<(), String> {
        let (_, token) = self.active().await?;
        let mut stream = self.client.get(format!("{ORIGIN}events")).bearer_auth(token)
            .header(reqwest::header::ACCEPT, "text/event-stream")
            .timeout(Duration::from_secs(200)).send().await.map_err(|_| "Canal ao vivo indisponível.")?;
        let mime = stream.headers().get(reqwest::header::CONTENT_TYPE).and_then(|value| value.to_str().ok());
        if !stream.status().is_success() || !mime.is_some_and(|mime| mime.starts_with("text/event-stream")) {
            return Err("Canal ao vivo indisponível.".into());
        }
        let mut line = Vec::new();
        let mut kind = String::new();
        let mut data = String::new();
        while let Some(chunk) = stream.chunk().await.map_err(|_| "Canal ao vivo interrompido.")? {
            for &byte in chunk.iter() {
                if byte != b'\n' {
                    if line.len() == 32_768 { return Err("Evento ao vivo acima do limite.".into()); }
                    line.push(byte);
                    continue;
                }
                let text = std::str::from_utf8(&line).unwrap_or_default().trim_end_matches('\r');
                if text.is_empty() {
                    if let Some(event) = live_event(&kind, &data) { channel.send(event).map_err(|_| "Janela fechada.")?; }
                    kind.clear();
                    data.clear();
                } else if let Some(value) = text.strip_prefix("event:") {
                    kind = value.trim_start().to_owned();
                } else if let Some(value) = text.strip_prefix("data:") {
                    // SSE: várias linhas data: no mesmo evento são unidas com quebra de linha.
                    if !data.is_empty() { data.push('\n'); }
                    if data.len() + value.len() > 32_768 { return Err("Evento ao vivo acima do limite.".into()); }
                    data.push_str(value.strip_prefix(' ').unwrap_or(value));
                }
                line.clear();
            }
        }
        Ok(())
    }

    pub async fn watch(&self, id: uuid::Uuid) -> Result<(), String> {
        let (_, token) = self.active().await?;
        self.send(Method::POST, "rest/v1/rpc/sevenx_cito_watch_fixture", Some(&token), Some(json!({"fixture": id.to_string()}))).await?;
        Ok(())
    }

    pub async fn streams(&self, id: uuid::Uuid, request: bool) -> Result<Value, String> {
        let (_, token) = self.active().await?;
        let value = if request {
            self.send(Method::POST, "rest/v1/rpc/sevenx_streams_refresh", Some(&token), Some(json!({"fixture":id.to_string()}))).await?
        } else {
            self.send(Method::GET, &format!("rest/v1/rpc/sevenx_streams_status?fixture={id}"), Some(&token), None).await?
        };
        Ok(value.get(0).cloned().unwrap_or_else(|| json!({})))
    }

    pub async fn add_elite(&self, address: &str, note: &str) -> Result<(), String> {
        if address.len() != 42 || !address.starts_with("0x") || !address.as_bytes()[2..].iter().all(u8::is_ascii_hexdigit) || note.chars().count() > 120 {
            return Err("Carteira ou apelido inválido.".into());
        }
        let (_, token) = self.active().await?;
        self.send(Method::POST, "rest/v1/rpc/sevenx_bot_add_elite", Some(&token), Some(json!({"p_address":address,"p_note":note}))).await?;
        Ok(())
    }

    pub async fn remove_elite(&self, address: &str) -> Result<(), String> {
        if address.len() != 42 || !address.starts_with("0x") || !address.as_bytes()[2..].iter().all(u8::is_ascii_hexdigit) {
            return Err("Carteira inválida.".into());
        }
        let (_, token) = self.active().await?;
        self.send(Method::POST, "rest/v1/rpc/sevenx_bot_remove_elite", Some(&token), Some(json!({"p_address":address}))).await?;
        Ok(())
    }

    pub async fn sign_out(&self, cache: &std::path::Path) -> Result<(), String> {
        let _request = self.snapshot_lock.lock().await;
        let mut lock = self.session.lock().await;
        let session = lock.take();
        crate::vault::forget()?;
        crate::vault::clear_cache(cache)?;
        if let Some(s) = session {
            let _ = self.send(Method::POST, "auth/v1/logout?scope=local", Some(&s.access), None).await;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::{live_event, LiveEvent};

    #[test]
    fn live_channel_ignores_unknown_datasets_and_fields() {
        assert_eq!(live_event("change", "sevenx_bot_calls"), None);
        assert_eq!(live_event("change", "cito_live_odds"), Some(LiveEvent::Quotes));
        let event = live_event("match", r#"{"id":"cdae307b-2975-4fdc-9216-66bc29ffcd8b","round1":7,"private_field":"ignored"}"#);
        let Some(LiveEvent::Frame { patch }) = event else { panic!("Delta inválido") };
        assert_eq!(patch["round1"], 7);
        assert!(patch.get("private_field").is_none());
    }
}
