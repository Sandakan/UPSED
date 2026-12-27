use crate::protocol::ProtocolError;
use crate::serial::adapter::SerialTransport;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use serialport::SerialPort;
use std::io::{BufRead, BufReader, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::Emitter;
use tungstenite::protocol::WebSocket;
use tungstenite::Message;

pub const BRIDGE_SERIAL_BAUD: u32 = 115200;
pub const BRIDGE_DEFAULT_WS_PORT: u16 = 81;
pub const BRIDGE_DEFAULT_MDNS_HOST: &str = "upsed-bridge.local";
pub const MIN_SUPPORTED_BRIDGE_FW: &str = "1.0.0";
pub const MIN_DIAGNOSTICS_BRIDGE_FW: &str = "1.9.0";
pub const VALID_BRIDGE_UPS_BAUDS: &[u32] =
    &[1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200];

fn default_ups_baud() -> u32 {
    2400
}

pub fn validate_bridge_ups_baud(baud: u32) -> Result<u32, ProtocolError> {
    if VALID_BRIDGE_UPS_BAUDS.contains(&baud) {
        Ok(baud)
    } else {
        Err(ProtocolError::InvalidParameter(format!(
            "Unsupported ESP32 bridge UPS UART1 baud rate '{}' (allowed: {:?})",
            baud, VALID_BRIDGE_UPS_BAUDS
        )))
    }
}

pub fn parse_version_triplet(s: &str) -> Vec<u32> {
    let clean = s.trim_start_matches(|c: char| !c.is_ascii_digit());
    clean
        .split('.')
        .filter_map(|p| p.split('-').next().and_then(|num| num.parse().ok()))
        .collect()
}

pub fn is_bridge_fw_compatible(fw: &str, min_supported: &str) -> bool {
    let fw_parts = parse_version_triplet(fw);
    let min_parts = parse_version_triplet(min_supported);
    if fw_parts.is_empty() || min_parts.is_empty() {
        return false;
    }
    fw_parts >= min_parts
}

/// Connected client session tracked on the ESP32 Hardware Bridge.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct BridgeClientInfo {
    pub id: String,
    pub medium: String,
    pub ip: String,
    pub connected_sec: u64,
    pub req_count: u64,
}

/// Status snapshot returned by the ESP32-S3 Hardware Bridge (`bridge.ping` / `bridge.getStatus`).
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct BridgeStatus {
    #[serde(default)]
    pub bridge: String,
    #[serde(default)]
    pub fw: String,
    #[serde(default)]
    pub mac: String,
    #[serde(default)]
    pub mode: String,
    #[serde(default)]
    pub wifi_connected: bool,
    #[serde(default)]
    pub ssid: String,
    #[serde(default)]
    pub ip: String,
    #[serde(default = "default_hostname")]
    pub hostname: String,
    #[serde(default = "default_ws_port")]
    pub ws_port: u16,
    #[serde(default)]
    pub rssi: i32,
    #[serde(default)]
    pub wifi_last_error: String,
    #[serde(default)]
    pub log_seq: u64,
    #[serde(default)]
    pub backlog_records: usize,
    #[serde(default)]
    pub backlog_capacity: usize,
    #[serde(default)]
    pub backlog_oldest_ts: u64,
    #[serde(default)]
    pub backlog_newest_ts: u64,
    #[serde(default)]
    pub backlog_latest_seq: u64,
    #[serde(default)]
    pub psram_active: bool,
    #[serde(default)]
    pub psram_free: usize,
    #[serde(default)]
    pub uptime_sec: u64,
    /// Populated by Rust to indicate whether the active link is `"usb"` or `"websocket"`.
    #[serde(default)]
    pub active_transport: String,
    #[serde(default = "default_min_fw")]
    pub min_supported_fw: String,
    #[serde(default = "default_compatible")]
    pub is_compatible: bool,
    #[serde(default)]
    pub tuya_enabled: bool,
    #[serde(default)]
    pub tuya_connected: bool,
    #[serde(default)]
    pub tuya_state: String,
    #[serde(default)]
    pub tuya_retry_count: u32,
    #[serde(default)]
    pub tuya_next_retry_sec: u32,
    #[serde(default)]
    pub tuya_region: String,
    #[serde(default)]
    pub tuya_last_error: String,

    // Real-Time Clock (RTC) Telemetry
    #[serde(default)]
    pub rtc_ts: u64,
    #[serde(default)]
    pub rtc_iso: String,
    #[serde(default)]
    pub time_synced: bool,
    #[serde(default)]
    pub time_source: String,
    #[serde(default)]
    pub tz_offset_min: i32,

    // Multi-Client Telemetry
    #[serde(default)]
    pub ws_clients: usize,
    #[serde(default)]
    pub usb_client_active: bool,
    #[serde(default)]
    pub connected_clients: Vec<BridgeClientInfo>,

    // Command Cache Telemetry
    #[serde(default)]
    pub cache_hits: u64,
    #[serde(default)]
    pub cache_misses: u64,
    #[serde(default)]
    pub cache_entries: usize,
    #[serde(default)]
    pub cache_capacity: usize,
    #[serde(default)]
    pub cache_ttl_ms: u64,

    // Hardware LED Illumination Policy
    #[serde(default)]
    pub night_mode_active: bool,
    #[serde(default)]
    pub night_mode_enabled: bool,
    #[serde(default = "default_dimmed")]
    pub night_mode_type: String,
    #[serde(default = "default_ten")]
    pub night_dim_pct: u8,
    #[serde(default = "default_true")]
    pub night_wake_alert: bool,
    #[serde(default = "default_night_start")]
    pub night_start_min: u16,
    #[serde(default = "default_night_end")]
    pub night_end_min: u16,
    #[serde(default)]
    pub night_override: i8,
    #[serde(default)]
    pub proxy_stealth_active: bool,
    #[serde(default)]
    pub proxy_stealth_enabled: bool,
    #[serde(default = "default_dimmed")]
    pub proxy_stealth_type: String,
    #[serde(default = "default_ten")]
    pub proxy_stealth_dim_pct: u8,

    // UPS UART1 Baud Rate & Diagnostics Mode Telemetry (v1.9.0+)
    #[serde(default = "default_ups_baud")]
    pub ups_baud: u32,
    #[serde(default = "default_ups_baud")]
    pub saved_ups_baud: u32,
    #[serde(default)]
    pub diagnostics_active: bool,
    #[serde(default)]
    pub diagnostics_remaining_sec: u64,
}

/// Lease metadata returned by `bridge.enterDiagnostics` / `bridge.renewDiagnostics`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BridgeDiagnosticsLease {
    pub diag_token: String,
    pub lease_ms: u64,
    #[serde(default = "default_ups_baud")]
    pub ups_baud: u32,
    #[serde(default = "default_ups_baud")]
    pub saved_ups_baud: u32,
}

/// Configuration and live state of the ESP32-S3 TuyaLink MQTT Controller.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TuyaBridgeConfig {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default = "default_tuya_region")]
    pub region: String,
    #[serde(default)]
    pub broker: String,
    #[serde(default)]
    pub product_id: String,
    #[serde(default)]
    pub device_id: String,
    #[serde(default)]
    pub device_secret: String,
    #[serde(default)]
    pub has_secret: bool,
    #[serde(default = "default_tuya_off_mode")]
    pub off_mode: String,
    #[serde(default = "default_tuya_interlock")]
    pub interlock_pct: u32,
    #[serde(default)]
    pub connected: bool,
    #[serde(default)]
    pub state: String,
    #[serde(default)]
    pub retry_count: u32,
    #[serde(default)]
    pub next_retry_sec: u32,
    #[serde(default)]
    pub last_error: String,
    #[serde(default)]
    pub output_enabled: bool,
    #[serde(default)]
    pub pc_online: bool,
    #[serde(default)]
    pub published: bool,
    #[serde(default = "default_tuya_report_profile")]
    pub report_profile: String,
    #[serde(default = "default_tuya_heartbeat_sec")]
    pub heartbeat_sec: u32,
    #[serde(default)]
    pub messages_today: u32,
    #[serde(default)]
    pub messages_session: u32,
    #[serde(default)]
    pub last_publish_reason: String,
    #[serde(default)]
    pub last_publish_age_sec: u32,
}

fn default_tuya_region() -> String {
    "eu".to_string()
}

fn default_tuya_off_mode() -> String {
    "SOFF".to_string()
}

fn default_tuya_interlock() -> u32 {
    8
}

fn default_tuya_report_profile() -> String {
    "eco".to_string()
}

fn default_tuya_heartbeat_sec() -> u32 {
    900
}

/// Validate TuyaLink reporting parameters before transmitting to the ESP32 bridge.
pub fn validate_tuya_reporting_params(
    report_profile: &str,
    heartbeat_sec: u32,
    interlock_pct: u32,
) -> Result<(&'static str, u32), ProtocolError> {
    let profile = match report_profile.trim() {
        "" | "eco" => "eco",
        "balanced" => "balanced",
        "live" => "live",
        other => {
            return Err(ProtocolError::InvalidParameter(format!(
                "Invalid Tuya report_profile '{}' (expected 'eco', 'balanced', or 'live')",
                other
            )));
        }
    };

    let hb = if heartbeat_sec == 0 {
        900
    } else if (30..=3600).contains(&heartbeat_sec) {
        heartbeat_sec
    } else {
        return Err(ProtocolError::InvalidParameter(format!(
            "Tuya heartbeat_sec {} out of safe range (30..=3600 seconds)",
            heartbeat_sec
        )));
    };

    if !(1..=50).contains(&interlock_pct) {
        return Err(ProtocolError::InvalidParameter(format!(
            "Tuya interlock_pct {} out of safe range (1..=50%)",
            interlock_pct
        )));
    }

    Ok((profile, hb))
}

impl BridgeStatus {
    pub fn enrich_compatibility(&mut self) {
        self.min_supported_fw = MIN_SUPPORTED_BRIDGE_FW.to_string();
        self.is_compatible = is_bridge_fw_compatible(&self.fw, MIN_SUPPORTED_BRIDGE_FW);
    }
}

fn default_min_fw() -> String {
    MIN_SUPPORTED_BRIDGE_FW.to_string()
}

fn default_compatible() -> bool {
    true
}

fn default_hostname() -> String {
    BRIDGE_DEFAULT_MDNS_HOST.to_string()
}

fn default_ws_port() -> u16 {
    BRIDGE_DEFAULT_WS_PORT
}

fn default_dimmed() -> String {
    "dimmed".to_string()
}

fn default_ten() -> u8 {
    10
}

fn default_true() -> bool {
    true
}

fn default_night_start() -> u16 {
    1320
}

fn default_night_end() -> u16 {
    420
}

/// Illumination policy settings for the ESP32-S3 hardware bridge.
#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct BridgeIlluminationConfig {
    #[serde(default)]
    pub night_enabled: bool,
    #[serde(default = "default_dimmed")]
    pub night_type: String,
    #[serde(default = "default_ten")]
    pub night_dim_pct: u8,
    #[serde(default = "default_true")]
    pub night_wake_alert: bool,
    #[serde(default = "default_night_start")]
    pub night_start_min: u16,
    #[serde(default = "default_night_end")]
    pub night_end_min: u16,
    #[serde(default)]
    pub stealth_enabled: bool,
    #[serde(default = "default_dimmed")]
    pub stealth_type: String,
    #[serde(default = "default_ten")]
    pub stealth_dim_pct: u8,
}

/// Offline telemetry record deserialized from the ESP32's MessagePack PSRAM ring buffer.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BridgeBacklogRecord {
    #[serde(default)]
    pub seq: Option<u64>,
    pub ts: u64,
    pub raw: String,
}

/// Real-time diagnostic log entry streamed from the ESP32 or Rust Bridge subsystem.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BridgeLogEntry {
    pub seq: u64,
    pub ms: u64,
    pub level: String,
    pub msg: String,
    pub timestamp: String,
    pub source: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bridge_port: Option<String>,
}

/// Discovered 2.4GHz Wi-Fi network from the ESP32 scan.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WifiScanNetwork {
    pub ssid: String,
    pub rssi: i32,
    pub open: bool,
    pub channel: i32,
}

/// Result of testing a WebSocket connection.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WsTestResult {
    pub reachable: bool,
    pub host: String,
    pub port: u16,
    pub latency_ms: u64,
    pub status: Option<BridgeStatus>,
    pub error: Option<String>,
}

/// Lease metadata returned when entering on-demand OTA mode.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct OtaLeaseInfo {
    pub port: u16,
    pub ip: String,
    pub lease_ms: u64,
    pub ota_token: Option<String>,
    pub pending_approval: bool,
    pub approval_timeout_sec: u64,
}

