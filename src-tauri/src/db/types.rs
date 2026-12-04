use chrono::{DateTime, TimeZone, Utc};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TelemetryRecord {
    pub id: Option<i64>,
    pub timestamp: String,
    pub ups_id: String,
    pub grid_voltage: f32,
    pub output_voltage: f32,
    pub grid_frequency: f32,
    pub output_frequency: f32,
    pub load_pct: u32,
    pub output_watts: u32,
    pub battery_voltage: f32,
    pub temperature_c: i32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EventLogRecord {
    pub id: Option<i64>,
    pub timestamp: String,
    pub ups_id: Option<String>,
    pub event_type: String,
    #[serde(default = "default_severity")]
    pub severity: String,
    pub message: String,
    #[serde(default)]
    pub acknowledged: bool,
}

fn default_severity() -> String {
    "info".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSettings {
    pub poll_interval_secs: u64,
    pub battery_bridge_enabled: bool,
    pub auto_shutdown_enabled: bool,
    pub shutdown_battery_pct: u32,
    pub close_to_minimize: bool,
    pub start_minimized: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            poll_interval_secs: 10,
            battery_bridge_enabled: true,
            auto_shutdown_enabled: false,
            shutdown_battery_pct: 15,
            close_to_minimize: true,
            start_minimized: true,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct UpsMetadata {
    pub unique_id: String,
    pub name: String,
    pub usb_uuid: Option<String>,
    pub bridge_mac: Option<String>,
    pub hardware_signature: Option<String>,
    pub rated_va: u32,
    pub power_factor: f32,
    pub rated_watts: u32,
    pub battery_voltage: u32,
    pub battery_capacity_ah: f32,
    pub battery_chemistry: String,
    pub topology: String,
    #[serde(default = "default_poll_interval")]
    pub poll_interval_secs: u64,
    pub bridge_ws_host: Option<String>,
    pub last_port: Option<String>,
    #[serde(default)]
    pub is_primary: bool,
    pub updated_at: String,
}

fn default_poll_interval() -> u64 {
    10
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DbStats {
    pub file_size_bytes: u64,
    pub wal_size_bytes: u64,
    pub telemetry_count: u64,
    pub events_count: u64,
    pub profiles_count: u64,
    pub oldest_telemetry: Option<String>,
    pub newest_telemetry: Option<String>,
    pub db_path: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct AutoPruneConfig {
    pub enabled: bool,
    pub retention_days: u32,
}

impl Default for AutoPruneConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            retention_days: 90,
        }
    }
}

/// Parses an RFC3339 timestamp string (or integer millisecond string) into Unix epoch milliseconds.
pub fn rfc3339_to_epoch_ms(s: &str) -> i64 {
    if let Ok(dt) = DateTime::parse_from_rfc3339(s) {
        return dt.timestamp_millis();
    }
    if let Ok(ms) = s.trim().parse::<i64>() {
        return ms;
    }
    Utc::now().timestamp_millis()
}

/// Formats Unix epoch milliseconds into an RFC3339 UTC string.
pub fn epoch_ms_to_rfc3339(ms: i64) -> String {
    Utc.timestamp_millis_opt(ms)
        .single()
        .unwrap_or_else(Utc::now)
        .to_rfc3339()
}
