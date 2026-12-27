use crate::diagnostics::query_parsers::{
    apply_parsed_query_result, is_sensitive_query, query_label,
};
use crate::diagnostics::types::{
    CandidateTransport, DeviceCandidate, DiagnosticAnalysis, DiagnosticQueryResult,
    DiagnosticReadbackValues, IdentificationConfidence, QueryOutcome, QueryPhase,
};
use crate::gate::CommandGate;
use crate::multi_port::MultiPortManager;
use crate::protocol::{
    parse_device_id, parse_firmware_version, parse_protocol_id, DeviceCapabilities, ProtocolError,
    Q1Status, UnlockStage, VoltronicCommand,
};
use crate::serial::{BridgeTransport, HidTransport, PhysicalSerialPort, SerialTransport};
use std::ffi::CString;
use std::time::Instant;

fn run_single_t1_query(
    transport: &mut dyn SerialTransport,
    gate: &CommandGate,
    cmd: &VoltronicCommand,
    phase: QueryPhase,
    protocol_id: Option<&str>,
) -> DiagnosticQueryResult {
    let code = cmd.as_cmd_str().unwrap_or_else(|_| "UNKNOWN".into());
    let name = query_label(cmd).to_string();
    let sensitive = is_sensitive_query(cmd);

    // Strictly enforce Stage T1 via an unauthenticated CommandGate.
    if let Err(err) = gate.check_command(cmd) {
        return DiagnosticQueryResult {
            command_code: code,
            command_name: name,
            phase,
            outcome: QueryOutcome::TransportError,
            parsed_summary: None,
            raw_response: None,
            contains_sensitive_data: sensitive,
            error_detail: Some(err.to_string()),
            duration_ms: 0,
        };
    }

    if let Some(proto) = protocol_id {
        if !cmd.supports_protocol(proto) {
            return DiagnosticQueryResult {
                command_code: code,
                command_name: name,
                phase,
                outcome: QueryOutcome::SkippedByProtocol,
                parsed_summary: Some(format!("Skipped (not part of protocol P{})", proto)),
                raw_response: None,
                contains_sensitive_data: sensitive,
                error_detail: None,
                duration_ms: 0,
            };
        }
    } else if cmd.is_p_series_only() {
        return DiagnosticQueryResult {
            command_code: code,
            command_name: name,
            phase,
            outcome: QueryOutcome::SkippedByProtocol,
            parsed_summary: Some("Skipped (no confirmed P-series protocol)".into()),
            raw_response: None,
            contains_sensitive_data: sensitive,
            error_detail: None,
            duration_ms: 0,
        };
    }

    let start = Instant::now();
    let res = transport.send_command(&code);
    let duration_ms = start.elapsed().as_millis() as u64;

    match res {
        Ok(raw) if raw.trim().eq_ignore_ascii_case("(NAK") => DiagnosticQueryResult {
            command_code: code,
            command_name: name,
            phase,
            outcome: QueryOutcome::UnsupportedNak,
            parsed_summary: None,
            raw_response: Some("(NAK".into()),
            contains_sensitive_data: sensitive,
            error_detail: Some("Device returned NAK".into()),
            duration_ms,
        },
        Ok(raw) => DiagnosticQueryResult {
            command_code: code,
            command_name: name,
            phase,
            outcome: QueryOutcome::Supported,
            parsed_summary: None,
            raw_response: Some(raw),
            contains_sensitive_data: sensitive,
            error_detail: None,
            duration_ms,
        },
        Err(ProtocolError::CommandNak) => DiagnosticQueryResult {
            command_code: code,
            command_name: name,
            phase,
            outcome: QueryOutcome::UnsupportedNak,
            parsed_summary: None,
            raw_response: Some("(NAK".into()),
            contains_sensitive_data: sensitive,
            error_detail: Some("Device returned NAK".into()),
            duration_ms,
        },
        Err(ProtocolError::Timeout) => DiagnosticQueryResult {
            command_code: code,
            command_name: name,
            phase,
            outcome: QueryOutcome::Timeout,
            parsed_summary: None,
            raw_response: None,
            contains_sensitive_data: sensitive,
            error_detail: Some("Timed out waiting for response".into()),
            duration_ms,
        },
        Err(ProtocolError::InvalidResponsePrefix(raw)) => DiagnosticQueryResult {
            command_code: code,
            command_name: name,
            phase,
            outcome: QueryOutcome::ParseFailed,
            parsed_summary: None,
            raw_response: Some(raw),
            contains_sensitive_data: sensitive,
            error_detail: Some("Unexpected response prefix".into()),
            duration_ms,
        },
        Err(err) => DiagnosticQueryResult {
            command_code: code,
            command_name: name,
            phase,
            outcome: QueryOutcome::TransportError,
            parsed_summary: None,
            raw_response: None,
            contains_sensitive_data: sensitive,
            error_detail: Some(err.to_string()),
            duration_ms,
        },
    }
}