/// Real-time event broadcasting the active transport medium (USB CDC vs Wi-Fi WebSocket).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TransportStatusEvent {
    pub port_name: String,
    pub active_transport: String, // "usb" or "websocket"
    pub ip: Option<String>,
    pub host: Option<String>,
}

pub fn emit_transport_status(port_name: &str, active_transport: &str, ip: Option<&str>) {
    if let Some(app) = get_bridge_app_handle() {
        let _ = app.emit(
            "ups-transport-status",
            &TransportStatusEvent {
                port_name: port_name.to_string(),
                active_transport: active_transport.to_string(),
                ip: ip.map(|s| s.to_string()),
                host: ip.map(|s| s.to_string()),
            },
        );
    }
}

/// Real-time event emitted when another connected client executes a command on the shared bridge.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BridgeCmdExecutedEvent {
    pub cmd: String,
    pub source: String,
    pub ts: u64,
}

pub fn emit_bridge_cmd_executed(cmd: &str, source: &str, ts: u64) {
    if let Some(app) = get_bridge_app_handle() {
        let _ = app.emit(
            "ups-bridge-cmd-executed",
            &BridgeCmdExecutedEvent {
                cmd: cmd.to_string(),
                source: source.to_string(),
                ts,
            },
        );
    }
}

// Real-time event emitted when telemetry state edge transitions or urgent events occur
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BridgeStateChangedEvent {
    pub raw: String,
    pub reason: String,
    #[serde(default)]
    pub is_urgent: bool,
    #[serde(default)]
    pub ts: u64,
}

pub fn emit_bridge_state_changed(event: &BridgeStateChangedEvent) {
    if let Some(app) = get_bridge_app_handle() {
        let _ = app.emit("ups-bridge-state-changed", event);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BridgeRejectedEvent {
    pub reason: String,
    pub message: String,
    pub active_clients: u64,
    pub max_clients: u64,
    pub host: String,
}

static LAST_REJECTION_EMIT: OnceLock<Mutex<Option<Instant>>> = OnceLock::new();

pub fn emit_bridge_rejected(event: &BridgeRejectedEvent) {
    let lock = LAST_REJECTION_EMIT.get_or_init(|| Mutex::new(None));
    let should_emit = if let Ok(mut guard) = lock.lock() {
        let allow = guard
            .map(|t| t.elapsed() >= Duration::from_secs(10))
            .unwrap_or(true);
        if allow {
            *guard = Some(Instant::now());
        }
        allow
    } else {
        true
    };

    if should_emit {
        if let Some(app) = get_bridge_app_handle() {
            let _ = app.emit("upsed://bridge-rejected", event);
        }
    }
}

// Global buffer for recent Bridge diagnostic logs (capacity: 250)
static BRIDGE_LOG_BUFFER: OnceLock<Mutex<Vec<BridgeLogEntry>>> = OnceLock::new();
static BRIDGE_APP_HANDLE: OnceLock<tauri::AppHandle> = OnceLock::new();
static GLOBAL_LAST_ACK_SEQ: AtomicU64 = AtomicU64::new(0);
static GLOBAL_URGENT_FAST_POLL: AtomicBool = AtomicBool::new(true);
static GLOBAL_HOST_POLL_SEC: AtomicU64 = AtomicU64::new(10);

pub fn set_bridge_runtime_settings(urgent_fast_poll: bool, host_poll_sec: u64) {
    GLOBAL_URGENT_FAST_POLL.store(urgent_fast_poll, Ordering::Relaxed);
    GLOBAL_HOST_POLL_SEC.store(host_poll_sec, Ordering::Relaxed);
}

pub fn get_bridge_runtime_settings() -> (bool, u64) {
    (
        GLOBAL_URGENT_FAST_POLL.load(Ordering::Relaxed),
        GLOBAL_HOST_POLL_SEC.load(Ordering::Relaxed),
    )
}

pub fn set_bridge_app_handle(handle: tauri::AppHandle) {
    let _ = BRIDGE_APP_HANDLE.set(handle);
}

pub fn get_bridge_app_handle() -> Option<&'static tauri::AppHandle> {
    BRIDGE_APP_HANDLE.get()
}

pub fn get_bridge_log_buffer() -> &'static Mutex<Vec<BridgeLogEntry>> {
    BRIDGE_LOG_BUFFER.get_or_init(|| Mutex::new(Vec::with_capacity(250)))
}

pub fn push_bridge_log(entry: BridgeLogEntry) {
    if let Ok(mut buf) = get_bridge_log_buffer().lock() {
        // Deduplicate incoming ESP32-FW notifications: if this sequence number is already recorded with identical text, skip
        if entry.source == "ESP32-FW"
            && entry.seq > 0
            && buf
                .iter()
                .any(|existing| existing.bridge_port == entry.bridge_port && existing.seq == entry.seq && existing.msg == entry.msg)
        {
            return;
        }

        match entry.level.as_str() {
            "DEBUG" => tracing::debug!("[{}] {}", entry.source, entry.msg),
            "WARN" => tracing::warn!("[{}] {}", entry.source, entry.msg),
            "ERROR" => tracing::error!("[{}] {}", entry.source, entry.msg),
            _ => tracing::info!("[{}] {}", entry.source, entry.msg),
        }

        if let Some(app) = get_bridge_app_handle() {
            let _ = app.emit("upsed://bridge-log", &entry);
        }

        if buf.len() >= 250 {
            buf.remove(0);
        }
        buf.push(entry);
    }
}

pub fn get_all_bridge_logs() -> Vec<BridgeLogEntry> {
    if let Ok(buf) = get_bridge_log_buffer().lock() {
        buf.clone()
    } else {
        Vec::new()
    }
}

/// Dual-Mode ESP32 Hardware Bridge Transport (`SerialTransport` implementation).
pub struct BridgeTransport {
    port_identifier: String,
    serial_port_name: Option<String>,
    serial_port: Option<Box<dyn SerialPort>>,
    ws_host: Option<String>,
    fallback_ws_host: Option<String>,
    ws_port: u16,
    ws_socket: Option<WebSocket<TcpStream>>,
    active_medium: String,
    next_rpc_id: u64,
    last_status: Arc<Mutex<Option<BridgeStatus>>>,
    last_lan_sweep: Option<Instant>,
}

impl BridgeTransport {
    pub fn open(
        port_identifier: &str,
        fallback_ws_host: Option<String>,
    ) -> Result<Self, ProtocolError> {
        let clean_fallback = fallback_ws_host.filter(|s| !s.trim().is_empty());
        push_bridge_log(BridgeLogEntry {
            seq: 0,
            ms: 0,
            level: "INFO".into(),
            msg: format!(
                "Opening BridgeTransport for '{}' (fallback host: {:?})",
                port_identifier, clean_fallback
            ),
            timestamp: chrono::Utc::now().to_rfc3339(),
            source: "BRIDGE-RPC".into(),
            bridge_port: None,
        });

        let mut serial_port_name = None;
        let mut ws_host = clean_fallback.clone();
        let mut ws_port = BRIDGE_DEFAULT_WS_PORT;

        if let Some(ws_target) = port_identifier.strip_prefix("BRIDGE:WS:") {
            let (host, port) = parse_host_port(ws_target, BRIDGE_DEFAULT_WS_PORT);
            ws_host = Some(host);
            ws_port = port;
        } else if let Some(target) = port_identifier.strip_prefix("BRIDGE:") {
            let upper = target.to_ascii_uppercase();
            if upper.starts_with("COM") || target.starts_with("/dev/") || upper.starts_with("TTY") {
                serial_port_name = Some(target.to_string());
            } else {
                let (host, port) = parse_host_port(target, BRIDGE_DEFAULT_WS_PORT);
                ws_host = Some(host);
                ws_port = port;
            }
        } else {
            serial_port_name = Some(port_identifier.to_string());
        }

        let initial_medium = if serial_port_name.is_some() {
            "usb".to_string()
        } else {
            "websocket".to_string()
        };

        let mut transport = Self {
            port_identifier: port_identifier.to_string(),
            serial_port_name,
            serial_port: None,
            ws_host,
            fallback_ws_host: clean_fallback,
            ws_port,
            ws_socket: None,
            active_medium: initial_medium,
            next_rpc_id: 1,
            last_status: Arc::new(Mutex::new(None)),
            last_lan_sweep: None,
        };

        let status = transport.ping()?;
        emit_transport_status(
            &transport.port_identifier,
            &status.active_transport,
            transport.ws_host.as_deref(),
        );
        push_bridge_log(BridgeLogEntry {
            seq: 0,
            ms: 0,
            level: "INFO".into(),
            msg: format!(
                "BridgeTransport connected via {}! (ESP32 MAC: {}, IP: {}, Mode: {})",
                status.active_transport, status.mac, status.ip, status.mode
            ),
            timestamp: chrono::Utc::now().to_rfc3339(),
            source: "BRIDGE-RPC".into(),
            bridge_port: None,
        });

        Ok(transport)
    }

    /// Force-closes any active WebSocket or serial handles and clears LAN sweep throttling
    /// so the next RPC immediately establishes a fresh transport connection.
    pub fn reset_socket(&mut self) {
        if self.ws_socket.is_some() {
            tracing::info!(
                "[BRIDGE-RPC] Force-closing stale WebSocket connection for '{}'",
                self.port_identifier
            );
            self.ws_socket = None;
        }
        if self.serial_port.is_some() {
            tracing::info!(
                "[BRIDGE-RPC] Force-resetting serial port handle for '{}'",
                self.port_identifier
            );
            self.serial_port = None;
        }
        self.last_lan_sweep = None;
    }

    pub fn last_status_handle(&self) -> Arc<Mutex<Option<BridgeStatus>>> {
        self.last_status.clone()
    }

    pub fn bridge_mac(&self) -> Option<String> {
        self.last_status
            .lock()
            .ok()?
            .as_ref()
            .map(|s| s.mac.clone())
    }

    pub fn active_medium(&self) -> &str {
        &self.active_medium
    }

    pub fn ws_host(&self) -> Option<String> {
        self.ws_host.clone()
    }

    pub fn ping(&mut self) -> Result<BridgeStatus, ProtocolError> {
        let (val, medium) = self.call_rpc("bridge.ping", json!({}))?;
        let mut status: BridgeStatus = serde_json::from_value(val).map_err(|e| {
            ProtocolError::ParseError(format!("Invalid bridge.ping payload: {}", e))
        })?;
        status.active_transport = medium;
        status.enrich_compatibility();

        if status.wifi_connected && !status.ip.is_empty() {
            self.ws_host = Some(status.ip.clone());
            self.ws_port = if status.ws_port > 0 {
                status.ws_port
            } else {
                BRIDGE_DEFAULT_WS_PORT
            };
        }

        if let Ok(mut guard) = self.last_status.lock() {
            *guard = Some(status.clone());
        }
        Ok(status)
    }

    pub fn set_wifi(&mut self, ssid: &str, pass: &str) -> Result<BridgeStatus, ProtocolError> {
        push_bridge_log(BridgeLogEntry {
            seq: 0,
            ms: 0,
            level: "INFO".into(),
            msg: format!("Pushing Wi-Fi configuration for SSID: '{}'", ssid),
            timestamp: chrono::Utc::now().to_rfc3339(),
            source: "BRIDGE-RPC".into(),
            bridge_port: None,
        });

        let (val, medium) = self.call_rpc_with_timeout(
            "bridge.setWifi",
            json!({ "ssid": ssid, "pass": pass }),
            Duration::from_secs(14),
        )?;

        let mut status: BridgeStatus = serde_json::from_value(val).map_err(|e| {
            ProtocolError::ParseError(format!("Invalid bridge.setWifi payload: {}", e))
        })?;
        status.active_transport = medium;
        status.enrich_compatibility();

        if status.wifi_connected && !status.ip.is_empty() {
            self.ws_host = Some(status.ip.clone());
            push_bridge_log(BridgeLogEntry {
                seq: 0,
                ms: 0,
                level: "INFO".into(),
                msg: format!(
                    "Wi-Fi connected! ESP32 IP is {}, WebSocket ready on port {}",
                    status.ip, status.ws_port
                ),
                timestamp: chrono::Utc::now().to_rfc3339(),
                source: "BRIDGE-RPC".into(),
                bridge_port: None,
            });
        } else {
            push_bridge_log(BridgeLogEntry {
                seq: 0,
                ms: 0,
                level: "WARN".into(),
                msg: format!(
                    "Wi-Fi did not connect immediately: {}",
                    status.wifi_last_error
                ),
                timestamp: chrono::Utc::now().to_rfc3339(),
                source: "BRIDGE-RPC".into(),
                bridge_port: None,
            });
        }

        if let Ok(mut guard) = self.last_status.lock() {
            *guard = Some(status.clone());
        }
        Ok(status)
    }

