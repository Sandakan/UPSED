use crate::diagnostics::types::{
    CandidateTransport, IdentificationConfidence, ManualStageTestEntry, ManualStageTestRequest,
    PhysicalObservation, QueryOutcome,
};
use crate::gate::CommandGate;
use crate::multi_port::MultiPortManager;
use crate::protocol::{ProtocolError, UnlockStage, VoltronicCommand};
use crate::serial::{BridgeTransport, HidTransport, PhysicalSerialPort, SerialTransport};
use std::ffi::CString;
use std::time::{Duration, Instant};

/// Maximum age of an explicit credential/OS verification accepted for manual Stage T4 tests.
pub const T4_FRESH_AUTH_WINDOW: Duration = Duration::from_secs(60);

fn command_name_and_params(cmd: &VoltronicCommand) -> (&'static str, String) {
    match cmd {
        VoltronicCommand::BuzzerToggle => ("Buzzer Toggle (with legacy Q fallback)", "none".into()),
        VoltronicCommand::BuzzerOn => ("Buzzer On", "none".into()),
        VoltronicCommand::BuzzerOff => ("Buzzer Off", "none".into()),
        VoltronicCommand::TenSecondTest => ("10-Second Battery Test", "10s".into()),
        VoltronicCommand::CancelTest => ("Cancel Battery Test", "none".into()),
        VoltronicCommand::TestForMinutes(m) => ("Timed Battery Test", format!("{} min", m)),
        VoltronicCommand::TestUntilLow => ("Test Until Battery Low", "until low".into()),
        VoltronicCommand::SetBypassHighVoltage(v) => ("Set Bypass High Voltage", format!("{} V", v)),
        VoltronicCommand::SetBypassLowVoltage(v) => ("Set Bypass Low Voltage", format!("{} V", v)),
        VoltronicCommand::SetBypassHighFrequency(hz) => {
            ("Set Bypass High Frequency", format!("{:.1} Hz", hz))
        }
        VoltronicCommand::SetBypassLowFrequency(hz) => {
            ("Set Bypass Low Frequency", format!("{:.1} Hz", hz))
        }
        VoltronicCommand::SetEcoHigh(v) => ("Set ECO High Voltage", format!("{} V", v)),
        VoltronicCommand::SetEcoLow(v) => ("Set ECO Low Voltage", format!("{} V", v)),
        VoltronicCommand::SetMaxBackupMinutes(m) => ("Set Max Backup Minutes", format!("{} min", m)),
        VoltronicCommand::SetAlarmEnabled(on) => {
            ("Set Audible Alarm Enabled", if *on { "enabled" } else { "disabled" }.into())
        }
        VoltronicCommand::ShutdownWithDelay { minutes } => {
            ("Delayed Shutdown", format!("{:.1} min", minutes))
        }
        VoltronicCommand::ShutdownAndRestore {
            minutes,
            restore_minutes,
        } => (
            "Shutdown & Restore",
            format!("{:.1} min / restore {} min", minutes, restore_minutes),
        ),
        VoltronicCommand::CancelShutdown => ("Cancel Shutdown", "none".into()),
        VoltronicCommand::OutputOn => ("Output On", "none".into()),
        VoltronicCommand::OutputOff => ("Output Off", "none".into()),
        VoltronicCommand::OutletOn { group } => ("Outlet Group On", format!("group {}", group)),
        VoltronicCommand::OutletOff { group } => ("Outlet Group Off", format!("group {}", group)),
        _ => ("Stage T1 Query", "none".into()),
    }
}