/// Runs the strictly Stage T1 read-only diagnostic sequence against any `SerialTransport`.
pub fn analyze_transport(
    transport: &mut dyn SerialTransport,
    candidate: &DeviceCandidate,
    baud_rates_tried: Vec<u32>,
    baud_rate_used: Option<u32>,
) -> DiagnosticAnalysis {
    let gate = CommandGate::new();
    debug_assert_eq!(gate.current_stage(), UnlockStage::T1ReadOnly);

    let mut queries = Vec::new();
    let mut confirmed_protocol_id: Option<String> = None;
    let mut firmware_version: Option<String> = None;
    let mut model_name: Option<String> = None;
    let mut manufacturer_reported: Option<String> = None;
    let mut raw_serial_number: Option<String> = None;
    let mut battery_v: Option<f32> = None;
    let mut rated_va: Option<u32> = None;
    let mut readback = DiagnosticReadbackValues::default();
    let mut saw_any_response = false;
    let mut saw_valid_ups_payload = false;

    // ── Phase 1: Core Identity ───────────────────────────────────────────────
    let mut qpi_res = run_single_t1_query(
        transport,
        &gate,
        &VoltronicCommand::QueryProtocolId,
        QueryPhase::CoreIdentity,
        None,
    );
    if !matches!(qpi_res.outcome, QueryOutcome::Timeout | QueryOutcome::TransportError) {
        saw_any_response = true;
    }
    if let (QueryOutcome::Supported, Some(raw)) = (qpi_res.outcome, qpi_res.raw_response.clone()) {
        match parse_protocol_id(&raw) {
            Ok(pid) => {
                qpi_res.parsed_summary = Some(format!("Protocol P{}", pid));
                confirmed_protocol_id = Some(pid);
                saw_valid_ups_payload = true;
            }
            Err(_) => {
                // Retry QPI once in case stale telemetry sat in the buffer.
                let mut retry = run_single_t1_query(
                    transport,
                    &gate,
                    &VoltronicCommand::QueryProtocolId,
                    QueryPhase::CoreIdentity,
                    None,
                );
                if let Some(retry_raw) = retry.raw_response.clone() {
                    if let Ok(pid) = parse_protocol_id(&retry_raw) {
                        retry.parsed_summary = Some(format!("Protocol P{} (retry)", pid));
                        confirmed_protocol_id = Some(pid);
                        saw_valid_ups_payload = true;
                    } else {
                        retry.outcome = QueryOutcome::ParseFailed;
                        retry.error_detail = Some("Unrecognized QPI response".into());
                    }
                }
                qpi_res = retry;
            }
        }
    }
    queries.push(qpi_res);

    let mut q1_cached: Option<DiagnosticQueryResult> = None;
    if confirmed_protocol_id.is_none() {
        let mut q1_res = run_single_t1_query(
            transport,
            &gate,
            &VoltronicCommand::QuickStatus,
            QueryPhase::StatusAndCapabilities,
            None,
        );
        if !matches!(q1_res.outcome, QueryOutcome::Timeout | QueryOutcome::TransportError) {
            saw_any_response = true;
        }
        if let (QueryOutcome::Supported, Some(raw)) = (q1_res.outcome, q1_res.raw_response.as_deref())
        {
            match Q1Status::parse(raw) {
                Ok(st) => {
                    battery_v = Some(st.battery_voltage_v);
                    q1_res.parsed_summary =
                        Some(format!("Q1 valid ({} status bits)", st.raw_status_bits.len()));
                    confirmed_protocol_id = Some("00".into());
                    saw_valid_ups_payload = true;
                }
                Err(e) => {
                    q1_res.outcome = QueryOutcome::ParseFailed;
                    q1_res.error_detail = Some(e.to_string());
                }
            }
        }
        q1_cached = Some(q1_res);
    }

    let mut qid_res = run_single_t1_query(
        transport,
        &gate,
        &VoltronicCommand::QueryDeviceId,
        QueryPhase::CoreIdentity,
        confirmed_protocol_id.as_deref(),
    );
    if !matches!(qid_res.outcome, QueryOutcome::Timeout | QueryOutcome::TransportError) {
        saw_any_response = true;
    }
    if let (QueryOutcome::Supported, Some(raw)) = (qid_res.outcome, qid_res.raw_response.as_deref())
    {
        match parse_device_id(raw) {
            Ok(sn) if !sn.is_empty() => {
                raw_serial_number = Some(sn);
                qid_res.parsed_summary = Some("Serial number present (redacted by default)".into());
            }
            Ok(_) => {}
            Err(_) => qid_res.outcome = QueryOutcome::ParseFailed,
        }
    }
    queries.push(qid_res);

    let mut qvfw_res = run_single_t1_query(
        transport,
        &gate,
        &VoltronicCommand::QueryFirmwareVersion,
        QueryPhase::CoreIdentity,
        confirmed_protocol_id.as_deref(),
    );
    if !matches!(qvfw_res.outcome, QueryOutcome::Timeout | QueryOutcome::TransportError) {
        saw_any_response = true;
    }
    if let (QueryOutcome::Supported, Some(raw)) = (qvfw_res.outcome, qvfw_res.raw_response.as_deref())
    {
        if let Ok(fw) = parse_firmware_version(raw) {
            if !fw.is_empty() {
                qvfw_res.parsed_summary = Some(format!("Firmware {}", fw));
                firmware_version = Some(fw);
            }
        }
    }
    queries.push(qvfw_res);

    // Handle QuickStatus (reusing Phase 1 result if already probed) before creating the loop closure.
    if let Some(q1_res) = q1_cached {
        queries.push(q1_res);
    } else {
        let mut q1_res = run_single_t1_query(
            transport,
            &gate,
            &VoltronicCommand::QuickStatus,
            QueryPhase::StatusAndCapabilities,
            confirmed_protocol_id.as_deref(),
        );
        if let (QueryOutcome::Supported, Some(raw)) = (q1_res.outcome, q1_res.raw_response.as_deref())
        {
            match Q1Status::parse(raw) {
                Ok(st) => {
                    saw_valid_ups_payload = true;
                    battery_v = Some(st.battery_voltage_v);
                    q1_res.parsed_summary =
                        Some(format!("Valid ({} status bits)", st.raw_status_bits.len()));
                }
                Err(e) => {
                    q1_res.outcome = QueryOutcome::ParseFailed;
                    q1_res.error_detail = Some(e.to_string());
                }
            }
        }
        queries.push(q1_res);
    }

    // ── Phase 2 & Phase 3 Queries ────────────────────────────────────────────
    let mut run_and_parse = |cmd: &VoltronicCommand, phase: QueryPhase| {
        let mut r = run_single_t1_query(
            transport,
            &gate,
            cmd,
            phase,
            confirmed_protocol_id.as_deref(),
        );
        if !matches!(
            r.outcome,
            QueryOutcome::Timeout | QueryOutcome::TransportError | QueryOutcome::SkippedByProtocol
        ) {
            saw_any_response = true;
        }
        let upd = apply_parsed_query_result(cmd, &mut r, &mut readback);
        if upd.valid_ups_payload {
            saw_valid_ups_payload = true;
        }
        if manufacturer_reported.is_none() {
            manufacturer_reported = upd.manufacturer_reported;
        }
        if upd.model_name.is_some()
            && (model_name.is_none() || matches!(cmd, VoltronicCommand::QueryModel))
        {
            model_name = upd.model_name;
        }
        if firmware_version.is_none() {
            firmware_version = upd.firmware_version;
        }
        if battery_v.is_none() {
            battery_v = upd.battery_v;
        }
        if upd.rated_va.is_some() {
            rated_va = upd.rated_va;
        }
        queries.push(r);
    };

    for cmd in [
        VoltronicCommand::QueryUpsInfo,
        VoltronicCommand::QueryRatingMegatec,
        VoltronicCommand::QueryRatingInfo,
        VoltronicCommand::QueryWorkingMode,
        VoltronicCommand::QueryFlags,
        VoltronicCommand::QueryModel,
        VoltronicCommand::QueryPRating,
        VoltronicCommand::QueryEcoWindow,
        VoltronicCommand::QueryBypassVoltage,
        VoltronicCommand::QueryBypassFrequency,
        VoltronicCommand::QueryBatteryCapacity,
        VoltronicCommand::QueryOutletState { group: 1 },
        VoltronicCommand::QueryOutletState { group: 2 },
    ] {
        run_and_parse(&cmd, QueryPhase::ModelAndRating);
    }

    for cmd in [
        VoltronicCommand::QueryStatusQs,
        VoltronicCommand::QueryGeneralStatus,
        VoltronicCommand::QueryWarningStatus,
        VoltronicCommand::QueryBatteryVoltage,
        VoltronicCommand::QueryPStatus,
        VoltronicCommand::QueryPWarning,
        VoltronicCommand::QueryFaultStatus,
    ] {
        run_and_parse(&cmd, QueryPhase::StatusAndCapabilities);
    }

    let (identification_status, status_explanation) = if saw_valid_ups_payload {
        let proto_label = confirmed_protocol_id
            .as_deref()
            .map(|p| format!("P{}", p))
            .unwrap_or_else(|| "unknown".into());
        (
            IdentificationConfidence::Confirmed,
            format!(
                "Confirmed Voltronic/Megatec-compatible UPS (protocol {}).",
                proto_label
            ),
        )
    } else if saw_any_response {
        (
            IdentificationConfidence::Ambiguous,
            "Device responded to Stage T1 queries, but replies were unrecognized or rejected (NAK).".into(),
        )
    } else {
        (
            IdentificationConfidence::Unidentified,
            "No valid response received to Stage T1 read-only queries. Check cable, baud rate, or port selection.".into(),
        )
    };

    let capabilities = confirmed_protocol_id
        .as_deref()
        .map(DeviceCapabilities::for_protocol);
    let hardware_signature = confirmed_protocol_id
        .as_deref()
        .map(|p| crate::serial::scanner::compute_hardware_signature(p, battery_v, rated_va));

    DiagnosticAnalysis {
        candidate: candidate.clone(),
        identification_status,
        status_explanation,
        baud_rates_tried,
        baud_rate_used,
        confirmed_protocol_id,
        firmware_version,
        model_name,
        manufacturer_reported,
        hardware_signature,
        serial_number_detected: raw_serial_number.is_some(),
        raw_serial_number,
        capabilities,
        readback_values: readback,
        queries,
        bridge_context: None,
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        os_name: std::env::consts::OS.to_string(),
        os_arch: std::env::consts::ARCH.to_string(),
        generated_at_utc: chrono::Utc::now().to_rfc3339(),
    }
}