    pub fn scan_wifi(&mut self) -> Result<Vec<WifiScanNetwork>, ProtocolError> {
        push_bridge_log(BridgeLogEntry {
            seq: 0,
            ms: 0,
            level: "INFO".into(),
            msg: "Requesting ESP32 2.4GHz Wi-Fi scan...".into(),
            timestamp: chrono::Utc::now().to_rfc3339(),
            source: "BRIDGE-RPC".into(),
            bridge_port: None,
        });

        let (val, _) =
            self.call_rpc_with_timeout("bridge.scanWifi", json!({}), Duration::from_secs(10))?;

        let networks: Vec<WifiScanNetwork> = val
            .get("networks")
            .cloned()
            .and_then(|arr| serde_json::from_value(arr).ok())
            .unwrap_or_default();

        push_bridge_log(BridgeLogEntry {
            seq: 0,
            ms: 0,
            level: "INFO".into(),
            msg: format!("Wi-Fi scan returned {} networks", networks.len()),
            timestamp: chrono::Utc::now().to_rfc3339(),
            source: "BRIDGE-RPC".into(),
            bridge_port: None,
        });

        Ok(networks)
    }

    pub fn sync_backlog(
        &mut self,
        since_ts: Option<u64>,
    ) -> Result<Vec<BridgeBacklogRecord>, ProtocolError> {
        let mut all_records = Vec::new();
        let mut offset = 0;
        for _ in 0..500 {
            let mut params = json!({ "offset": offset, "limit": 50 });
            if let Some(ts) = since_ts {
                if ts > 0 {
                    params["since_ts"] = json!(ts);
                }
            }
            let (val, _) = self
                .call_rpc("bridge.getTelemetryHistory", params.clone())
                .or_else(|_| self.call_rpc("bridge.getBacklog", params))?;

            let batch: Vec<BridgeBacklogRecord> = val
                .get("records")
                .cloned()
                .and_then(|arr| serde_json::from_value(arr).ok())
                .unwrap_or_default();

            if batch.is_empty() {
                break;
            }
            let fetched_count = batch.len();
            all_records.extend(batch);

            // If the bridge supports non-destructive pagination (v1.2.0+), it returns "has_more"
            if let Some(has_more) = val.get("has_more").and_then(|v| v.as_bool()) {
                if !has_more {
                    break;
                }
                offset += fetched_count;
            } else {
                // Legacy bridge firmware (v1.0.0 / v1.1.0): destructive drain using clearBacklog
                let _ = self.call_rpc("bridge.clearBacklog", json!({ "count": fetched_count }))?;
                let total_remaining = val
                    .get("total_remaining")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0) as usize;
                if total_remaining <= fetched_count {
                    break;
                }
            }
        }
        Ok(all_records)
    }

    pub fn drain_backlog(&mut self) -> Result<Vec<BridgeBacklogRecord>, ProtocolError> {
        self.sync_backlog(None)
    }

    pub fn clear_backlog(&mut self) -> Result<usize, ProtocolError> {
        let (val, _) = self.call_rpc("bridge.clearBacklog", json!({ "count": 0 }))?;
        let remaining = val.get("remaining").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
        Ok(remaining)
    }

    /// Explicitly synchronize real-world time to the ESP32 RTC via host epoch seconds and timezone offset.
    pub fn sync_time(&mut self) -> Result<BridgeStatus, ProtocolError> {
        let now = chrono::Local::now();
        let offset_secs = now.offset().local_minus_utc();
        let (val, medium) = self.call_rpc(
            "bridge.syncTime",
            json!({
                "host_ts": now.timestamp(),
                "tz_offset_min": offset_secs / 60,
            }),
        )?;

        let mut status: BridgeStatus = serde_json::from_value(val).map_err(|e| {
            ProtocolError::ParseError(format!("Invalid bridge.syncTime payload: {}", e))
        })?;

        // If the payload did not include full bridge metadata (e.g. lightweight sync response from bridge firmware),
        // enrich with current or cached status so the UI retains all hardware connection info.
        if status.bridge.is_empty() {
            let rtc_ts = if status.rtc_ts > 0 {
                status.rtc_ts
            } else {
                now.timestamp() as u64
            };
            let rtc_iso = if !status.rtc_iso.is_empty() {
                status.rtc_iso.clone()
            } else {
                now.to_rfc3339()
            };
            let time_source = if !status.time_source.is_empty() {
                status.time_source.clone()
            } else {
                "Host".to_string()
            };

            if let Ok(mut full_status) = self.ping() {
                full_status.rtc_ts = rtc_ts;
                full_status.rtc_iso = rtc_iso;
                full_status.time_synced = true;
                full_status.time_source = time_source;
                full_status.tz_offset_min = offset_secs / 60;
                status = full_status;
            } else if let Some(last) = self.last_status.lock().ok().and_then(|g| g.clone()) {
                let mut full_status = last;
                full_status.rtc_ts = rtc_ts;
                full_status.rtc_iso = rtc_iso;
                full_status.time_synced = true;
                full_status.time_source = time_source;
                full_status.tz_offset_min = offset_secs / 60;
                status = full_status;
            } else {
                status.rtc_ts = rtc_ts;
                status.rtc_iso = rtc_iso;
                status.time_synced = true;
                status.time_source = time_source;
                status.tz_offset_min = offset_secs / 60;
            }
        }

        status.active_transport = medium;
        status.enrich_compatibility();

        if let Ok(mut guard) = self.last_status.lock() {
            *guard = Some(status.clone());
        }
        Ok(status)
    }

    /// Explicitly invalidate all cached UPS query responses on the ESP32 command cache.
    pub fn clear_cache(&mut self) -> Result<usize, ProtocolError> {
        let (val, _) = self.call_rpc("bridge.clearCache", json!({}))?;
        let cleared = val.get("cleared").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
        Ok(cleared)
    }

    fn parse_ota_lease(&self, val: &serde_json::Value) -> OtaLeaseInfo {
        let port = val.get("port").and_then(|p| p.as_u64()).unwrap_or(8080) as u16;
        let mut ip = val
            .get("ip")
            .and_then(|s| s.as_str())
            .unwrap_or("")
            .to_string();
        if ip.is_empty() {
            if let Some(ref host) = self.ws_host {
                ip = host.clone();
            } else if let Ok(guard) = self.last_status.lock() {
                if let Some(ref st) = *guard {
                    if !st.ip.is_empty() {
                        ip = st.ip.clone();
                    }
                }
            }
        }
        if ip.is_empty() {
            ip = BRIDGE_DEFAULT_MDNS_HOST.to_string();
        }

        let lease_ms = val
            .get("lease_ms")
            .and_then(|m| m.as_u64())
            .or_else(|| val.get("lease_sec").and_then(|s| s.as_u64()).map(|s| s * 1000))
            .unwrap_or(90000);

        let ota_token = val
            .get("ota_token")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);

        let pending_approval = val
            .get("ota_pending")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);

        let approval_timeout_sec = val
            .get("approval_timeout_sec")
            .and_then(|v| v.as_u64())
            .unwrap_or(30);

        OtaLeaseInfo {
            port,
            ip,
            lease_ms,
            ota_token,
            pending_approval,
            approval_timeout_sec,
        }
    }

    pub fn start_ota(&mut self, legacy_token: Option<&str>) -> Result<OtaLeaseInfo, ProtocolError> {
        push_bridge_log(BridgeLogEntry {
            seq: 0,
            ms: 0,
            level: "INFO".into(),
            msg: "Activating on-demand OTA mode on ESP32 Bridge...".into(),
            timestamp: chrono::Utc::now().to_rfc3339(),
            source: "BRIDGE-RPC".into(),
            bridge_port: None,
        });

        let params = match legacy_token {
            Some(tok) if !tok.is_empty() => json!({ "token": tok }),
            _ => json!({}),
        };

        let (val, _) = self.call_rpc_with_timeout(
            "bridge.startOta",
            params,
            Duration::from_secs(5),
        )?;

        Ok(self.parse_ota_lease(&val))
    }

    pub fn poll_ota_approval(&mut self) -> Result<Option<OtaLeaseInfo>, ProtocolError> {
        let (val, _) = self.call_rpc_with_timeout(
            "bridge.pollOtaApproval",
            json!({}),
            Duration::from_secs(5),
        )?;

        if val.get("approved").and_then(|v| v.as_bool()).unwrap_or(false) {
            return Ok(Some(self.parse_ota_lease(&val)));
        }
        if val.get("pending").and_then(|v| v.as_bool()).unwrap_or(false) {
            return Ok(None);
        }
        Err(ProtocolError::DeviceError(
            "Physical BOOT button approval timed out on ESP32 Bridge.".into(),
        ))
    }

    pub fn abort_ota(&mut self) -> Result<(), ProtocolError> {
        let _ = self.call_rpc("bridge.abortOta", json!({}))?;
        Ok(())
    }

    pub fn get_tuya_config(&mut self) -> Result<TuyaBridgeConfig, ProtocolError> {
        let (val, _) = self.call_rpc("bridge.getTuyaConfig", json!({}))?;
        let cfg: TuyaBridgeConfig = serde_json::from_value(val).map_err(|e| {
            ProtocolError::ParseError(format!("Invalid bridge.getTuyaConfig payload: {}", e))
        })?;
        Ok(cfg)
    }

    pub fn set_tuya_config(
        &mut self,
        config: &TuyaBridgeConfig,
    ) -> Result<TuyaBridgeConfig, ProtocolError> {
        let (profile, heartbeat_sec) = validate_tuya_reporting_params(
            &config.report_profile,
            config.heartbeat_sec,
            config.interlock_pct,
        )?;

        push_bridge_log(BridgeLogEntry {
            seq: 0,
            ms: 0,
            level: "INFO".into(),
            msg: format!(
                "Saving TuyaLink MQTT config (enabled={}, region={}, device_id={}, off_mode={}, interlock={}%, profile={}, heartbeat={}s)...",
                config.enabled, config.region, config.device_id, config.off_mode, config.interlock_pct, profile, heartbeat_sec
            ),
            timestamp: chrono::Utc::now().to_rfc3339(),
            source: "BRIDGE-RPC".into(),
            bridge_port: None,
        });

        let (val, _) = self.call_rpc(
            "bridge.setTuyaConfig",
            json!({
                "enabled": config.enabled,
                "region": config.region,
                "product_id": config.product_id,
                "device_id": config.device_id,
                "device_secret": config.device_secret,
                "off_mode": config.off_mode,
                "interlock_pct": config.interlock_pct,
                "report_profile": profile,
                "heartbeat_sec": heartbeat_sec,
            }),
        )?;

        let cfg: TuyaBridgeConfig = serde_json::from_value(val).map_err(|e| {
            ProtocolError::ParseError(format!("Invalid bridge.setTuyaConfig payload: {}", e))
        })?;
        Ok(cfg)
    }

    pub fn test_tuya_publish(&mut self) -> Result<TuyaBridgeConfig, ProtocolError> {
        let (val, _) = self.call_rpc_with_timeout(
            "bridge.testTuyaPublish",
            json!({}),
            Duration::from_secs(5),
        )?;
        let cfg: TuyaBridgeConfig = serde_json::from_value(val).map_err(|e| {
            ProtocolError::ParseError(format!("Invalid bridge.testTuyaPublish payload: {}", e))
        })?;
        Ok(cfg)
    }

    pub fn reconnect_tuya(&mut self) -> Result<TuyaBridgeConfig, ProtocolError> {
        push_bridge_log(BridgeLogEntry {
            seq: 0,
            ms: 0,
            level: "INFO".into(),
            msg: "Requesting immediate TuyaLink MQTT reconnection...".into(),
            timestamp: chrono::Utc::now().to_rfc3339(),
            source: "BRIDGE-RPC".into(),
            bridge_port: None,
        });

        let (val, _) = self.call_rpc_with_timeout(
            "bridge.reconnectTuya",
            json!({}),
            Duration::from_millis(3000),
        )?;
        let cfg: TuyaBridgeConfig = serde_json::from_value(val).map_err(|e| {
            ProtocolError::ParseError(format!("Invalid bridge.reconnectTuya payload: {}", e))
        })?;
        Ok(cfg)
    }

    pub fn configure_illumination(
        &mut self,
        cfg: &BridgeIlluminationConfig,
    ) -> Result<BridgeStatus, ProtocolError> {
        push_bridge_log(BridgeLogEntry {
            seq: 0,
            ms: 0,
            level: "INFO".into(),
            msg: format!(
                "Configuring hardware illumination policy: Night[en={}, type={}, dim={}% ({:02}:{:02}-{:02}:{:02}), wake={}], Stealth[en={}, type={}, dim={}%]",
                cfg.night_enabled, cfg.night_type, cfg.night_dim_pct, cfg.night_start_min / 60, cfg.night_start_min % 60, cfg.night_end_min / 60, cfg.night_end_min % 60, cfg.night_wake_alert,
                cfg.stealth_enabled, cfg.stealth_type, cfg.stealth_dim_pct
            ),
            timestamp: chrono::Utc::now().to_rfc3339(),
            source: "BRIDGE-RPC".into(),
            bridge_port: None,
        });

        let (val, _) = self.call_rpc_with_timeout(
            "bridge.setIllumination",
            json!({
                "night_enabled": cfg.night_enabled,
                "night_type": cfg.night_type,
                "night_dim_pct": cfg.night_dim_pct,
                "night_wake_alert": cfg.night_wake_alert,
                "night_start_min": cfg.night_start_min,
                "night_end_min": cfg.night_end_min,
                "stealth_enabled": cfg.stealth_enabled,
                "stealth_type": cfg.stealth_type,
                "stealth_dim_pct": cfg.stealth_dim_pct,
            }),
            Duration::from_millis(3000),
        )?;
        let mut status: BridgeStatus = serde_json::from_value(val).map_err(|e| {
            ProtocolError::ParseError(format!("Invalid bridge.setIllumination response: {}", e))
        })?;
        status.enrich_compatibility();
        if let Ok(mut guard) = self.last_status.lock() {
            *guard = Some(status.clone());
        }
        Ok(status)
    }

    pub fn toggle_night_mode_now(
        &mut self,
        override_val: Option<i8>,
    ) -> Result<BridgeStatus, ProtocolError> {
        push_bridge_log(BridgeLogEntry {
            seq: 0,
            ms: 0,
            level: "INFO".into(),
            msg: format!(
                "Toggling manual night mode override (override={:?})...",
                override_val
            ),
            timestamp: chrono::Utc::now().to_rfc3339(),
            source: "BRIDGE-RPC".into(),
            bridge_port: None,
        });

        let params = match override_val {
            Some(v) => json!({ "override": v }),
            None => json!({}),
        };

        let (val, _) = self.call_rpc_with_timeout(
            "bridge.toggleNightModeNow",
            params,
            Duration::from_millis(3000),
        )?;
        let mut status: BridgeStatus = serde_json::from_value(val).map_err(|e| {
            ProtocolError::ParseError(format!("Invalid bridge.toggleNightModeNow response: {}", e))
        })?;
        status.enrich_compatibility();
        if let Ok(mut guard) = self.last_status.lock() {
            *guard = Some(status.clone());
        }
        Ok(status)
    }

    fn ensure_diagnostics_fw_supported(&mut self) -> Result<BridgeStatus, ProtocolError> {
        let status = self.ping()?;
        if !is_bridge_fw_compatible(&status.fw, MIN_DIAGNOSTICS_BRIDGE_FW) {
            return Err(ProtocolError::DeviceError(format!(
                "ESP32 Bridge firmware v{} does not support Diagnostics (requires v{} or newer). Update firmware in IoT Bridge → Firmware & OTA.",
                status.fw, MIN_DIAGNOSTICS_BRIDGE_FW
            )));
        }
        Ok(status)
    }

    pub fn enter_diagnostics(
        &mut self,
        lease_ms: Option<u64>,
    ) -> Result<BridgeDiagnosticsLease, ProtocolError> {
        self.ensure_diagnostics_fw_supported()?;
        let clamped = lease_ms.unwrap_or(120_000).clamp(15_000, 120_000);
        let (val, _) = self.call_rpc_with_timeout(
            "bridge.enterDiagnostics",
            json!({ "lease_ms": clamped }),
            Duration::from_millis(3000),
        )?;
        serde_json::from_value(val).map_err(|e| {
            ProtocolError::ParseError(format!("Invalid bridge.enterDiagnostics response: {}", e))
        })
    }

    pub fn renew_diagnostics(
        &mut self,
        diag_token: &str,
        lease_ms: Option<u64>,
    ) -> Result<BridgeDiagnosticsLease, ProtocolError> {
        let clamped = lease_ms.unwrap_or(120_000).clamp(15_000, 120_000);
        let (val, _) = self.call_rpc_with_timeout(
            "bridge.renewDiagnostics",
            json!({ "diag_token": diag_token, "lease_ms": clamped }),
            Duration::from_millis(3000),
        )?;
        serde_json::from_value(val).map_err(|e| {
            ProtocolError::ParseError(format!("Invalid bridge.renewDiagnostics response: {}", e))
        })
    }

    pub fn exit_diagnostics(&mut self, diag_token: &str) -> Result<(), ProtocolError> {
        let _ = self.call_rpc_with_timeout(
            "bridge.exitDiagnostics",
            json!({ "diag_token": diag_token }),
            Duration::from_millis(3000),
        )?;
        Ok(())
    }

    pub fn set_ups_baud(
        &mut self,
        baud: u32,
        persist: bool,
        diag_token: Option<&str>,
    ) -> Result<BridgeStatus, ProtocolError> {
        validate_bridge_ups_baud(baud)?;
        self.ensure_diagnostics_fw_supported()?;
        let mut params = json!({ "baud": baud, "persist": persist });
        if let Some(tok) = diag_token.filter(|s| !s.is_empty()) {
            params["diag_token"] = json!(tok);
        }
        let (val, medium) = self.call_rpc_with_timeout(
            "bridge.setUpsBaud",
            params,
            Duration::from_millis(3000),
        )?;
        let mut status: BridgeStatus = serde_json::from_value(val).map_err(|e| {
            ProtocolError::ParseError(format!("Invalid bridge.setUpsBaud response: {}", e))
        })?;
        status.active_transport = medium;
        status.enrich_compatibility();
        if let Ok(mut guard) = self.last_status.lock() {
            *guard = Some(status.clone());
        }
        Ok(status)
    }

    /// Sends a live, uncached UPS command over the bridge during Diagnostics Mode.
    /// Always sets `force_refresh: true` and passes `diag_token` if leased.
    pub fn send_command_diagnostics(
        &mut self,
        cmd_str: &str,
        diag_token: Option<&str>,
    ) -> Result<String, ProtocolError> {
        if let Ok(guard) = self.last_status.lock() {
            if let Some(ref st) = *guard {
                if !is_bridge_fw_compatible(&st.fw, MIN_DIAGNOSTICS_BRIDGE_FW) {
                    return Err(ProtocolError::DeviceError(format!(
                        "ESP32 Bridge firmware v{} does not support Diagnostics (requires v{} or newer).",
                        st.fw, MIN_DIAGNOSTICS_BRIDGE_FW
                    )));
                }
            }
        }

        let clean_cmd = cmd_str.trim_end_matches(['\r', '\n']);
        let mut params = json!({ "cmd": clean_cmd, "force_refresh": true });
        if let Some(tok) = diag_token.filter(|s| !s.is_empty()) {
            params["diag_token"] = json!(tok);
        }
        let (result, _) = match self.call_rpc("ups.cmd", params) {
            Ok(res) => res,
            Err(ProtocolError::Timeout)
                if clean_cmd == "Q"
                    || clean_cmd == "CT"
                    || clean_cmd == "BZON"
                    || clean_cmd == "BZOFF" =>
            {
                return Ok("(OK".into());
            }
            Err(e) => return Err(e),
        };

        let raw = result
            .get("raw")
            .and_then(|v| v.as_str())
            .ok_or_else(|| {
                ProtocolError::ParseError("Missing 'raw' field in bridge ups.cmd response".into())
            })?
            .trim()
            .to_string();

        if raw.starts_with("(NAK") {
            return Err(ProtocolError::CommandNak);
        }

        Ok(raw)
    }

    pub fn call_rpc(
        &mut self,
        method: &str,
        params: Value,
    ) -> Result<(Value, String), ProtocolError> {
        self.call_rpc_with_timeout(method, params, Duration::from_millis(2500))
    }

    pub fn call_rpc_with_timeout(
        &mut self,
        method: &str,
        mut params: Value,
        timeout: Duration,
    ) -> Result<(Value, String), ProtocolError> {
        let rpc_id = self.next_rpc_id;
        self.next_rpc_id = self.next_rpc_id.wrapping_add(1);

        // Attach ack_seq and host RTC piggyback so the ESP32 flushes unacknowledged real-time logs
        // and synchronizes real-world time without requiring NTP.
        if let Some(obj) = params.as_object_mut() {
            obj.insert(
                "ack_seq".to_string(),
                json!(GLOBAL_LAST_ACK_SEQ.load(Ordering::Relaxed)),
            );
            let (urg_fast, host_poll) = get_bridge_runtime_settings();
            obj.insert("urgent_fast_poll".to_string(), json!(urg_fast));
            obj.insert("host_poll_sec".to_string(), json!(host_poll));
            let now = chrono::Local::now();
            obj.insert("host_ts".to_string(), json!(now.timestamp()));
            let offset_secs = now.offset().local_minus_utc();
            obj.insert("tz_offset_min".to_string(), json!(offset_secs / 60));
        }

        let request_json = json!({
            "jsonrpc": "2.0",
            "id": rpc_id,
            "method": method,
            "params": params,
        });
        let serialized_req = serde_json::to_string(&request_json)
            .map_err(|e| ProtocolError::IoError(e.to_string()))?;

        let prev_medium = self.active_medium.clone();

        // 1. Primary Link: Check USB Serial
        if let Some(ref port_name) = self.serial_port_name {
            let mut should_try_usb = self.active_medium == "usb";

            if self.active_medium == "websocket" {
                // Currently on Wi-Fi failover: check if COM port has physically reappeared
                let is_available = serialport::available_ports()
                    .map(|ports| ports.iter().any(|p| p.port_name == *port_name))
                    .unwrap_or(false);

                if is_available {
                    push_bridge_log(BridgeLogEntry {
                        seq: 0,
                        ms: 0,
                        level: "INFO".into(),
                        msg: format!("USB port '{}' reconnected! Switching transport from WebSocket back to USB", port_name),
                        timestamp: chrono::Utc::now().to_rfc3339(),
                        source: "BRIDGE-RPC".into(),
                        bridge_port: None,
                    });
                    self.active_medium = "usb".to_string();
                    should_try_usb = true;
                } else {
                    tracing::debug!("[BRIDGE-RPC] USB port '{}' not detected while on WebSocket; continuing on WebSocket", port_name);
                }
            }

            if should_try_usb {
                match self.try_serial_rpc(rpc_id, &serialized_req, timeout) {
                    Ok(res_val) => {
                        self.active_medium = "usb".to_string();
                        if prev_medium != self.active_medium {
                            emit_transport_status(
                                &self.port_identifier,
                                "usb",
                                self.ws_host.as_deref(),
                            );
                        }
                        self.update_cached_transport("usb", &res_val);
                        self.ws_socket = None;
                        return Ok((res_val, "usb".to_string()));
                    }
                    Err(ProtocolError::CommandNak) => return Err(ProtocolError::CommandNak),
                    Err(err) => {
                        push_bridge_log(BridgeLogEntry {
                            seq: 0,
                            ms: 0,
                            level: "WARN".into(),
                            msg: format!(
                                "USB Serial RPC failed ({:?}); failing over to Wi-Fi WebSocket...",
                                err
                            ),
                            timestamp: chrono::Utc::now().to_rfc3339(),
                            source: "BRIDGE-RPC".into(),
                            bridge_port: None,
                        });
                        self.serial_port = None;
                        self.active_medium = "websocket".to_string();
                    }
                }
            }
        }

        // 2. Auto-Failover Link: Try Wi-Fi WebSocket
        match self.try_ws_rpc(rpc_id, &serialized_req, timeout) {
            Ok(res_val) => {
                self.active_medium = "websocket".to_string();
                if prev_medium != self.active_medium {
                    emit_transport_status(
                        &self.port_identifier,
                        "websocket",
                        self.ws_host.as_deref(),
                    );
                }
                self.update_cached_transport("websocket", &res_val);
                Ok((res_val, "websocket".to_string()))
            }
            Err(ws_err) => {
                push_bridge_log(BridgeLogEntry {
                    seq: 0,
                    ms: 0,
                    level: "ERROR".into(),
                    msg: format!("WebSocket RPC failed: {:?}", ws_err),
                    timestamp: chrono::Utc::now().to_rfc3339(),
                    source: "BRIDGE-RPC".into(),
                    bridge_port: None,
                });
                Err(ws_err)
            }
        }
    }

    fn update_cached_transport(&mut self, medium: &str, result_val: &Value) {
        if let Some(ip) = result_val.get("ip").and_then(|v| v.as_str()) {
            if !ip.is_empty() {
                self.ws_host = Some(ip.to_string());
            }
        }
        if let Ok(mut guard) = self.last_status.lock() {
            if let Some(ref mut st) = *guard {
                st.active_transport = medium.to_string();
                if let Some(backlog) = result_val.get("backlog_records").and_then(|v| v.as_u64()) {
                    st.backlog_records = backlog as usize;
                }
                if let Some(seq) = result_val.get("log_seq").and_then(|v| v.as_u64()) {
                    st.log_seq = seq;
                }
            }
        }
    }
}

