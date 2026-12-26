use crate::protocol::{DeviceCapabilities, UnlockStage, VoltronicCommand};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum CandidateTransport {
    Serial,
    UsbHid,
    Esp32Bridge,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub enum IdentificationConfidence {
    Confirmed,
    Likely,
    Ambiguous,
    Unidentified,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DeviceCandidate {
    pub candidate_id: String,
    pub transport: CandidateTransport,
    pub port_name: String,
    pub display_label: String,
    pub vid: Option<u16>,
    pub pid: Option<u16>,
    pub manufacturer: Option<String>,
    pub product: Option<String>,
    pub hid_usage_page: Option<u16>,
    pub hid_usage: Option<u16>,
    pub hid_interface: Option<i32>,
    pub hid_path: Option<String>,
    pub serial_port_kind: Option<String>,
    pub confidence: IdentificationConfidence,
    pub is_likely_ups: bool,
    pub match_reasons: Vec<String>,
    pub is_actively_connected: bool,
    pub confirmed_protocol_id: Option<String>,
    pub has_usb_serial: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InventoryDiff {
    pub added: Vec<String>,
    pub removed: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum QueryPhase {
    CoreIdentity,
    ModelAndRating,
    StatusAndCapabilities,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum QueryOutcome {
    Supported,
    UnsupportedNak,
    Timeout,
    ParseFailed,
    TransportError,
    SkippedByProtocol,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiagnosticQueryResult {
    pub command_code: String,
    pub command_name: String,
    pub phase: QueryPhase,
    pub outcome: QueryOutcome,
    pub parsed_summary: Option<String>,
    pub raw_response: Option<String>,
    pub contains_sensitive_data: bool,
    pub error_detail: Option<String>,
    pub duration_ms: u64,
}

/// Current read-back values extracted from Stage T1 queries to pre-fill
/// safe no-op values and restore baselines in the manual Stage T3 Test Bench.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct DiagnosticReadbackValues {
    pub bypass_high_v: Option<u32>,
    pub bypass_low_v: Option<u32>,
    pub bypass_high_hz: Option<f32>,
    pub bypass_low_hz: Option<f32>,
    pub eco_high_v: Option<u32>,
    pub eco_low_v: Option<u32>,
    pub alarm_enabled: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DiagnosticAnalysis {
    pub candidate: DeviceCandidate,
    pub identification_status: IdentificationConfidence,
    pub status_explanation: String,
    pub baud_rates_tried: Vec<u32>,
    pub baud_rate_used: Option<u32>,
    pub confirmed_protocol_id: Option<String>,
    pub firmware_version: Option<String>,
    pub model_name: Option<String>,
    pub manufacturer_reported: Option<String>,
    pub hardware_signature: Option<String>,
    pub serial_number_detected: bool,
    pub raw_serial_number: Option<String>,
    pub capabilities: Option<DeviceCapabilities>,
    pub readback_values: DiagnosticReadbackValues,
    pub queries: Vec<DiagnosticQueryResult>,
    pub app_version: String,
    pub os_name: String,
    pub os_arch: String,
    pub generated_at_utc: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PhysicalObservation {
    NotRecorded,
    Expected,
    NoEffect,
    Unexpected,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ManualStageTestRequest {
    pub candidate_id: String,
    pub port_name: String,
    pub transport: CandidateTransport,
    pub hid_path: Option<String>,
    pub identification_status: IdentificationConfidence,
    pub detected_protocol_id: Option<String>,
    pub baud_rate: Option<u32>,
    pub command: VoltronicCommand,
    pub allow_outside_protocol_family: bool,
    pub t4_confirmed: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ManualStageTestEntry {
    pub id: String,
    pub stage: UnlockStage,
    pub command_code: String,
    pub command_name: String,
    pub parameter_summary: String,
    pub protocol_override_used: bool,
    pub outcome: QueryOutcome,
    pub raw_response: Option<String>,
    pub error_detail: Option<String>,
    pub duration_ms: u64,
    pub executed_at_utc: String,
    pub observation: PhysicalObservation,
    pub observation_note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RedactionOptions {
    pub include_firmware: bool,
    pub include_usb_strings: bool,
    pub include_sanitized_raw_responses: bool,
    pub include_telemetry_structure: bool,
    pub include_live_telemetry_values: bool,
    pub include_serial_number: bool,
    pub include_local_port_path: bool,
    pub include_manual_stage_tests: bool,
    pub user_ups_brand_model: Option<String>,
    pub user_notes: Option<String>,
}

impl Default for RedactionOptions {
    fn default() -> Self {
        Self {
            include_firmware: true,
            include_usb_strings: true,
            include_sanitized_raw_responses: true,
            include_telemetry_structure: true,
            include_live_telemetry_values: false,
            include_serial_number: false,
            include_local_port_path: false,
            include_manual_stage_tests: true,
            user_ups_brand_model: None,
            user_notes: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RenderedDiagnosticsReport {
    pub title: String,
    pub markdown: String,
    pub json: String,
    pub included_sections: Vec<String>,
    pub redacted_fields: Vec<String>,
}