/// Executes a single manual Stage T2–T4 command against any `SerialTransport`
/// with full eligibility, `CommandGate`, Stage T4 fresh-auth + confirmation,
/// protocol-family, and parameter range enforcement.
pub fn execute_manual_stage_test_on_transport(
    transport: &mut dyn SerialTransport,
    req: &ManualStageTestRequest,
    gate: &CommandGate,
) -> Result<ManualStageTestEntry, String> {
    if req.identification_status == IdentificationConfidence::Unidentified {
        return Err(
            "Manual higher-stage testing is disabled for unidentified/unresponsive devices.".into(),
        );
    }

    let stage = req.command.required_stage();
    if stage == UnlockStage::T1ReadOnly {
        return Err(
            "Manual stage test bench only accepts Stage T2, T3, or T4 commands.".into(),
        );
    }

    // 1. Always pass through CommandGate first.
    gate.check_command(&req.command).map_err(|e| e.to_string())?;

    // 2. Stage T4 defense-in-depth: explicit confirmation flag + fresh verification window.
    if stage == UnlockStage::T4PowerControl {
        if !req.t4_confirmed {
            return Err(
                "Stage T4 power control tests require explicit unloaded-UPS confirmation.".into(),
            );
        }
        gate.check_fresh_verification(T4_FRESH_AUTH_WINDOW)
            .map_err(|e| e.to_string())?;
    }

    // 3. Enforce protocol-family support unless explicitly overridden (still validates ranges!).
    let proto = req.detected_protocol_id.as_deref().unwrap_or("");
    let protocol_override_used =
        req.allow_outside_protocol_family && !req.command.supports_protocol(proto);
    let mut wire_cmd = if req.allow_outside_protocol_family {
        req.command.as_cmd_str()?
    } else {
        req.command.as_cmd_str_for(proto)?
    };

    let (cmd_name, mut param_summary) = command_name_and_params(&req.command);

    let normalize_nak = |r: Result<String, ProtocolError>| match r {
        Ok(ref s) if s.trim().eq_ignore_ascii_case("(NAK") => Err(ProtocolError::CommandNak),
        other => other,
    };

    let start = Instant::now();
    let mut res = normalize_nak(transport.send_command(&wire_cmd));
    if matches!(req.command, VoltronicCommand::BuzzerToggle)
        && matches!(res, Err(ProtocolError::CommandNak))
    {
        // Legacy 1994 Megatec fallback: retry with 'Q' when BZOFF receives NAK.
        wire_cmd = "Q".to_string();
        param_summary = "fallback Q after BZOFF NAK".to_string();
        res = normalize_nak(transport.send_command("Q"));
    }
    let duration_ms = start.elapsed().as_millis() as u64;

    let (outcome, raw_response, error_detail) = match res {
        Ok(raw) => (QueryOutcome::Supported, Some(raw), None),
        Err(ProtocolError::CommandNak) => (
            QueryOutcome::UnsupportedNak,
            Some("(NAK".into()),
            Some("Device returned NAK".into()),
        ),
        Err(ProtocolError::Timeout) => (
            QueryOutcome::Timeout,
            None,
            Some("Timed out waiting for response".into()),
        ),
        Err(ProtocolError::InvalidResponsePrefix(raw)) => (
            QueryOutcome::ParseFailed,
            Some(raw),
            Some("Unexpected response prefix".into()),
        ),
        Err(err) => (QueryOutcome::TransportError, None, Some(err.to_string())),
    };

    let now = chrono::Utc::now();
    Ok(ManualStageTestEntry {
        id: format!("{}-{}", wire_cmd, now.timestamp_millis()),
        stage,
        command_code: wire_cmd,
        command_name: cmd_name.to_string(),
        parameter_summary: param_summary,
        protocol_override_used,
        outcome,
        raw_response,
        error_detail,
        duration_ms,
        executed_at_utc: now.to_rfc3339(),
        observation: PhysicalObservation::NotRecorded,
        observation_note: None,
    })
}

struct BridgeDiagOwnedStageTransport<'a> {
    bridge: &'a mut BridgeTransport,
    diag_token: Option<&'a str>,
}

impl SerialTransport for BridgeDiagOwnedStageTransport<'_> {
    fn send_command(&mut self, cmd_str: &str) -> Result<String, ProtocolError> {
        self.bridge
            .send_command_diagnostics(cmd_str, self.diag_token)
    }

    fn port_name(&self) -> &str {
        self.bridge.port_name()
    }
}