struct BridgeLogPlaybackTracker {
    count: usize,
    last_seq: u64,
    last_ts: String,
    bridge_port: Option<String>,
}

impl BridgeLogPlaybackTracker {
    fn new(bridge_port: Option<String>) -> Self {
        Self {
            count: 0,
            last_seq: 0,
            last_ts: String::new(),
            bridge_port,
        }
    }

    fn record_log(&mut self, doc: &Value) {
        if self.count == 0 {
            push_bridge_log(BridgeLogEntry {
                seq: 0,
                ms: 0,
                level: "INFO".into(),
                msg: "--- Starting bridge log playback ---".into(),
                timestamp: chrono::Utc::now().to_rfc3339(),
                source: "BRIDGE-RPC".into(),
                bridge_port: None,
            });
        }
        self.count += 1;
        if let Some(params) = doc.get("params") {
            if let Some(seq) = params.get("seq").and_then(|v| v.as_u64()) {
                self.last_seq = seq;
            }
            if let Some(iso) = params.get("iso_ts").and_then(|v| v.as_str()) {
                if !iso.is_empty() {
                    self.last_ts = iso.to_string();
                }
            }
        }
        process_bridge_notification(doc, self.bridge_port.as_deref());
    }

    fn finish(&mut self) {
        if self.count > 0 {
            let up_to_desc = if !self.last_ts.is_empty() && self.last_seq > 0 {
                format!("{} (seq #{})", self.last_ts, self.last_seq)
            } else if !self.last_ts.is_empty() {
                self.last_ts.clone()
            } else if self.last_seq > 0 {
                format!("seq #{}", self.last_seq)
            } else {
                "latest".to_string()
            };

            push_bridge_log(BridgeLogEntry {
                seq: 0,
                ms: 0,
                level: "INFO".into(),
                msg: format!(
                    "--- Completed bridge log playback ({} entries, up to {}) ---",
                    self.count, up_to_desc
                ),
                timestamp: chrono::Utc::now().to_rfc3339(),
                source: "BRIDGE-RPC".into(),
                bridge_port: None,
            });
            self.count = 0;
        }
    }
}

