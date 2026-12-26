use crate::diagnostics::types::{DiagnosticQueryResult, DiagnosticReadbackValues, QueryOutcome};
use crate::protocol::{
    parse_megatec_rating, parse_megatec_ups_info, parse_qfs, parse_qsk, PBatteryInfo, PFlags,
    PFrequencyWindow, PGeneralStatus, PModel, PRating, PVoltageWindow, PWarnings, PWorkMode,
    Q1Status, QpigsStatus, QpiriRatings, QpiwsWarnings, VoltronicCommand,
};

pub(crate) fn query_label(cmd: &VoltronicCommand) -> &'static str {
    match cmd {
        VoltronicCommand::QueryProtocolId => "Protocol ID",
        VoltronicCommand::QueryDeviceId => "Device Serial ID",
        VoltronicCommand::QueryFirmwareVersion => "Firmware Version",
        VoltronicCommand::QueryUpsInfo => "Megatec UPS Info",
        VoltronicCommand::QueryRatingMegatec => "Megatec Rating Info",
        VoltronicCommand::QueryRatingInfo => "Rating Info",
        VoltronicCommand::QueryWorkingMode => "Working Mode",
        VoltronicCommand::QueryFlags => "Capability Flags",
        VoltronicCommand::QueryModel => "Model Descriptor",
        VoltronicCommand::QueryPRating => "P-Series Rating",
        VoltronicCommand::QueryEcoWindow => "ECO Voltage Window",
        VoltronicCommand::QueryBypassVoltage => "Bypass Voltage Window",
        VoltronicCommand::QueryBypassFrequency => "Bypass Frequency Window",
        VoltronicCommand::QueryBatteryCapacity => "Battery Capacity (Ah)",
        VoltronicCommand::QueryOutletState { group: 1 } => "Outlet Group 1 State",
        VoltronicCommand::QueryOutletState { .. } => "Outlet Group 2 State",
        VoltronicCommand::QuickStatus => "Quick Status",
        VoltronicCommand::QueryStatusQs => "QS Status",
        VoltronicCommand::QueryGeneralStatus => "General Status",
        VoltronicCommand::QueryWarningStatus => "Warning Status",
        VoltronicCommand::QueryBatteryVoltage => "Battery Info",
        VoltronicCommand::QueryPStatus => "P-Series Status",
        VoltronicCommand::QueryPWarning => "P-Series Warnings",
        VoltronicCommand::QueryFaultStatus => "Fault Status",
        _ => "Query",
    }
}

pub(crate) fn is_sensitive_query(cmd: &VoltronicCommand) -> bool {
    matches!(
        cmd,
        VoltronicCommand::QueryDeviceId
            | VoltronicCommand::QuickStatus
            | VoltronicCommand::QueryStatusQs
            | VoltronicCommand::QueryGeneralStatus
            | VoltronicCommand::QueryWarningStatus
            | VoltronicCommand::QueryBatteryVoltage
            | VoltronicCommand::QueryPStatus
            | VoltronicCommand::QueryPWarning
            | VoltronicCommand::QueryFaultStatus
    )
}

#[derive(Default)]
pub(crate) struct ParsedMetadataUpdate {
    pub manufacturer_reported: Option<String>,
    pub model_name: Option<String>,
    pub firmware_version: Option<String>,
    pub battery_v: Option<f32>,
    pub rated_va: Option<u32>,
    pub valid_ups_payload: bool,
}