fn open_error_analysis(
    candidate: &DeviceCandidate,
    baud_rates_tried: Vec<u32>,
    err_msg: String,
) -> DiagnosticAnalysis {
    DiagnosticAnalysis {
        candidate: candidate.clone(),
        identification_status: IdentificationConfidence::Unidentified,
        status_explanation: format!("Unable to open device transport: {}", err_msg),
        baud_rates_tried,
        baud_rate_used: None,
        confirmed_protocol_id: None,
        firmware_version: None,
        model_name: None,
        manufacturer_reported: None,
        hardware_signature: None,
        serial_number_detected: false,
        raw_serial_number: None,
        capabilities: None,
        readback_values: DiagnosticReadbackValues::default(),
        queries: Vec::new(),
        bridge_context: None,
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        os_name: std::env::consts::OS.to_string(),
        os_arch: std::env::consts::ARCH.to_string(),
        generated_at_utc: chrono::Utc::now().to_rfc3339(),
    }
}

struct ActiveManagerTransport<'a> {
    manager: &'a MultiPortManager,
    port_name: &'a str,
}

impl SerialTransport for ActiveManagerTransport<'_> {
    fn send_command(&mut self, cmd_str: &str) -> Result<String, ProtocolError> {
        self.manager
            .with_device_transport(self.port_name, |transport, _dev| {
                transport.send_command_force_refresh(cmd_str, true)
            })
            .and_then(|(_, res)| res)
    }

    fn port_name(&self) -> &str {
        self.port_name
    }
}