enum WsExchangeResult {
    Success(Value),
    RpcError(ProtocolError),
    TransportDropped(String),
}

impl BridgeTransport {
    fn try_serial_rpc(
        &mut self,
        expected_id: u64,
        serialized_req: &str,
        timeout: Duration,
    ) -> Result<Value, ProtocolError> {
        let port_name = self
            .serial_port_name
            .as_ref()
            .ok_or_else(|| ProtocolError::IoError("No serial port configured".into()))?;

        if self.serial_port.is_none() {
            let mut opened = serialport::new(port_name, BRIDGE_SERIAL_BAUD)
                .timeout(timeout)
                .open()
                .map_err(|e| ProtocolError::IoError(e.to_string()))?;
            let _ = opened.write_data_terminal_ready(false);
            let _ = opened.write_request_to_send(false);
            self.serial_port = Some(opened);
        }

        let port_label = self.port_name().to_string();
        let port = self.serial_port.as_mut().unwrap();
        let _ = port.set_timeout(timeout);
        let _ = port.clear(serialport::ClearBuffer::Input);

        let mut payload = serialized_req.as_bytes().to_vec();
        payload.push(b'\n');

        port.write_all(&payload)
            .map_err(|e| ProtocolError::IoError(e.to_string()))?;
        port.flush()
            .map_err(|e| ProtocolError::IoError(e.to_string()))?;

        let mut reader = BufReader::new(port);
        let start = Instant::now();
        let mut playback_tracker = BridgeLogPlaybackTracker::new(Some(port_label.clone()));

        // Read loop: demultiplex real-time notifications until matching RPC ID response arrives
        while start.elapsed() < timeout {
            let mut line = String::new();
            match reader.read_line(&mut line) {
                Ok(0) => break,
                Ok(_) => {
                    let trimmed = line.trim();
                    if trimmed.is_empty() || !trimmed.starts_with('{') {
                        continue; // Skip boot / non-JSON lines
                    }

                    if let Ok(doc) = serde_json::from_str::<Value>(trimmed) {
                        // Check if this is an unprompted real-time notification
                        if doc.get("id").is_none()
                            || doc.get("id").map(|v| v.is_null()).unwrap_or(false)
                        {
                            if let Some(method) = doc.get("method").and_then(|m| m.as_str()) {
                                if method == "bridge.log" {
                                    playback_tracker.record_log(&doc);
                                } else if method == "bridge.cmdExecuted" {
                                    process_bridge_cmd_executed(&doc, Some(&port_label));
                                } else if method == "bridge.stateChanged" {
                                    process_bridge_state_changed(&doc);
                                } else if method == "bridge.statusChanged" {
                                    process_bridge_status_changed(&doc, &self.last_status);
                                }
                            }
                            continue;
                        }

                        // Response frame: check if it matches our expected RPC ID
                        let resp_id = doc.get("id").and_then(|v| v.as_u64());
                        if resp_id == Some(expected_id) {
                            playback_tracker.finish();
                            return parse_jsonrpc_doc(&doc);
                        }
                    }
                }
                Err(ref e) if e.kind() == std::io::ErrorKind::TimedOut => break,
                Err(e) => {
                    playback_tracker.finish();
                    return Err(ProtocolError::IoError(e.to_string()));
                }
            }
        }

        playback_tracker.finish();
        Err(ProtocolError::Timeout)
    }

    fn execute_ws_exchange(
        &mut self,
        expected_id: u64,
        serialized_req: &str,
        timeout: Duration,
        host_label: &str,
    ) -> WsExchangeResult {
        let ws = match self.ws_socket.as_mut() {
            Some(w) => w,
            None => return WsExchangeResult::TransportDropped("No active WebSocket".to_string()),
        };

        let _ = ws.get_ref().set_read_timeout(Some(timeout));
        let _ = ws.get_ref().set_write_timeout(Some(timeout));

        if let Err(e) = ws.send(Message::Text(serialized_req.to_string())) {
            self.ws_socket = None;
            return WsExchangeResult::TransportDropped(format!(
                "ws://{}:{} send error: {}",
                host_label, self.ws_port, e
            ));
        }

        let start = Instant::now();
        let mut playback_tracker = BridgeLogPlaybackTracker::new(Some(self.port_name().to_string()));
        while start.elapsed() < timeout {
            let read_res = if let Some(ref mut sock) = self.ws_socket {
                sock.read()
            } else {
                break;
            };

            match read_res {
                Ok(Message::Text(txt)) => {
                    let trimmed = txt.trim();
                    if let Ok(doc) = serde_json::from_str::<Value>(trimmed) {
                        if doc.get("id").is_none()
                            || doc.get("id").map(|v| v.is_null()).unwrap_or(false)
                        {
                            if let Some(method) = doc.get("method").and_then(|m| m.as_str()) {
                                if method == "bridge.log" {
                                    playback_tracker.record_log(&doc);
                                } else if method == "bridge.cmdExecuted" {
                                    process_bridge_cmd_executed(&doc, Some(self.port_name()));
                                } else if method == "bridge.stateChanged" {
                                    process_bridge_state_changed(&doc);
                                } else if method == "bridge.statusChanged" {
                                    process_bridge_status_changed(&doc, &self.last_status);
                                }
                            }
                            continue;
                        }

                        let resp_id = doc.get("id").and_then(|v| v.as_u64());
                        if resp_id == Some(expected_id) {
                            playback_tracker.finish();
                            match parse_jsonrpc_doc(&doc) {
                                Ok(val) => return WsExchangeResult::Success(val),
                                Err(proto_err) => {
                                    // Valid JSON-RPC frame received from bridge (e.g. UPS hardware busy/timeout or NAK).
                                    // The WebSocket connection itself is healthy!
                                    return WsExchangeResult::RpcError(proto_err);
                                }
                            }
                        }
                    }
                }
                Ok(Message::Close(frame)) => {
                    let close_reason = frame
                        .as_ref()
                        .map(|f| f.reason.to_string())
                        .filter(|r| !r.is_empty())
                        .unwrap_or_else(|| "remote closed connection".to_string());
                    playback_tracker.finish();
                    self.ws_socket = None;
                    return WsExchangeResult::TransportDropped(format!(
                        "ws://{}:{} closed: {}",
                        host_label, self.ws_port, close_reason
                    ));
                }
                Ok(_) => {}
                Err(e) => {
                    playback_tracker.finish();
                    self.ws_socket = None;
                    return WsExchangeResult::TransportDropped(format!(
                        "ws://{}:{} read error: {}",
                        host_label, self.ws_port, e
                    ));
                }
            }
        }
        playback_tracker.finish();
        self.ws_socket = None;
        WsExchangeResult::TransportDropped(format!(
            "ws://{}:{} timed out waiting for response",
            host_label, self.ws_port
        ))
    }

    fn try_ws_rpc(
        &mut self,
        expected_id: u64,
        serialized_req: &str,
        timeout: Duration,
    ) -> Result<Value, ProtocolError> {
        let mut attempt_errors = Vec::new();

        // 1. If we already have an open WebSocket, try it first; if it fails due to network disconnect,
        // drop it and proceed to fresh connection attempts. If the bridge responds with an RPC error,
        // keep the WebSocket alive and return the error without churning.
        if self.ws_socket.is_some() {
            let current_host = self
                .ws_host
                .clone()
                .unwrap_or_else(|| BRIDGE_DEFAULT_MDNS_HOST.to_string());
            match self.execute_ws_exchange(expected_id, serialized_req, timeout, &current_host) {
                WsExchangeResult::Success(val) => return Ok(val),
                WsExchangeResult::RpcError(err) => return Err(err),
                WsExchangeResult::TransportDropped(err) => {
                    tracing::warn!(
                        "[BRIDGE-RPC] Existing WebSocket connection on {} dropped ({}), reconnecting...",
                        current_host,
                        err
                    );
                    self.ws_socket = None;
                }
            }
        }

        let mut candidate_hosts: Vec<String> = Vec::new();
        if let Some(ref host) = self.ws_host {
            let clean = host.trim();
            if !clean.is_empty() && !candidate_hosts.contains(&clean.to_string()) {
                candidate_hosts.push(clean.to_string());
            }
        }
        if let Some(ref fb) = self.fallback_ws_host {
            let clean = fb.trim();
            if !clean.is_empty() && !candidate_hosts.contains(&clean.to_string()) {
                candidate_hosts.push(clean.to_string());
            }
        }
        let mdns = BRIDGE_DEFAULT_MDNS_HOST.to_string();
        if !candidate_hosts.contains(&mdns) {
            candidate_hosts.push(mdns);
        }

        // 2. Attempt fresh connections across candidate hosts
        for host in candidate_hosts {
            match connect_ws(&host, self.ws_port, timeout) {
                Ok(ws) => {
                    self.ws_socket = Some(ws);
                    self.ws_host = Some(host.clone());
                }
                Err(err) => {
                    tracing::warn!(
                        "[BRIDGE-RPC] Failed to connect to ws://{}:{}: {:?}",
                        host,
                        self.ws_port,
                        err
                    );
                    attempt_errors.push(format!("ws://{}:{} ({:?})", host, self.ws_port, err));
                    continue;
                }
            }

            match self.execute_ws_exchange(expected_id, serialized_req, timeout, &host) {
                WsExchangeResult::Success(val) => return Ok(val),
                WsExchangeResult::RpcError(err) => return Err(err),
                WsExchangeResult::TransportDropped(err) => {
                    attempt_errors.push(err);
                }
            }
        }

        // 3. Dynamic LAN Subnet Sweep Fallback (throttled to once every 15s unless reset on wake)
        let should_sweep = self
            .last_lan_sweep
            .map(|t| t.elapsed() >= Duration::from_secs(15))
            .unwrap_or(true);

        if should_sweep {
            self.last_lan_sweep = Some(Instant::now());
            tracing::info!("[BRIDGE-RPC] Candidate WebSocket hosts unreachable; running LAN subnet sweep to rediscover ESP32 bridge...");
            let expected_mac = self.bridge_mac();
            let discovered = scan_lan_for_bridge();
            let matched = discovered
                .iter()
                .find(|(_, st)| {
                    expected_mac
                        .as_deref()
                        .map(|mac| !mac.is_empty() && st.mac.eq_ignore_ascii_case(mac))
                        .unwrap_or(false)
                })
                .or_else(|| discovered.first());

            if let Some((_port_id, st)) = matched {
                let new_ip = st.ip.trim().to_string();
                if !new_ip.is_empty() {
                    tracing::info!(
                        "[BRIDGE-RPC] Rediscovered ESP32 bridge via LAN sweep at {} (MAC: {})",
                        new_ip,
                        st.mac
                    );
                    push_bridge_log(BridgeLogEntry {
                        seq: 0,
                        ms: 0,
                        level: "INFO".into(),
                        msg: format!(
                            "Rediscovered ESP32 bridge on LAN at {} (MAC: {})",
                            new_ip, st.mac
                        ),
                        timestamp: chrono::Utc::now().to_rfc3339(),
                        source: "BRIDGE-RPC".into(),
                        bridge_port: None,
                    });
                    self.ws_host = Some(new_ip.clone());
                    self.fallback_ws_host = Some(new_ip.clone());
                    if let Ok(ws) = connect_ws(&new_ip, self.ws_port, timeout) {
                        self.ws_socket = Some(ws);
                        match self.execute_ws_exchange(expected_id, serialized_req, timeout, &new_ip) {
                            WsExchangeResult::Success(val) => return Ok(val),
                            WsExchangeResult::RpcError(err) => return Err(err),
                            WsExchangeResult::TransportDropped(err) => {
                                attempt_errors.push(err);
                            }
                        }
                    }
                }
            }
        }

        if attempt_errors.is_empty() {
            Err(ProtocolError::Timeout)
        } else {
            Err(ProtocolError::IoError(format!(
                "Failed to communicate with bridge WebSocket across hosts: {}",
                attempt_errors.join("; ")
            )))
        }
    }
}