/// Parses a supported Stage T1 response for Phase 2/3 queries, updating `result`
/// and `readback` in place and returning any newly confirmed metadata fields.
pub(crate) fn apply_parsed_query_result(
    cmd: &VoltronicCommand,
    result: &mut DiagnosticQueryResult,
    readback: &mut DiagnosticReadbackValues,
) -> ParsedMetadataUpdate {
    let mut update = ParsedMetadataUpdate::default();
    if result.outcome != QueryOutcome::Supported {
        return update;
    }
    let Some(raw) = result.raw_response.as_deref() else {
        return update;
    };

    let mut set_parse_err = |msg: String| {
        result.outcome = QueryOutcome::ParseFailed;
        result.error_detail = Some(msg);
    };

    match cmd {
        VoltronicCommand::QueryUpsInfo => match parse_megatec_ups_info(raw) {
            Ok(info) => {
                update.valid_ups_payload = true;
                if !info.company.is_empty() {
                    update.manufacturer_reported = Some(info.company.clone());
                }
                if !info.model.is_empty() {
                    update.model_name = Some(info.model.clone());
                }
                if !info.version.is_empty() {
                    update.firmware_version = Some(info.version.clone());
                }
                result.parsed_summary = Some(
                    format!("{} {} {}", info.company, info.model, info.version)
                        .trim()
                        .to_string(),
                );
            }
            Err(e) => set_parse_err(e.to_string()),
        },
        VoltronicCommand::QueryRatingMegatec => match parse_megatec_rating(raw) {
            Ok(rt) => {
                update.valid_ups_payload = true;
                if rt.battery_voltage_v > 0.0 {
                    update.battery_v = Some(rt.battery_voltage_v);
                }
                result.parsed_summary = Some(format!(
                    "{:.1}V / {:.1}A / Bat {:.1}V / {:.1}Hz",
                    rt.rating_voltage_v, rt.rating_current_a, rt.battery_voltage_v, rt.frequency_hz
                ));
            }
            Err(e) => set_parse_err(e.to_string()),
        },
        VoltronicCommand::QueryRatingInfo => match QpiriRatings::parse(raw) {
            Ok(rt) => {
                update.valid_ups_payload = true;
                update.rated_va = Some(rt.rated_output_apparent_power_va);
                if rt.rated_battery_voltage_v > 0.0 {
                    update.battery_v = Some(rt.rated_battery_voltage_v);
                }
                result.parsed_summary = Some(format!(
                    "{}VA / {}W / {:.0}V / Bat {:.0}V",
                    rt.rated_output_apparent_power_va,
                    rt.rated_output_active_power_w,
                    rt.rated_output_voltage_v,
                    rt.rated_battery_voltage_v
                ));
            }
            Err(e) => set_parse_err(e.to_string()),
        },
        VoltronicCommand::QueryWorkingMode => match PWorkMode::parse(raw) {
            Ok(mode) => result.parsed_summary = Some(format!("Mode: {:?}", mode)),
            Err(e) => set_parse_err(e.to_string()),
        },
        VoltronicCommand::QueryFlags => match PFlags::parse(raw) {
            Ok(flags) => {
                readback.alarm_enabled = Some(flags.is_enabled('a'));
                result.parsed_summary = Some(format!(
                    "Enabled: {}, Disabled: {}",
                    flags.enabled.iter().collect::<String>(),
                    flags.disabled.iter().collect::<String>()
                ));
            }
            Err(e) => set_parse_err(e.to_string()),
        },
        VoltronicCommand::QueryModel => match PModel::parse(raw) {
            Ok(m) => {
                update.valid_ups_payload = true;
                update.model_name = Some(m.model_name.clone());
                update.rated_va = Some(m.va_rating);
                result.parsed_summary = Some(format!("{} ({}VA)", m.model_name, m.va_rating));
            }
            Err(e) => set_parse_err(e.to_string()),
        },
        VoltronicCommand::QueryPRating => match PRating::parse(raw) {
            Ok(rt) => {
                if rt.battery_nominal_voltage_v > 0.0 {
                    update.battery_v = Some(rt.battery_nominal_voltage_v);
                }
                result.parsed_summary = Some(format!(
                    "{:.1}V / {}A / Bat {:.1}V / {:.1}Hz",
                    rt.rated_output_voltage_v,
                    rt.rated_output_current_a,
                    rt.battery_nominal_voltage_v,
                    rt.rated_frequency_hz
                ));
            }
            Err(e) => set_parse_err(e.to_string()),
        },
        VoltronicCommand::QueryEcoWindow => match PVoltageWindow::parse_qhe(raw) {
            Ok(w) => {
                readback.eco_high_v = Some(w.high_v);
                readback.eco_low_v = Some(w.low_v);
                result.parsed_summary = Some(format!("{}V – {}V", w.low_v, w.high_v));
            }
            Err(e) => set_parse_err(e.to_string()),
        },
        VoltronicCommand::QueryBypassVoltage => match PVoltageWindow::parse_qbyv(raw) {
            Ok(w) => {
                readback.bypass_high_v = Some(w.high_v);
                readback.bypass_low_v = Some(w.low_v);
                result.parsed_summary = Some(format!("{}V – {}V", w.low_v, w.high_v));
            }
            Err(e) => set_parse_err(e.to_string()),
        },
        VoltronicCommand::QueryBypassFrequency => match PFrequencyWindow::parse(raw) {
            Ok(w) => {
                readback.bypass_high_hz = Some(w.high_hz);
                readback.bypass_low_hz = Some(w.low_hz);
                result.parsed_summary = Some(format!("{:.1}Hz – {:.1}Hz", w.low_hz, w.high_hz));
            }
            Err(e) => set_parse_err(e.to_string()),
        },
        VoltronicCommand::QueryBatteryCapacity => {
            result.parsed_summary = Some("Capacity reported".into());
        }
        VoltronicCommand::QueryOutletState { group } => match parse_qsk(raw) {
            Ok(on) => {
                result.parsed_summary = Some(format!(
                    "Outlet group {}: {}",
                    group,
                    if on { "ON" } else { "OFF" }
                ));
            }
            Err(e) => set_parse_err(e.to_string()),
        },
        VoltronicCommand::QueryStatusQs => match Q1Status::parse_qs(raw) {
            Ok(st) => {
                update.valid_ups_payload = true;
                if st.battery_voltage_v > 0.0 {
                    update.battery_v = Some(st.battery_voltage_v);
                }
                result.parsed_summary =
                    Some(format!("QS valid ({} status bits)", st.raw_status_bits.len()));
            }
            Err(e) => set_parse_err(e.to_string()),
        },
        VoltronicCommand::QueryGeneralStatus => match QpigsStatus::parse(raw) {
            Ok(st) => {
                update.valid_ups_payload = true;
                if st.battery_voltage_v > 0.0 {
                    update.battery_v = Some(st.battery_voltage_v);
                }
                result.parsed_summary = Some("QPIGS format valid".into());
            }
            Err(e) => set_parse_err(e.to_string()),
        },
        VoltronicCommand::QueryWarningStatus => match QpiwsWarnings::parse(raw) {
            Ok(w) => {
                result.parsed_summary = Some(format!("{} warning bits", w.raw_bits.len()));
            }
            Err(e) => set_parse_err(e.to_string()),
        },
        VoltronicCommand::QueryBatteryVoltage => match PBatteryInfo::parse(raw) {
            Ok(b) => {
                update.battery_v = Some(b.voltage_v);
                result.parsed_summary = Some(format!(
                    "{} series x {} parallel",
                    b.batteries_in_series, b.parallel_groups
                ));
            }
            Err(e) => set_parse_err(e.to_string()),
        },
        VoltronicCommand::QueryPStatus => match PGeneralStatus::parse(raw) {
            Ok(st) => {
                update.valid_ups_payload = true;
                update.battery_v = st.battery_voltage_v;
                result.parsed_summary =
                    Some(format!("QGS valid ({} status bits)", st.status_bits.len()));
            }
            Err(e) => set_parse_err(e.to_string()),
        },
        VoltronicCommand::QueryPWarning => match PWarnings::parse(raw) {
            Ok(w) => {
                result.parsed_summary =
                    Some(format!("{} bits ({} active)", w.bits.len(), w.active.len()));
            }
            Err(e) => set_parse_err(e.to_string()),
        },
        VoltronicCommand::QueryFaultStatus => match parse_qfs(raw) {
            Ok(None) => result.parsed_summary = Some("No active fault (OK)".into()),
            Ok(Some(_)) => result.parsed_summary = Some("Fault code reported".into()),
            Err(e) => set_parse_err(e.to_string()),
        },
        _ => {}
    }

    update
}