struct BridgeDiagManagerTransport<'a> {
    manager: &'a MultiPortManager,
    port_name: &'a str,
    diag_token: Option<&'a str>,
}

impl SerialTransport for BridgeDiagManagerTransport<'_> {
    fn send_command(&mut self, cmd_str: &str) -> Result<String, ProtocolError> {
        self.manager
            .with_bridge_transport(Some(self.port_name), |bridge, _key| {
                bridge.send_command_diagnostics(cmd_str, self.diag_token)
            })
    }

    fn port_name(&self) -> &str {
        self.port_name
    }
}

struct BridgeDiagOwnedTransport<'a> {
    bridge: &'a mut BridgeTransport,
    diag_token: Option<&'a str>,
}

impl SerialTransport for BridgeDiagOwnedTransport<'_> {
    fn send_command(&mut self, cmd_str: &str) -> Result<String, ProtocolError> {
        self.bridge
            .send_command_diagnostics(cmd_str, self.diag_token)
    }

    fn port_name(&self) -> &str {
        self.bridge.port_name()
    }
}

fn build_bridge_context(
    status: &crate::serial::bridge_adapter::BridgeStatus,
    port_name: &str,
) -> crate::diagnostics::types::BridgeDiagnosticContext {
    let recent_ups_logs: Vec<String> = crate::serial::bridge_adapter::get_bridge_log_buffer()
        .lock()
        .ok()
        .map(|buf| {
            buf.iter()
                .filter(|e| {
                    e.bridge_port.as_deref() == Some(port_name)
                        && (e.msg.contains("[UPS]")
                            || e.msg.contains("[DIAG]")
                            || e.source == "ESP32-FW")
                })
                .rev()
                .take(25)
                .map(|e| format!("[{}] [{}] {}", e.level, e.source, e.msg))
                .collect::<Vec<_>>()
                .into_iter()
                .rev()
                .collect()
        })
        .unwrap_or_default();

    crate::diagnostics::types::BridgeDiagnosticContext {
        firmware_version: status.fw.clone(),
        active_transport: status.active_transport.clone(),
        ups_baud: if status.ups_baud > 0 { status.ups_baud } else { 2400 },
        saved_ups_baud: if status.saved_ups_baud > 0 {
            status.saved_ups_baud
        } else {
            2400
        },
        mode: status.mode.clone(),
        psram_active: status.psram_active,
        cache_hits: status.cache_hits,
        cache_misses: status.cache_misses,
        raw_mac: (!status.mac.trim().is_empty()).then(|| status.mac.clone()),
        raw_ssid: (!status.ssid.trim().is_empty()).then(|| status.ssid.clone()),
        raw_ip: (!status.ip.trim().is_empty()).then(|| status.ip.clone()),
        recent_ups_logs,
    }
}