fn process_bridge_notification(doc: &Value, bridge_port: Option<&str>) {
    if let Some(params) = doc.get("params") {
        let seq = params.get("seq").and_then(|v| v.as_u64()).unwrap_or(0);
        let ms = params.get("ms").and_then(|v| v.as_u64()).unwrap_or(0);
        let level = params
            .get("level")
            .and_then(|v| v.as_str())
            .unwrap_or("INFO")
            .to_string();
        let msg = params
            .get("msg")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let timestamp = params
            .get("iso_ts")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string())
            .unwrap_or_else(|| chrono::Utc::now().to_rfc3339());

        let current = GLOBAL_LAST_ACK_SEQ.load(Ordering::Relaxed);
        if seq > current || (seq <= 5 && current > 100) {
            GLOBAL_LAST_ACK_SEQ.store(seq, Ordering::Relaxed);
        }

        push_bridge_log(BridgeLogEntry {
            seq,
            ms,
            level,
            msg,
            timestamp,
            source: "ESP32-FW".to_string(),
            bridge_port: bridge_port.map(|s| s.to_string()),
        });
    }
}

fn process_bridge_cmd_executed(doc: &Value, bridge_port: Option<&str>) {
    if let Some(params) = doc.get("params") {
        let cmd = params.get("cmd").and_then(|v| v.as_str()).unwrap_or("");
        let source = params
            .get("source")
            .and_then(|v| v.as_str())
            .unwrap_or("unknown");
        let ts = params.get("ts").and_then(|v| v.as_u64()).unwrap_or(0);

        push_bridge_log(BridgeLogEntry {
            seq: 0,
            ms: 0,
            level: "INFO".into(),
            msg: format!("Remote client ({}) executed UPS command: {}", source, cmd),
            timestamp: chrono::Utc::now().to_rfc3339(),
            source: "ESP32-FW".into(),
            bridge_port: bridge_port.map(|s| s.to_string()),
        });

        emit_bridge_cmd_executed(cmd, source, ts);
    }
}

fn process_bridge_state_changed(doc: &Value) -> Option<BridgeStateChangedEvent> {
    let params = doc.get("params")?;
    let raw = params
        .get("raw")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let reason = params
        .get("reason")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let is_urgent = params
        .get("is_urgent")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let ts = params.get("ts").and_then(|v| v.as_u64()).unwrap_or(0);

    let event = BridgeStateChangedEvent {
        raw,
        reason,
        is_urgent,
        ts,
    };
    emit_bridge_state_changed(&event);
    Some(event)
}