/// Dispatches a manual Stage T2–T4 test command, reusing `MultiPortManager`'s
/// transport lock when already connected so active monitoring never contends.
pub fn run_manual_stage_test(
    req: &ManualStageTestRequest,
    manager: &MultiPortManager,
    fallback_gate: &CommandGate,
) -> Result<ManualStageTestEntry, String> {
    use crate::serial::bridge_adapter::{is_bridge_fw_compatible, MIN_DIAGNOSTICS_BRIDGE_FW};

    if manager.is_connected(&req.port_name) {
        // Clone CommandGate and release its mutex BEFORE acquiring the transport lock
        // to preserve the same gate-before-transport lock order used by send_command.
        let active_gate = manager
            .get_gate(&req.port_name)
            .map(|g_arc| g_arc.lock().unwrap().clone())
            .unwrap_or_else(|| fallback_gate.clone());

        if req.transport == CandidateTransport::Esp32Bridge {
            let tok = req
                .diag_token
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| {
                    "Bridge Diagnostics Mode is not active. Re-enter Diagnostics Mode before running manual commands on this bridge.".to_string()
                })?;
            let status = manager
                .with_bridge_transport(Some(&req.port_name), |b, _| b.ping())
                .map_err(|e| e.to_string())?;
            if !is_bridge_fw_compatible(&status.fw, MIN_DIAGNOSTICS_BRIDGE_FW) {
                return Err(format!(
                    "ESP32 Bridge firmware v{} does not support Diagnostics (requires v{} or newer).",
                    status.fw, MIN_DIAGNOSTICS_BRIDGE_FW
                ));
            }
            if !status.diagnostics_active {
                return Err(
                    "Bridge Diagnostics lease expired or exited. Re-enter Diagnostics Mode before running manual commands.".into(),
                );
            }
            if let Some(target_baud) = req.baud_rate {
                if status.ups_baud != target_baud {
                    manager
                        .with_bridge_transport(Some(&req.port_name), |b, _| {
                            b.set_ups_baud(target_baud, false, Some(tok))
                        })
                        .map_err(|e| e.to_string())?;
                }
            }
            return manager
                .with_bridge_transport(Some(&req.port_name), |bridge, _key| {
                    let mut wrapped = BridgeDiagOwnedStageTransport {
                        bridge,
                        diag_token: Some(tok),
                    };
                    execute_manual_stage_test_on_transport(&mut wrapped, req, &active_gate)
                        .map_err(ProtocolError::DeviceError)
                })
                .map_err(|e| e.to_string());
        }

        let (_, result) = manager
            .with_device_transport(&req.port_name, |transport, _info| {
                execute_manual_stage_test_on_transport(transport, req, &active_gate)
            })
            .map_err(|e| e.to_string())?;
        return result;
    }

    match req.transport {
        CandidateTransport::Esp32Bridge => {
            let tok = req
                .diag_token
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| {
                    "Bridge Diagnostics Mode is not active. Re-enter Diagnostics Mode before running manual commands on this bridge.".to_string()
                })?;
            let mut transport =
                BridgeTransport::open(&req.port_name, None).map_err(|e| e.to_string())?;
            let status = transport.ping().map_err(|e| e.to_string())?;
            if !is_bridge_fw_compatible(&status.fw, MIN_DIAGNOSTICS_BRIDGE_FW) {
                return Err(format!(
                    "ESP32 Bridge firmware v{} does not support Diagnostics (requires v{} or newer).",
                    status.fw, MIN_DIAGNOSTICS_BRIDGE_FW
                ));
            }
            if !status.diagnostics_active {
                return Err(
                    "Bridge Diagnostics lease expired or exited. Re-enter Diagnostics Mode before running manual commands.".into(),
                );
            }
            if let Some(target_baud) = req.baud_rate {
                if status.ups_baud != target_baud {
                    transport
                        .set_ups_baud(target_baud, false, Some(tok))
                        .map_err(|e| e.to_string())?;
                }
            }
            let mut wrapped = BridgeDiagOwnedStageTransport {
                bridge: &mut transport,
                diag_token: Some(tok),
            };
            execute_manual_stage_test_on_transport(&mut wrapped, req, fallback_gate)
        }
        CandidateTransport::UsbHid => {
            let mut transport = if let Some(path_str) = req.hid_path.as_deref() {
                let cpath = CString::new(path_str)
                    .map_err(|_| "Selected HID device path is invalid; re-scan and select the device again.".to_string())?;
                HidTransport::open_path(&cpath, &req.port_name).map_err(|e| {
                    format!(
                        "Selected HID device path is no longer available ({}). Re-scan and re-analyze before testing.",
                        e
                    )
                })?
            } else {
                HidTransport::open_by_port_name(&req.port_name).map_err(|e| e.to_string())?
            };
            execute_manual_stage_test_on_transport(&mut transport, req, fallback_gate)
        }
        CandidateTransport::Serial => {
            let baud = req.baud_rate.unwrap_or(2400);
            let mut transport =
                PhysicalSerialPort::open(&req.port_name, baud).map_err(|e| e.to_string())?;
            execute_manual_stage_test_on_transport(&mut transport, req, fallback_gate)
        }
    }
}