fn build_bridge_baud_list(manual_baud_rate: Option<u32>, saved_baud: u32) -> Vec<u32> {
    if let Some(b) = manual_baud_rate {
        return vec![b];
    }
    let mut rates = Vec::new();
    for b in [saved_baud, 2400, 9600] {
        if b > 0 && !rates.contains(&b) {
            rates.push(b);
        }
    }
    rates
}

fn analyze_bridge_candidate(
    candidate: &DeviceCandidate,
    manual_baud_rate: Option<u32>,
    external_diag_token: Option<&str>,
    manager: &MultiPortManager,
) -> DiagnosticAnalysis {
    use crate::serial::bridge_adapter::{is_bridge_fw_compatible, MIN_DIAGNOSTICS_BRIDGE_FW};

    let is_active = manager.is_connected(&candidate.port_name);

    if is_active {
        let status = match manager.with_bridge_transport(Some(&candidate.port_name), |b, _| b.ping()) {
            Ok(st) => st,
            Err(e) => return open_error_analysis(candidate, Vec::new(), e.to_string()),
        };

        if !is_bridge_fw_compatible(&status.fw, MIN_DIAGNOSTICS_BRIDGE_FW) {
            return open_error_analysis(
                candidate,
                Vec::new(),
                format!(
                    "ESP32 Bridge firmware v{} does not support Diagnostics (requires v{} or newer). Update firmware in IoT Bridge → Firmware & OTA.",
                    status.fw, MIN_DIAGNOSTICS_BRIDGE_FW
                ),
            );
        }

        let mut owned_token: Option<String> = None;
        if external_diag_token.is_none() {
            match manager.with_bridge_transport(Some(&candidate.port_name), |b, _| {
                b.enter_diagnostics(Some(60_000))
            }) {
                Ok(lease) => owned_token = Some(lease.diag_token),
                Err(e) => return open_error_analysis(candidate, Vec::new(), e.to_string()),
            }
        }
        let active_tok = external_diag_token.or(owned_token.as_deref());

        let baud_list = build_bridge_baud_list(manual_baud_rate, status.saved_ups_baud);
        let mut current_baud = status.ups_baud;
        let mut tried = Vec::new();
        let mut last_analysis: Option<DiagnosticAnalysis> = None;

        for baud in baud_list {
            if baud != current_baud {
                let set_res = manager.with_bridge_transport(Some(&candidate.port_name), |b, _| {
                    b.set_ups_baud(baud, false, active_tok)
                });
                match set_res {
                    Ok(_) => current_baud = baud,
                    Err(e) => {
                        if let Some(ref tok) = owned_token {
                            let _ = manager.with_bridge_transport(Some(&candidate.port_name), |b, _| {
                                b.exit_diagnostics(tok)
                            });
                        }
                        return open_error_analysis(candidate, tried, e.to_string());
                    }
                }
            }
            tried.push(baud);
            let mut transport = BridgeDiagManagerTransport {
                manager,
                port_name: &candidate.port_name,
                diag_token: active_tok,
            };
            let mut analysis =
                analyze_transport(&mut transport, candidate, tried.clone(), Some(baud));
            let mut ctx = build_bridge_context(&status, &candidate.port_name);
            ctx.ups_baud = baud;
            analysis.bridge_context = Some(ctx);
            if analysis.identification_status != IdentificationConfidence::Unidentified {
                if let Some(ref tok) = owned_token {
                    let _ = manager.with_bridge_transport(Some(&candidate.port_name), |b, _| {
                        b.exit_diagnostics(tok)
                    });
                }
                return analysis;
            }
            last_analysis = Some(analysis);
        }

        if let Some(ref tok) = owned_token {
            let _ = manager.with_bridge_transport(Some(&candidate.port_name), |b, _| {
                b.exit_diagnostics(tok)
            });
        }

        if let Some(mut analysis) = last_analysis {
            analysis.baud_rates_tried = tried;
            analysis
        } else {
            open_error_analysis(candidate, tried, "No valid bridge baud rates to probe".into())
        }
    } else {
        let mut bridge = match BridgeTransport::open(&candidate.port_name, None) {
            Ok(b) => b,
            Err(e) => return open_error_analysis(candidate, Vec::new(), e.to_string()),
        };

        let status = match bridge.ping() {
            Ok(st) => st,
            Err(e) => return open_error_analysis(candidate, Vec::new(), e.to_string()),
        };

        if !is_bridge_fw_compatible(&status.fw, MIN_DIAGNOSTICS_BRIDGE_FW) {
            return open_error_analysis(
                candidate,
                Vec::new(),
                format!(
                    "ESP32 Bridge firmware v{} does not support Diagnostics (requires v{} or newer). Update firmware in IoT Bridge → Firmware & OTA.",
                    status.fw, MIN_DIAGNOSTICS_BRIDGE_FW
                ),
            );
        }

        let mut owned_token: Option<String> = None;
        if external_diag_token.is_none() {
            match bridge.enter_diagnostics(Some(60_000)) {
                Ok(lease) => owned_token = Some(lease.diag_token),
                Err(e) => return open_error_analysis(candidate, Vec::new(), e.to_string()),
            }
        }
        let active_tok = external_diag_token
            .map(str::to_string)
            .or_else(|| owned_token.clone());

        let baud_list = build_bridge_baud_list(manual_baud_rate, status.saved_ups_baud);
        let mut current_baud = status.ups_baud;
        let mut tried = Vec::new();
        let mut last_analysis: Option<DiagnosticAnalysis> = None;

        for baud in baud_list {
            if baud != current_baud {
                if let Err(e) = bridge.set_ups_baud(baud, false, active_tok.as_deref()) {
                    if let Some(ref tok) = owned_token {
                        let _ = bridge.exit_diagnostics(tok);
                    }
                    return open_error_analysis(candidate, tried, e.to_string());
                }
                current_baud = baud;
            }
            tried.push(baud);
            let mut transport = BridgeDiagOwnedTransport {
                bridge: &mut bridge,
                diag_token: active_tok.as_deref(),
            };
            let mut analysis =
                analyze_transport(&mut transport, candidate, tried.clone(), Some(baud));
            let mut ctx = build_bridge_context(&status, &candidate.port_name);
            ctx.ups_baud = baud;
            analysis.bridge_context = Some(ctx);
            if analysis.identification_status != IdentificationConfidence::Unidentified {
                if let Some(ref tok) = owned_token {
                    let _ = bridge.exit_diagnostics(tok);
                }
                return analysis;
            }
            last_analysis = Some(analysis);
        }

        if let Some(ref tok) = owned_token {
            let _ = bridge.exit_diagnostics(tok);
        }

        if let Some(mut analysis) = last_analysis {
            analysis.baud_rates_tried = tried;
            analysis
        } else {
            open_error_analysis(candidate, tried, "No valid bridge baud rates to probe".into())
        }
    }
}