fn process_bridge_rejected(doc: &Value, host_label: &str) -> String {
    let params = doc.get("params");
    let reason = params
        .and_then(|p| p.get("reason"))
        .and_then(|v| v.as_str())
        .unwrap_or("connection_rejected")
        .to_string();
    let active_clients = params
        .and_then(|p| p.get("activeClients"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    let max_clients = params
        .and_then(|p| p.get("maxClients"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0);
    let message = params
        .and_then(|p| p.get("message"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .unwrap_or_else(|| format!("Bridge rejected connection ({})", reason));

    push_bridge_log(BridgeLogEntry {
        seq: 0,
        ms: 0,
        level: "WARN".into(),
        msg: format!("Connection rejected by {}: {} ({})", host_label, message, reason),
        timestamp: chrono::Utc::now().to_rfc3339(),
        source: "BRIDGE-RPC".into(),
        bridge_port: None,
    });

    emit_bridge_rejected(&BridgeRejectedEvent {
        reason: reason.clone(),
        message: message.clone(),
        active_clients,
        max_clients,
        host: host_label.to_string(),
    });

    format!("ws://{} rejected connection ({}): {}", host_label, reason, message)
}

fn process_bridge_status_changed(doc: &Value, last_status: &Arc<Mutex<Option<BridgeStatus>>>) {
    if let Some(params) = doc.get("params") {
        if let Some(status_val) = params.get("status") {
            if let Ok(mut st) = serde_json::from_value::<BridgeStatus>(status_val.clone()) {
                st.enrich_compatibility();
                if let Ok(mut guard) = last_status.lock() {
                    *guard = Some(st.clone());
                }
                if let Some(app) = get_bridge_app_handle() {
                    let _ = app.emit("bridge-status", &st);
                }
            }
        }
    }
}

impl BridgeTransport {
    pub fn drain_notifications(&mut self) -> Vec<BridgeStateChangedEvent> {
        let mut events = Vec::new();
        let port_label = self.port_name().to_string();

        // 1. Drain serial port if active
        if let Some(ref mut port) = self.serial_port {
            let _ = port.set_timeout(Duration::from_millis(15));
            let mut reader = BufReader::new(port);
            let start = Instant::now();
            while start.elapsed() < Duration::from_millis(30) {
                let mut line = String::new();
                match reader.read_line(&mut line) {
                    Ok(0) => break,
                    Ok(_) => {
                        let trimmed = line.trim();
                        if trimmed.is_empty() || !trimmed.starts_with('{') {
                            continue;
                        }
                        if let Ok(doc) = serde_json::from_str::<Value>(trimmed) {
                            if doc.get("id").is_none()
                                || doc.get("id").map(|v| v.is_null()).unwrap_or(false)
                            {
                                if let Some(method) = doc.get("method").and_then(|m| m.as_str()) {
                                    match method {
                                        "bridge.log" => process_bridge_notification(&doc, Some(&port_label)),
                                        "bridge.cmdExecuted" => process_bridge_cmd_executed(&doc, Some(&port_label)),
                                        "bridge.stateChanged" => {
                                            if let Some(ev) = process_bridge_state_changed(&doc) {
                                                events.push(ev);
                                            }
                                        }
                                        "bridge.statusChanged" => {
                                            process_bridge_status_changed(&doc, &self.last_status)
                                        }
                                        _ => {}
                                    }
                                }
                            }
                        }
                    }
                    Err(_) => break,
                }
            }
        }

        // 2. Drain websocket if active
        let mut drop_ws = false;
        if let Some(ref mut ws) = self.ws_socket {
            let _ = ws
                .get_ref()
                .set_read_timeout(Some(Duration::from_millis(15)));
            let start = Instant::now();
            while start.elapsed() < Duration::from_millis(30) {
                match ws.read() {
                    Ok(Message::Text(txt)) => {
                        let trimmed = txt.trim();
                        if let Ok(doc) = serde_json::from_str::<Value>(trimmed) {
                            if doc.get("id").is_none()
                                || doc.get("id").map(|v| v.is_null()).unwrap_or(false)
                            {
                                if let Some(method) = doc.get("method").and_then(|m| m.as_str()) {
                                    match method {
                                        "bridge.log" => process_bridge_notification(&doc, Some(&port_label)),
                                        "bridge.cmdExecuted" => process_bridge_cmd_executed(&doc, Some(&port_label)),
                                        "bridge.stateChanged" => {
                                            if let Some(ev) = process_bridge_state_changed(&doc) {
                                                events.push(ev);
                                            }
                                        }
                                        "bridge.statusChanged" => {
                                            process_bridge_status_changed(&doc, &self.last_status)
                                        }
                                        "bridge.rejected" => {
                                            let host_label = self
                                                .ws_host
                                                .as_deref()
                                                .unwrap_or(&self.port_identifier);
                                            let _ = process_bridge_rejected(&doc, host_label);
                                            drop_ws = true;
                                            break;
                                        }
                                        _ => {}
                                    }
                                }
                            }
                        }
                    }
                    Ok(Message::Close(_)) => {
                        drop_ws = true;
                        break;
                    }
                    Ok(_) => {}
                    Err(tungstenite::Error::Io(ref e))
                        if e.kind() == std::io::ErrorKind::WouldBlock
                            || e.kind() == std::io::ErrorKind::TimedOut =>
                    {
                        break;
                    }
                    Err(e) => {
                        tracing::debug!(
                            "[BRIDGE-RPC] WebSocket closed or errored during notification drain ({:?}), dropping stale socket",
                            e
                        );
                        drop_ws = true;
                        break;
                    }
                }
            }
        }
        if drop_ws {
            self.ws_socket = None;
        }

        events
    }
}

impl Drop for BridgeTransport {
    fn drop(&mut self) {
        if let Some(ref mut ws) = self.ws_socket {
            let _ = ws.get_ref().set_write_timeout(Some(Duration::from_millis(200)));
            let _ = ws.close(None);
            let _ = ws.flush();
        }
    }
}

impl SerialTransport for BridgeTransport {
    fn send_command(&mut self, cmd_str: &str) -> Result<String, ProtocolError> {
        self.send_command_force_refresh(cmd_str, false)
    }

    fn send_command_force_refresh(
        &mut self,
        cmd_str: &str,
        force_refresh: bool,
    ) -> Result<String, ProtocolError> {
        // Enforce minimum supported bridge firmware hard-block
        if let Ok(guard) = self.last_status.lock() {
            if let Some(ref st) = *guard {
                if !st.is_compatible {
                    return Err(ProtocolError::DeviceError(format!(
                        "ESP32 Bridge firmware v{} is incompatible. Minimum required is v{}. Please update firmware.",
                        st.fw, MIN_SUPPORTED_BRIDGE_FW
                    )));
                }
            }
        }

        let clean_cmd = cmd_str.trim_end_matches(['\r', '\n']);
        let (result, _) = match self.call_rpc(
            "ups.cmd",
            json!({ "cmd": clean_cmd, "force_refresh": force_refresh }),
        ) {
            Ok(res) => res,
            Err(ProtocolError::Timeout)
                if clean_cmd == "Q"
                    || clean_cmd == "CT"
                    || clean_cmd == "BZON"
                    || clean_cmd == "BZOFF" =>
            {
                return Ok("(OK".into());
            }
            Err(e) => return Err(e),
        };

        let raw = result
            .get("raw")
            .and_then(|v| v.as_str())
            .ok_or_else(|| {
                ProtocolError::ParseError("Missing 'raw' field in bridge ups.cmd response".into())
            })?
            .trim()
            .to_string();

        if raw.starts_with("(NAK") {
            return Err(ProtocolError::CommandNak);
        }

        Ok(raw)
    }

    fn port_name(&self) -> &str {
        &self.port_identifier
    }

    fn as_any_mut(&mut self) -> Option<&mut dyn std::any::Any> {
        Some(self)
    }
}

pub fn parse_jsonrpc_doc(doc: &Value) -> Result<Value, ProtocolError> {
    if let Some(err_obj) = doc.get("error") {
        if !err_obj.is_null() {
            let code = err_obj.get("code").and_then(|c| c.as_i64()).unwrap_or(-1);
            let msg = err_obj
                .get("message")
                .and_then(|m| m.as_str())
                .unwrap_or("Bridge RPC error");
            if code == -32000 {
                return Err(ProtocolError::Timeout);
            }
            if code == -32001 || code == -32002 {
                return Err(ProtocolError::DeviceError(msg.to_string()));
            }
            return Err(ProtocolError::IoError(format!(
                "Bridge RPC error ({}): {}",
                code, msg
            )));
        }
    }

    doc.get("result")
        .cloned()
        .ok_or_else(|| ProtocolError::ParseError("Missing 'result' in JSON-RPC response".into()))
}

pub fn parse_jsonrpc_response(raw_json: &str) -> Result<Value, ProtocolError> {
    let doc: Value = serde_json::from_str(raw_json)
        .map_err(|e| ProtocolError::ParseError(format!("Invalid JSON-RPC response: {}", e)))?;
    parse_jsonrpc_doc(&doc)
}

fn parse_host_port(input: &str, default_port: u16) -> (String, u16) {
    let trimmed = input
        .trim()
        .trim_start_matches("ws://")
        .trim_end_matches('/');
    if let Some((h, p_str)) = trimmed.rsplit_once(':') {
        if let Ok(p) = p_str.parse::<u16>() {
            return (h.to_string(), p);
        }
    }
    (trimmed.to_string(), default_port)
}

fn connect_ws(
    host: &str,
    port: u16,
    timeout: Duration,
) -> Result<WebSocket<TcpStream>, ProtocolError> {
    let addr_str = format!("{}:{}", host, port);
    let mut addrs = addr_str.to_socket_addrs().map_err(|e| {
        ProtocolError::IoError(format!("DNS resolution failed for {}: {}", addr_str, e))
    })?;
    let sock_addr = addrs
        .next()
        .ok_or_else(|| ProtocolError::IoError(format!("Could not resolve {}", addr_str)))?;

    let stream = TcpStream::connect_timeout(&sock_addr, timeout).map_err(|e| {
        ProtocolError::IoError(format!("TCP connect to {} failed: {}", sock_addr, e))
    })?;
    let _ = stream.set_read_timeout(Some(timeout));
    let _ = stream.set_write_timeout(Some(timeout));
    let _ = stream.set_nodelay(true);

    let ws_url = format!("ws://{}:{}/", host, port);
    let (ws, _resp) = tungstenite::client(ws_url.as_str(), stream).map_err(|e| {
        ProtocolError::IoError(format!("WebSocket handshake with {} failed: {}", ws_url, e))
    })?;
    Ok(ws)
}

pub fn probe_serial_bridge(port_name: &str) -> Option<BridgeStatus> {
    let mut port = serialport::new(port_name, BRIDGE_SERIAL_BAUD)
        .timeout(Duration::from_millis(250))
        .open()
        .ok()?;

    let _ = port.write_data_terminal_ready(false);
    let _ = port.write_request_to_send(false);
    let _ = port.clear(serialport::ClearBuffer::Input);
    let ping_req = b"{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"bridge.ping\",\"params\":{}}\n";
    port.write_all(ping_req).ok()?;
    port.flush().ok()?;

    let mut reader = BufReader::new(port);
    let start = Instant::now();
    let timeout = Duration::from_millis(900);
    while start.elapsed() < timeout {
        let mut line = String::new();
        match reader.read_line(&mut line) {
            Ok(0) => break,
            Ok(_) => {
                let trimmed = line.trim();
                if trimmed.is_empty() || !trimmed.starts_with('{') {
                    continue;
                }
                if let Ok(doc) = serde_json::from_str::<Value>(trimmed) {
                    if doc.get("id").is_none()
                        || doc.get("id").map(|v| v.is_null()).unwrap_or(false)
                    {
                        continue;
                    }
                    if doc.get("id").and_then(|v| v.as_u64()) == Some(1) {
                        if let Ok(res_val) = parse_jsonrpc_doc(&doc) {
                            if let Ok(mut status) = serde_json::from_value::<BridgeStatus>(res_val)
                            {
                                if status.bridge == "UPSED_BRIDGE_V1" {
                                    status.active_transport = "usb".to_string();
                                    status.enrich_compatibility();
                                    return Some(status);
                                }
                            }
                        }
                    }
                }
            }
            Err(ref e)
                if e.kind() == std::io::ErrorKind::TimedOut
                    || e.kind() == std::io::ErrorKind::WouldBlock =>
            {
                continue;
            }
            Err(_) => break,
        }
    }
    None
}

pub fn probe_ws_bridge(host_or_addr: &str) -> Option<(String, BridgeStatus)> {
    let (host, port) = parse_host_port(host_or_addr, BRIDGE_DEFAULT_WS_PORT);
    let mut ws = connect_ws(&host, port, Duration::from_millis(2000)).ok()?;

    let ping_req = "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"bridge.ping\",\"params\":{}}";
    ws.send(Message::Text(ping_req.into())).ok()?;

    let timeout = Duration::from_millis(2500);
    let start = Instant::now();
    while start.elapsed() < timeout {
        match ws.read() {
            Ok(Message::Text(txt)) => {
                let trimmed = txt.trim();
                if let Ok(doc) = serde_json::from_str::<Value>(trimmed) {
                    if doc.get("id").is_none()
                        || doc.get("id").map(|v| v.is_null()).unwrap_or(false)
                    {
                        if doc.get("method").and_then(|m| m.as_str()) == Some("bridge.rejected") {
                            let _ = process_bridge_rejected(&doc, &host);
                            let _ = ws.close(None);
                            return None;
                        }
                        // Skip asynchronous bridge.log notifications emitted on connect
                        continue;
                    }
                    if doc.get("id").and_then(|v| v.as_u64()) == Some(1) {
                        if let Ok(res_val) = parse_jsonrpc_doc(&doc) {
                            if let Ok(mut status) = serde_json::from_value::<BridgeStatus>(res_val)
                            {
                                if status.bridge == "UPSED_BRIDGE_V1" {
                                    status.active_transport = "websocket".to_string();
                                    status.enrich_compatibility();
                                    let canonical_port_name =
                                        format!("BRIDGE:WS:{}:{}", host, port);
                                    let _ = ws.close(None);
                                    return Some((canonical_port_name, status));
                                }
                            }
                        }
                    }
                }
            }
            Ok(Message::Ping(p)) => {
                let _ = ws.send(Message::Pong(p));
            }
            Ok(Message::Pong(_)) => {}
            Ok(_) => {}
            Err(_) => break,
        }
    }
    None
}

/// Test a WebSocket link, reporting latency in milliseconds and bridge status.
pub fn test_ws_connection(host: &str, port: u16) -> WsTestResult {
    let start = Instant::now();
    let (clean_host, clean_port) = parse_host_port(host, port);

    match connect_ws(&clean_host, clean_port, Duration::from_millis(1500)) {
        Ok(mut ws) => {
            let ping_req =
                "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"bridge.ping\",\"params\":{}}";
            if let Err(e) = ws.send(Message::Text(ping_req.into())) {
                return WsTestResult {
                    reachable: false,
                    host: clean_host,
                    port: clean_port,
                    latency_ms: start.elapsed().as_millis() as u64,
                    status: None,
                    error: Some(e.to_string()),
                };
            }

            let timeout = Duration::from_millis(2000);
            let mut last_error = None;
            while start.elapsed() < timeout {
                match ws.read() {
                    Ok(Message::Text(txt)) => {
                        let latency_ms = start.elapsed().as_millis() as u64;
                        let trimmed = txt.trim();
                        if let Ok(doc) = serde_json::from_str::<Value>(trimmed) {
                            if doc.get("id").is_none()
                                || doc.get("id").map(|v| v.is_null()).unwrap_or(false)
                            {
                                if doc.get("method").and_then(|m| m.as_str())
                                    == Some("bridge.rejected")
                                {
                                    last_error = Some(process_bridge_rejected(&doc, &clean_host));
                                    break;
                                }
                                // Skip asynchronous bridge.log notifications emitted on connect
                                continue;
                            }
                            let resp_id = doc.get("id").and_then(|v| v.as_u64());
                            if resp_id == Some(1) {
                                match parse_jsonrpc_doc(&doc) {
                                    Ok(res_val) => {
                                        match serde_json::from_value::<BridgeStatus>(res_val) {
                                            Ok(mut status) => {
                                                status.active_transport = "websocket".to_string();
                                                status.enrich_compatibility();
                                                let _ = ws.close(None);
                                                return WsTestResult {
                                                    reachable: true,
                                                    host: clean_host,
                                                    port: clean_port,
                                                    latency_ms,
                                                    status: Some(status),
                                                    error: None,
                                                };
                                            }
                                            Err(e) => {
                                                last_error = Some(format!(
                                                    "Invalid bridge status format: {}",
                                                    e
                                                ));
                                                break;
                                            }
                                        }
                                    }
                                    Err(e) => {
                                        last_error =
                                            Some(format!("JSON-RPC error from bridge: {}", e));
                                        break;
                                    }
                                }
                            }
                        }
                    }
                    Ok(Message::Ping(p)) => {
                        let _ = ws.send(Message::Pong(p));
                    }
                    Ok(Message::Pong(_)) => {}
                    Ok(Message::Close(frame)) => {
                        let close_reason = frame
                            .as_ref()
                            .map(|f| f.reason.to_string())
                            .filter(|r| !r.is_empty())
                            .unwrap_or_else(|| "remote closed connection".to_string());
                        last_error = Some(format!(
                            "ws://{}:{} closed: {}",
                            clean_host, clean_port, close_reason
                        ));
                        break;
                    }
                    Ok(_) => {}
                    Err(e) => {
                        last_error = Some(e.to_string());
                        break;
                    }
                }
            }

            WsTestResult {
                reachable: false,
                host: clean_host,
                port: clean_port,
                latency_ms: start.elapsed().as_millis() as u64,
                status: None,
                error: last_error.or_else(|| Some("WebSocket ping response timed out".into())),
            }
        }
        Err(e) => WsTestResult {
            reachable: false,
            host: clean_host,
            port: clean_port,
            latency_ms: start.elapsed().as_millis() as u64,
            status: None,
            error: Some(e.to_string()),
        },
    }
}

/// Detects candidate local network subnets (e.g. "192.168.0", "192.168.1").
fn detect_local_subnets() -> Vec<String> {
    let mut subnets = Vec::new();
    for target in &[
        "1.1.1.1:80",
        "8.8.8.8:80",
        "192.168.0.1:80",
        "192.168.1.1:80",
    ] {
        if let Ok(socket) = std::net::UdpSocket::bind("0.0.0.0:0") {
            if socket.connect(target).is_ok() {
                if let Ok(local_addr) = socket.local_addr() {
                    if let std::net::IpAddr::V4(ipv4) = local_addr.ip() {
                        let octets = ipv4.octets();
                        if !ipv4.is_loopback() && !ipv4.is_unspecified() {
                            let prefix = format!("{}.{}.{}", octets[0], octets[1], octets[2]);
                            if !subnets.contains(&prefix) {
                                subnets.push(prefix);
                            }
                        }
                    }
                }
            }
        }
    }
    for fallback in &["192.168.0", "192.168.1", "10.0.0"] {
        let s = fallback.to_string();
        if !subnets.contains(&s) {
            subnets.push(s);
        }
    }
    subnets
}

/// Sweeps candidate local subnets in parallel for listening UPSED WebSocket bridges on port 81.
pub fn scan_lan_for_bridge() -> Vec<(String, BridgeStatus)> {
    let subnets = detect_local_subnets();
    let subnets_to_scan: Vec<String> = if subnets.is_empty() {
        vec!["192.168.0".to_string()]
    } else {
        subnets.into_iter().take(2).collect()
    };

    let found_ips = Arc::new(Mutex::new(Vec::new()));
    let timeout = Duration::from_millis(300);

    // Parallel sweep across subnets in chunks of 16 IPs across scoped threads
    std::thread::scope(|s| {
        let all_ips: Vec<u8> = (2..=254u8).collect();
        for subnet in &subnets_to_scan {
            for chunk in all_ips.chunks(16) {
                let chunk_ips: Vec<String> =
                    chunk.iter().map(|i| format!("{}.{}", subnet, i)).collect();
                let found_ref = Arc::clone(&found_ips);
                s.spawn(move || {
                    for ip in chunk_ips {
                        let addr = format!("{}:{}", ip, BRIDGE_DEFAULT_WS_PORT);
                        if let Ok(mut addrs) = addr.to_socket_addrs() {
                            if let Some(sock_addr) = addrs.next() {
                                if let Ok(stream) = TcpStream::connect_timeout(&sock_addr, timeout)
                                {
                                    drop(stream);
                                    if let Ok(mut guard) = found_ref.lock() {
                                        if !guard.contains(&ip) {
                                            guard.push(ip);
                                        }
                                    }
                                }
                            }
                        }
                    }
                });
            }
        }
    });

    let mut discovered = Vec::new();
    let candidates = found_ips.lock().map(|g| g.clone()).unwrap_or_default();
    for ip in candidates {
        if let Some((port_name, status)) = probe_ws_bridge(&ip) {
            discovered.push((port_name, status));
        }
    }

    discovered
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_jsonrpc_response_success() {
        let raw = r#"{"jsonrpc":"2.0","id":1,"result":{"raw":"(223.5 223.4 229.8 028 50.0 2.26 30.2 00000001"}}"#;
        let val = parse_jsonrpc_response(raw).expect("Should parse valid JSON-RPC result");
        assert_eq!(
            val.get("raw").and_then(|v| v.as_str()),
            Some("(223.5 223.4 229.8 028 50.0 2.26 30.2 00000001")
        );
    }

    #[test]
    fn test_parse_jsonrpc_response_timeout_error() {
        let raw = r#"{"jsonrpc":"2.0","id":2,"error":{"code":-32000,"message":"UPS serial read timeout"}}"#;
        let err = parse_jsonrpc_response(raw).expect_err("Should return error on JSON-RPC error");
        assert_eq!(err, ProtocolError::Timeout);
    }

    #[test]
    fn test_parse_host_port() {
        assert_eq!(
            parse_host_port("192.168.1.142:81", 81),
            ("192.168.1.142".to_string(), 81)
        );
        assert_eq!(
            parse_host_port("upsed-bridge.local", 81),
            ("upsed-bridge.local".to_string(), 81)
        );
    }

    #[test]
    fn test_process_bridge_rejected_formats_reason() {
        let doc = serde_json::json!({
            "jsonrpc": "2.0",
            "method": "bridge.rejected",
            "params": {
                "reason": "max_clients_reached",
                "activeClients": 8,
                "maxClients": 8,
                "message": "Bridge WebSocket client limit reached (8/8 active)"
            }
        });
        let err = process_bridge_rejected(&doc, "192.168.0.59");
        assert!(err.contains("max_clients_reached"));
        assert!(err.contains("8/8 active"));
    }

    #[test]
    fn test_push_and_get_bridge_log() {
        let entry = BridgeLogEntry {
            seq: 1,
            ms: 500,
            level: "INFO".into(),
            msg: "Test log message".into(),
            timestamp: chrono::Utc::now().to_rfc3339(),
            source: "TEST".into(),
            bridge_port: None,
        };
        push_bridge_log(entry);
        let logs = get_all_bridge_logs();
        assert!(!logs.is_empty());
        assert!(logs.iter().any(|l| l.msg == "Test log message"));
    }

    #[test]
    fn test_is_bridge_fw_compatible() {
        assert!(is_bridge_fw_compatible("1.0.0", "1.0.0"));
        assert!(is_bridge_fw_compatible("1.0.1", "1.0.0"));
        assert!(is_bridge_fw_compatible("1.1.0", "1.0.0"));
        assert!(is_bridge_fw_compatible("2.0.0", "1.0.0"));
        assert!(is_bridge_fw_compatible("v1.0.0", "1.0.0"));
        assert!(is_bridge_fw_compatible("1.0.0-rc1", "1.0.0"));

        assert!(!is_bridge_fw_compatible("0.9.9", "1.0.0"));
        assert!(!is_bridge_fw_compatible("0.1.0", "1.0.0"));
        assert!(!is_bridge_fw_compatible("", "1.0.0"));
        assert!(!is_bridge_fw_compatible("invalid", "1.0.0"));
    }

    #[test]
    fn test_bridge_status_enrich_compatibility() {
        let mut valid_status = BridgeStatus {
            bridge: "UPSED_BRIDGE_V1".into(),
            fw: "1.0.0".into(),
            mac: "AA:BB:CC:DD:EE:FF".into(),
            mode: "proxy".into(),
            wifi_connected: true,
            ssid: "Test".into(),
            ip: "192.168.1.50".into(),
            hostname: "upsed-bridge.local".into(),
            ws_port: 81,
            rssi: -50,
            wifi_last_error: "".into(),
            log_seq: 1,
            backlog_records: 0,
            backlog_capacity: 8192,
            psram_active: true,
            psram_free: 1000000,
            uptime_sec: 100,
            active_transport: "usb".into(),
            min_supported_fw: "".into(),
            is_compatible: false,
            tuya_enabled: false,
            tuya_connected: false,
            tuya_region: "eu".into(),
            tuya_last_error: "None".into(),
            ..Default::default()
        };

        valid_status.enrich_compatibility();
        assert_eq!(valid_status.min_supported_fw, "1.0.0");
        assert!(valid_status.is_compatible);

        let mut outdated_status = valid_status.clone();
        outdated_status.fw = "0.9.0".into();
        outdated_status.enrich_compatibility();
        assert!(!outdated_status.is_compatible);
    }

    #[test]
    fn test_bridge_status_v120_deserialization() {
        let json_str = r#"{
            "bridge": "UPSED_BRIDGE_V1",
            "fw": "1.2.0",
            "mac": "24:DC:C3:98:81:6C",
            "mode": "proxy",
            "wifi_connected": true,
            "ssid": "MyHomeWiFi",
            "ip": "192.168.1.150",
            "ws_port": 81,
            "uptime_sec": 3600,
            "rtc_ts": 1740000000,
            "rtc_iso": "2025-02-19T14:40:00Z",
            "time_synced": true,
            "time_source": "NTP",
            "tz_offset_min": 330,
            "ws_clients": 2,
            "usb_client_active": true,
            "connected_clients": [
                {
                    "id": "ws:3",
                    "medium": "websocket",
                    "ip": "192.168.1.100",
                    "connected_sec": 450,
                    "req_count": 120
                },
                {
                    "id": "usb:0",
                    "medium": "usb",
                    "ip": "local",
                    "connected_sec": 3600,
                    "req_count": 890
                }
            ],
            "cache_hits": 45,
            "cache_misses": 12,
            "cache_entries": 4,
            "cache_capacity": 16,
            "cache_ttl_ms": 1500
        }"#;

        let status: BridgeStatus =
            serde_json::from_str(json_str).expect("Should deserialize v1.2.0 status");
        assert_eq!(status.fw, "1.2.0");
        assert!(status.time_synced);
        assert_eq!(status.time_source, "NTP");
        assert_eq!(status.tz_offset_min, 330);
        assert_eq!(status.ws_clients, 2);
        assert!(status.usb_client_active);
        assert_eq!(status.connected_clients.len(), 2);
        assert_eq!(status.cache_hits, 45);
        assert_eq!(status.cache_misses, 12);
        assert_eq!(status.cache_entries, 4);
    }

    #[test]
    fn test_bridge_status_lightweight_synctime_deserialization() {
        let json_str = r#"{
            "synced": true,
            "time_source": "Host",
            "rtc_ts": 1729752000,
            "rtc_iso": "2026-10-24T06:40:00Z"
        }"#;

        let status: BridgeStatus = serde_json::from_str(json_str)
            .expect("BridgeStatus must tolerate lightweight payloads missing 'bridge'");
        assert_eq!(status.bridge, "");
        assert_eq!(status.time_source, "Host");
        assert_eq!(status.rtc_ts, 1729752000);
        assert_eq!(status.rtc_iso, "2026-10-24T06:40:00Z");
    }

    #[test]
    fn test_bridge_log_playback_tracker() {
        let mut tracker = BridgeLogPlaybackTracker::new(None);
        assert_eq!(tracker.count, 0);

        let notif1 = json!({
            "jsonrpc": "2.0",
            "method": "bridge.log",
            "params": {
                "seq": 101,
                "ms": 1000,
                "level": "INFO",
                "msg": "Boot log entry 1",
                "iso_ts": "2026-10-27T11:39:45Z"
            }
        });

        let notif2 = json!({
            "jsonrpc": "2.0",
            "method": "bridge.log",
            "params": {
                "seq": 102,
                "ms": 2000,
                "level": "INFO",
                "msg": "Boot log entry 2",
                "iso_ts": "2026-10-27T11:39:46Z"
            }
        });

        tracker.record_log(&notif1);
        tracker.record_log(&notif2);
        assert_eq!(tracker.count, 2);
        assert_eq!(tracker.last_seq, 102);
        assert_eq!(tracker.last_ts, "2026-10-27T11:39:46Z");

        tracker.finish();
        assert_eq!(tracker.count, 0);

        let logs = get_all_bridge_logs();
        assert!(logs
            .iter()
            .any(|l| l.msg == "--- Starting bridge log playback ---"));
        assert!(logs.iter().any(|l| l.msg.contains("--- Completed bridge log playback (2 entries, up to 2026-10-27T11:39:46Z (seq #102)) ---")));
    }

    #[test]
    fn test_bridge_status_illumination_deserialization() {
        let json_str = r#"{
            "bridge": "UPSED_BRIDGE_V1",
            "fw": "1.5.0",
            "mac": "80:65:99:A6:B9:F8",
            "mode": "proxy",
            "night_mode_active": true,
            "night_mode_enabled": true,
            "night_mode_type": "dimmed",
            "night_dim_pct": 15,
            "night_wake_alert": true,
            "night_start_min": 1380,
            "night_end_min": 360,
            "night_override": 1,
            "proxy_stealth_active": false,
            "proxy_stealth_enabled": true,
            "proxy_stealth_type": "off",
            "proxy_stealth_dim_pct": 10
        }"#;

        let status: BridgeStatus = serde_json::from_str(json_str)
            .expect("BridgeStatus must deserialize illumination policy fields");
        assert!(status.night_mode_active);
        assert!(status.night_mode_enabled);
        assert_eq!(status.night_mode_type, "dimmed");
        assert_eq!(status.night_dim_pct, 15);
        assert!(status.night_wake_alert);
        assert_eq!(status.night_start_min, 1380);
        assert_eq!(status.night_end_min, 360);
        assert_eq!(status.night_override, 1);
        assert!(!status.proxy_stealth_active);
        assert!(status.proxy_stealth_enabled);
        assert_eq!(status.proxy_stealth_type, "off");
        assert_eq!(status.proxy_stealth_dim_pct, 10);
    }

    #[test]
    fn test_tuya_config_backward_compat_and_validation() {
        // Older firmware (<= 1.7.1) omits quota-saver reporting fields
        let legacy_json = r#"{
            "enabled": true,
            "region": "eu",
            "product_id": "pid123",
            "device_id": "dev123",
            "has_secret": true,
            "off_mode": "SOFF",
            "interlock_pct": 8
        }"#;

        let cfg: TuyaBridgeConfig = serde_json::from_str(legacy_json)
            .expect("Legacy TuyaBridgeConfig JSON must deserialize with safe defaults");
        assert_eq!(cfg.report_profile, "eco");
        assert_eq!(cfg.heartbeat_sec, 900);
        assert_eq!(cfg.messages_today, 0);
        assert_eq!(cfg.messages_session, 0);

        assert_eq!(
            validate_tuya_reporting_params("balanced", 300, 8).unwrap(),
            ("balanced", 300)
        );
        assert_eq!(
            validate_tuya_reporting_params("", 0, 10).unwrap(),
            ("eco", 900)
        );
        assert!(validate_tuya_reporting_params("invalid", 300, 8).is_err());
        assert!(validate_tuya_reporting_params("eco", 10, 8).is_err());
        assert!(validate_tuya_reporting_params("eco", 4000, 8).is_err());
        assert!(validate_tuya_reporting_params("eco", 900, 0).is_err());
    }

    #[test]
    fn test_bridge_v190_diagnostics_and_baud_validation() {
        let json_str = r#"{
            "bridge": "UPSED_BRIDGE_V1",
            "fw": "1.9.0",
            "mode": "diagnostics",
            "ups_baud": 9600,
            "saved_ups_baud": 2400,
            "diagnostics_active": true,
            "diagnostics_remaining_sec": 115
        }"#;
        let status: BridgeStatus = serde_json::from_str(json_str)
            .expect("BridgeStatus v1.9.0 JSON must deserialize cleanly");
        assert_eq!(status.mode, "diagnostics");
        assert_eq!(status.ups_baud, 9600);
        assert_eq!(status.saved_ups_baud, 2400);
        assert!(status.diagnostics_active);
        assert_eq!(status.diagnostics_remaining_sec, 115);

        assert!(!is_bridge_fw_compatible("1.8.1", MIN_DIAGNOSTICS_BRIDGE_FW));
        assert!(is_bridge_fw_compatible("1.9.0", MIN_DIAGNOSTICS_BRIDGE_FW));
        assert!(is_bridge_fw_compatible("2.0.0", MIN_DIAGNOSTICS_BRIDGE_FW));

        assert_eq!(validate_bridge_ups_baud(2400).unwrap(), 2400);
        assert_eq!(validate_bridge_ups_baud(9600).unwrap(), 9600);
        assert_eq!(validate_bridge_ups_baud(115200).unwrap(), 115200);
        assert!(validate_bridge_ups_baud(0).is_err());
        assert!(validate_bridge_ups_baud(14400).is_err());

        let busy_err = parse_jsonrpc_doc(&json!({
            "jsonrpc": "2.0",
            "id": 1,
            "error": { "code": -32001, "message": "Bridge busy in diagnostics mode" }
        }))
        .unwrap_err();
        assert!(matches!(busy_err, ProtocolError::DeviceError(_)));
    }
}