/// Analyzes a selected candidate using strictly Stage T1 read-only commands.
/// For `Esp32Bridge`, enforces firmware `>= 1.9.0`, uses `force_refresh`, and probes UART1 baud rates.
pub fn analyze_candidate_with_diag_token(
    candidate: &DeviceCandidate,
    manual_baud_rate: Option<u32>,
    diag_token: Option<&str>,
    manager: &MultiPortManager,
) -> DiagnosticAnalysis {
    if candidate.transport == CandidateTransport::Esp32Bridge {
        return analyze_bridge_candidate(candidate, manual_baud_rate, diag_token, manager);
    }

    if manager.is_connected(&candidate.port_name) {
        let mut transport = ActiveManagerTransport {
            manager,
            port_name: &candidate.port_name,
        };
        return analyze_transport(&mut transport, candidate, Vec::new(), None);
    }

    match candidate.transport {
        CandidateTransport::Esp32Bridge => unreachable!(),
        CandidateTransport::UsbHid => {
            let opened = if let Some(path_str) = candidate.hid_path.as_deref() {
                match CString::new(path_str) {
                    Ok(cpath) => HidTransport::open_path(&cpath, &candidate.port_name),
                    Err(e) => Err(ProtocolError::DeviceError(format!(
                        "Invalid HID device path: {}",
                        e
                    ))),
                }
            } else {
                HidTransport::open_by_port_name(&candidate.port_name)
            };
            match opened {
                Ok(mut transport) => analyze_transport(&mut transport, candidate, Vec::new(), None),
                Err(e) => open_error_analysis(candidate, Vec::new(), e.to_string()),
            }
        }
        CandidateTransport::Serial => {
            let baud_rates: Vec<u32> = match manual_baud_rate {
                Some(b) => vec![b],
                None => vec![2400, 9600],
            };
            let mut tried = Vec::new();
            let mut last_analysis: Option<DiagnosticAnalysis> = None;
            let mut last_err: Option<String> = None;

            for baud in baud_rates {
                tried.push(baud);
                match PhysicalSerialPort::open(&candidate.port_name, baud) {
                    Ok(mut transport) => {
                        let analysis =
                            analyze_transport(&mut transport, candidate, tried.clone(), Some(baud));
                        if analysis.identification_status != IdentificationConfidence::Unidentified {
                            return analysis;
                        }
                        last_analysis = Some(analysis);
                    }
                    Err(e) => last_err = Some(e.to_string()),
                }
            }

            if let Some(mut analysis) = last_analysis {
                analysis.baud_rates_tried = tried;
                analysis
            } else {
                open_error_analysis(
                    candidate,
                    tried,
                    last_err.unwrap_or_else(|| "Failed to open serial port".into()),
                )
            }
        }
    }
}

/// Backwards-compatible wrapper delegating to `analyze_candidate_with_diag_token`.
pub fn analyze_candidate(
    candidate: &DeviceCandidate,
    manual_baud_rate: Option<u32>,
    manager: &MultiPortManager,
) -> DiagnosticAnalysis {
    analyze_candidate_with_diag_token(candidate, manual_baud_rate, None, manager)
}
