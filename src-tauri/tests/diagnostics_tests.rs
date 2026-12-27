mod mock_serial;
use mock_serial::MockSerialPort;
use serialport::{SerialPortType, UsbPortInfo};
use std::sync::Arc;
use std::time::{Duration, Instant};
use upsed_lib::auth::os_auth::MockOsAuthenticator;
use upsed_lib::auth::{AuthManager, MemoryStore};
use upsed_lib::diagnostics::{
    analyze_transport, classify_hid_metadata, classify_serial_metadata, diff_inventory_snapshots,
    execute_manual_stage_test_on_transport, render_diagnostics_report, CandidateTransport,
    DeviceCandidate, IdentificationConfidence, ManualStageTestRequest, PhysicalObservation,
    QueryOutcome, RedactionOptions, T4_FRESH_AUTH_WINDOW,
};
use upsed_lib::gate::CommandGate;
use upsed_lib::protocol::{UnlockStage, VoltronicCommand};
use upsed_lib::serial::SerialTransport;

fn sample_hid_candidate() -> DeviceCandidate {
    classify_hid_metadata(
        "USB:0665:5161:1D9528FA",
        0x0665,
        0x5161,
        Some("Voltronic".into()),
        Some("USB UPS".into()),
        0x0084,
        0x0004,
        0,
        Some("\\\\?\\HID#VID_0665&PID_5161#7&1d9528fa&0&0000".into()),
        false,
        None,
    )
}

#[test]
fn diag_001_metadata_classification_distinguishes_ups_bridges_and_other() {
    // Known UPS HID usage page & VID -> Likely
    let hid_ups = sample_hid_candidate();
    assert_eq!(hid_ups.confidence, IdentificationConfidence::Likely);
    assert!(hid_ups.is_likely_ups);

    // Generic CH340 USB-serial adapter -> Ambiguous (metadata guess only)
    let ch340 = classify_serial_metadata(
        "COM7",
        &SerialPortType::UsbPort(UsbPortInfo {
            vid: 0x1a86,
            pid: 0x7523,
            serial_number: Some("ABC12345".into()),
            manufacturer: Some("wch.cn".into()),
            product: Some("USB-SERIAL CH340".into()),
        }),
        None,
    );
    assert_eq!(ch340.confidence, IdentificationConfidence::Ambiguous);
    assert!(ch340.is_likely_ups);
    assert!(ch340.has_usb_serial);

    // Bluetooth serial port -> Unidentified (Other Devices)
    let bt = classify_serial_metadata("COM9", &SerialPortType::BluetoothPort, None);
    assert_eq!(bt.confidence, IdentificationConfidence::Unidentified);
    assert!(!bt.is_likely_ups);

    // Generic HID keyboard -> Unidentified
    let kbd = classify_hid_metadata(
        "USB:046D:C52B:KBD1",
        0x046d,
        0xc52b,
        Some("Logitech".into()),
        Some("USB Receiver".into()),
        0x0001,
        0x0006,
        0,
        None,
        false,
        None,
    );
    assert_eq!(kbd.confidence, IdentificationConfidence::Unidentified);
    assert!(!kbd.is_likely_ups);
}

#[test]
fn diag_002_inventory_snapshot_diff_detects_added_and_removed() {
    let a = sample_hid_candidate();
    let b = classify_serial_metadata("COM5", &SerialPortType::PciPort, None);
    let c = classify_serial_metadata("COM8", &SerialPortType::Unknown, None);

    let diff = diff_inventory_snapshots(&[a.clone(), b.clone()], &[a, c.clone()]);
    assert_eq!(diff.added, vec![c.candidate_id]);
    assert_eq!(diff.removed, vec![b.candidate_id]);
}

#[test]
fn diag_003_analyzer_confirmed_p01_runs_only_t1_and_extracts_readback() {
    let mut mock = MockSerialPort::with_axpert_golden_responses("USB:0665:5161:1D9528FA")
        .with_response("QPI", "(PI01");
    let cand = sample_hid_candidate();

    let analysis = analyze_transport(&mut mock, &cand, Vec::new(), None);
    assert_eq!(analysis.identification_status, IdentificationConfidence::Confirmed);
    assert_eq!(analysis.confirmed_protocol_id.as_deref(), Some("01"));
    assert_eq!(analysis.model_name.as_deref(), Some("WPHVT1K0"));
    assert_eq!(analysis.readback_values.bypass_high_v, Some(264));
    assert_eq!(analysis.readback_values.bypass_low_v, Some(180));
    assert_eq!(analysis.readback_values.eco_high_v, Some(242));
    assert_eq!(analysis.readback_values.eco_low_v, Some(218));
    assert_eq!(analysis.readback_values.alarm_enabled, Some(false));
    assert!(analysis.serial_number_detected);

    // Every single transmitted wire string must strictly be Stage T1 Read-Only.
    const ALLOWED_T1: &[&str] = &[
        "QPI", "Q1", "QS", "QPIGS", "QPIWS", "QPIRI", "QMOD", "QFLAG", "QID", "QVFW", "QBV", "I",
        "F", "QGS", "QWS", "QRI", "QMD", "QFS", "QHE", "QBYV", "QBYF", "QBTAH", "QSK1", "QSK2",
    ];
    for sent in mock.sent_commands() {
        assert!(
            ALLOWED_T1.contains(&sent.as_str()),
            "Analyzer dispatched non-T1 command: {}",
            sent
        );
    }
}

#[test]
fn diag_004_analyzer_legacy_megatec_p00_fallback_and_i_f_parsing() {
    let mut mock = MockSerialPort::new("COM3")
        .with_response("QPI", "(NAK")
        .with_response("Q1", "(231.4 231.5 229.7 021 50.0 2.26 29.3 00000001")
        .with_response("I", "#MUSTEK         POWER1000 VER1.0    ")
        .with_response("F", "#230.0 004 24.00 50.0");
    let cand = classify_serial_metadata("COM3", &SerialPortType::Unknown, None);

    let analysis = analyze_transport(&mut mock, &cand, vec![2400], Some(2400));
    assert_eq!(analysis.identification_status, IdentificationConfidence::Confirmed);
    assert_eq!(analysis.confirmed_protocol_id.as_deref(), Some("00"));
    assert_eq!(analysis.manufacturer_reported.as_deref(), Some("MUSTEK"));
    assert_eq!(analysis.model_name.as_deref(), Some("POWER1000"));
    assert_eq!(analysis.firmware_version.as_deref(), Some("VER1.0"));
}

#[test]
fn diag_005_analyzer_ambiguous_and_unidentified_outcomes() {
    let cand = classify_serial_metadata("COM4", &SerialPortType::Unknown, None);

    let mut nak_only = MockSerialPort::new("COM4").with_response("QPI", "(NAK");
    let amb = analyze_transport(&mut nak_only, &cand, vec![2400], Some(2400));
    assert_eq!(amb.identification_status, IdentificationConfidence::Ambiguous);
    assert!(amb.confirmed_protocol_id.is_none());

    let mut silent = MockSerialPort::new("COM4").inject_timeout();
    let unid = analyze_transport(&mut silent, &cand, vec![2400, 9600], None);
    assert_eq!(unid.identification_status, IdentificationConfidence::Unidentified);
    assert_eq!(unid.baud_rates_tried, vec![2400, 9600]);
}

#[test]
fn diag_006_manual_stage_tester_enforces_eligibility_gate_t4_fresh_auth_and_protocol() {
    let mut mock = MockSerialPort::with_axpert_golden_responses("COM3")
        .with_response("BZOFF", "(NAK");
    let unauth_gate = CommandGate::new();

    // 1. Reject unidentified devices even when authenticated.
    let auth = Arc::new(AuthManager::new_with_os_auth(
        Box::new(MemoryStore::new()),
        Box::new(MockOsAuthenticator::available()),
    ));
    let auth_gate = CommandGate::with_auth(Arc::clone(&auth));
    auth.verify_os("test").unwrap();

    let base_req = ManualStageTestRequest {
        candidate_id: "serial:COM3".into(),
        port_name: "COM3".into(),
        transport: CandidateTransport::Serial,
        hid_path: None,
        identification_status: IdentificationConfidence::Unidentified,
        detected_protocol_id: Some("01".into()),
        baud_rate: Some(2400),
        command: VoltronicCommand::TenSecondTest,
        allow_outside_protocol_family: false,
        t4_confirmed: false,
        diag_token: None,
    };
    assert!(execute_manual_stage_test_on_transport(&mut mock, &base_req, &auth_gate).is_err());

    // 2. Reject unauthenticated T2 command.
    let mut confirmed_req = base_req.clone();
    confirmed_req.identification_status = IdentificationConfidence::Confirmed;
    assert!(execute_manual_stage_test_on_transport(&mut mock, &confirmed_req, &unauth_gate).is_err());

    // 3. BuzzerToggle falls back to legacy 'Q' when BZOFF returns NAK.
    let mut bz_req = confirmed_req.clone();
    bz_req.command = VoltronicCommand::BuzzerToggle;
    let bz_res = execute_manual_stage_test_on_transport(&mut mock, &bz_req, &auth_gate).unwrap();
    assert_eq!(bz_res.command_code, "Q");
    assert_eq!(bz_res.outcome, QueryOutcome::Supported);

    // 4. Protocol-family enforcement vs override (range check MUST still apply!).
    let mut p_req = confirmed_req.clone();
    p_req.detected_protocol_id = Some("17".into());
    p_req.command = VoltronicCommand::SetBypassHighVoltage(260);
    assert!(execute_manual_stage_test_on_transport(&mut mock, &p_req, &auth_gate).is_err());

    p_req.allow_outside_protocol_family = true;
    let p_ok = execute_manual_stage_test_on_transport(&mut mock, &p_req, &auth_gate).unwrap();
    assert!(p_ok.protocol_override_used);

    p_req.command = VoltronicCommand::SetBypassHighVoltage(999);
    assert!(execute_manual_stage_test_on_transport(&mut mock, &p_req, &auth_gate).is_err());

    // 5. Stage T4 requires t4_confirmed AND fresh auth <= 60s.
    let mut t4_req = confirmed_req.clone();
    t4_req.command = VoltronicCommand::CancelShutdown;
    assert!(execute_manual_stage_test_on_transport(&mut mock, &t4_req, &auth_gate).is_err());

    t4_req.t4_confirmed = true;
    auth.set_last_verified_for_test(Instant::now() - T4_FRESH_AUTH_WINDOW - Duration::from_secs(5));
    assert!(execute_manual_stage_test_on_transport(&mut mock, &t4_req, &auth_gate).is_err());

    auth.verify_os("fresh T4").unwrap();
    let t4_ok = execute_manual_stage_test_on_transport(&mut mock, &t4_req, &auth_gate).unwrap();
    assert_eq!(t4_ok.stage, UnlockStage::T4PowerControl);
    assert_eq!(t4_ok.outcome, QueryOutcome::Supported);

    // Sanity check mock received expected commands without panicking.
    let _ = mock.send_command("CS");
}

#[test]
fn diag_007_report_redacts_serial_paths_and_telemetry_by_default() {
    let mut mock = MockSerialPort::with_axpert_golden_responses("USB:0665:5161:1D9528FA")
        .with_response("QPI", "(PI01")
        .with_response("QID", "(SECRET99887766");
    let cand = sample_hid_candidate();
    let analysis = analyze_transport(&mut mock, &cand, Vec::new(), None);

    let manual = vec![upsed_lib::diagnostics::ManualStageTestEntry {
        id: "t2-1".into(),
        stage: UnlockStage::T2NonDestructive,
        command_code: "T".into(),
        command_name: "10-Second Battery Test".into(),
        parameter_summary: "10s".into(),
        protocol_override_used: false,
        outcome: QueryOutcome::Supported,
        raw_response: Some("(OK".into()),
        error_detail: None,
        duration_ms: 42,
        executed_at_utc: "2026-12-25T16:00:00Z".into(),
        observation: PhysicalObservation::Expected,
        observation_note: Some("Relay clicked on unit SECRET99887766 at 192.168.1.50".into()),
    }];

    let default_opts = RedactionOptions::default();
    let report = render_diagnostics_report(&analysis, &manual, &default_opts);
    assert!(!report.markdown.contains("SECRET99887766"));
    assert!(!report.markdown.contains("USB:0665:5161:1D9528FA"));
    assert!(!report.markdown.contains("192.168.1.50"));
    assert!(!report.markdown.contains("238.0"));
    assert!(report.markdown.contains("Relay clicked on unit [REDACTED-SERIAL] at [REDACTED-IP]"));
    assert!(report.markdown.contains("Manual Stage T2–T4 Verification Results"));
    assert!(report.json.contains("\"schema\": \"upsed-diagnostics/v1\""));

    // Opting in reveals serial number and port path; opting out omits manual tests.
    let custom = RedactionOptions {
        include_serial_number: true,
        include_local_port_path: true,
        include_manual_stage_tests: false,
        ..Default::default()
    };
    let revealed = render_diagnostics_report(&analysis, &manual, &custom);
    assert!(revealed.markdown.contains("SECRET99887766"));
    assert!(revealed.markdown.contains("USB:0665:5161:1D9528FA"));
    assert!(!revealed.markdown.contains("### Manual Stage T2–T4 Verification Results"));
    assert!(revealed.markdown.contains("- **Redacted:**"));
}

#[test]
fn diag_008_malformed_q1_after_qpi_nak_stays_ambiguous() {
    let mut mock = MockSerialPort::new("COM4")
        .with_response("QPI", "(NAK")
        .with_response("Q1", "(HELLO");
    let cand = classify_serial_metadata("COM4", &SerialPortType::Unknown, None);

    let analysis = analyze_transport(&mut mock, &cand, vec![2400], Some(2400));
    assert_eq!(analysis.identification_status, IdentificationConfidence::Ambiguous);
    assert!(analysis.confirmed_protocol_id.is_none());
}

#[test]
fn diag_009_serialless_hid_paths_have_distinct_candidate_ids() {
    let a = classify_hid_metadata(
        "USB:0665:5161",
        0x0665,
        0x5161,
        Some("Voltronic".into()),
        Some("USB UPS".into()),
        0x0084,
        0x0004,
        0,
        Some("\\\\?\\HID#VID_0665&PID_5161#port_a".into()),
        false,
        None,
    );
    let b = classify_hid_metadata(
        "USB:0665:5161",
        0x0665,
        0x5161,
        Some("Voltronic".into()),
        Some("USB UPS".into()),
        0x0084,
        0x0004,
        0,
        Some("\\\\?\\HID#VID_0665&PID_5161#port_b".into()),
        false,
        None,
    );
    assert_ne!(a.candidate_id, b.candidate_id);
}

#[test]
fn diag_010_hardware_signature_includes_battery_v_from_ratings() {
    // Megatec F response populates battery_v
    let mut megatec = MockSerialPort::new("COM3")
        .with_response("QPI", "(NAK")
        .with_response("Q1", "(231.4 231.5 229.7 021 50.0 2.26 29.3 00000001")
        .with_response("I", "#MUSTEK         POWER1000 VER1.0    ")
        .with_response("F", "#230.0 004 24.00 50.0");
    let serial_cand = classify_serial_metadata("COM3", &SerialPortType::Unknown, None);
    let megatec_analysis = analyze_transport(&mut megatec, &serial_cand, vec![2400], Some(2400));
    assert_eq!(
        megatec_analysis.hardware_signature.as_deref(),
        Some("P00:24V")
    );

    // P01 QPIRI/QPIGS populates battery_v in hardware signature
    let mut p01 = MockSerialPort::with_axpert_golden_responses("USB:0665:5161:1D9528FA")
        .with_response("QPI", "(PI01");
    let hid_cand = sample_hid_candidate();
    let p01_analysis = analyze_transport(&mut p01, &hid_cand, Vec::new(), None);
    let sig = p01_analysis.hardware_signature.unwrap_or_default();
    assert!(
        sig.contains("P01:") && sig.contains('V') && !sig.contains(":?V:"),
        "Expected populated battery voltage in hardware signature, got: {}",
        sig
    );
}

#[test]
fn diag_011_redaction_preserves_ip_punctuation_scrubs_title_firmware_and_parse_errors() {
    let mut mock = MockSerialPort::new("COM3")
        .with_response("QPI", "(NAK")
        .with_response("Q1", "(231.4 231.5 229.7 021 50.0 2.26 29.3 00000001")
        .with_response("I", "#MUSTEK         POWER1000 FW99.1    ")
        .with_response("F", "#230.0 004 24.00 50.0");
    let cand = classify_serial_metadata("COM3", &SerialPortType::Unknown, None);
    let mut analysis = analyze_transport(&mut mock, &cand, vec![2400], Some(2400));
    analysis.raw_serial_number = Some("SNSECRET77".into());
    analysis.queries.push(upsed_lib::diagnostics::DiagnosticQueryResult {
        command_code: "QGS".into(),
        command_name: "General Status".into(),
        phase: upsed_lib::diagnostics::QueryPhase::StatusAndCapabilities,
        outcome: QueryOutcome::ParseFailed,
        parsed_summary: None,
        raw_response: Some("(230.1 50.0 230.0".into()),
        contains_sensitive_data: true,
        error_detail: Some("Bad float in '(230.1 50.0 230.0'".into()),
        duration_ms: 10,
    });
    analysis.queries.push(upsed_lib::diagnostics::DiagnosticQueryResult {
        command_code: "QVFW".into(),
        command_name: "Firmware Version".into(),
        phase: upsed_lib::diagnostics::QueryPhase::CoreIdentity,
        outcome: QueryOutcome::Supported,
        parsed_summary: Some("Firmware FW99.1".into()),
        raw_response: Some("(VERFW:FW99.1".into()),
        contains_sensitive_data: false,
        error_detail: None,
        duration_ms: 10,
    });

    let opts = RedactionOptions {
        include_firmware: false,
        include_live_telemetry_values: false,
        include_serial_number: false,
        user_ups_brand_model: Some("MyUPS SNSECRET77 at 192.168.1.50.".into()),
        user_notes: Some("Reached via 192.168.1.50.".into()),
        ..Default::default()
    };

    let report = render_diagnostics_report(&analysis, &[], &opts);
    // #8 trailing punctuation preserved around redacted IP
    assert!(report.markdown.contains("[REDACTED-IP]."));
    assert!(!report.markdown.contains("192.168.1.50"));
    // #9 title scrubbed
    assert!(!report.title.contains("SNSECRET77"));
    assert!(!report.title.contains("192.168.1.50"));
    assert!(report.title.contains("[REDACTED-SERIAL]"));
    assert!(report.title.contains("[REDACTED-IP]."));
    // #10 firmware redacted across QVFW summary and Megatec I
    assert!(!report.markdown.contains("FW99.1"));
    assert!(!report.json.contains("FW99.1"));
    // #23 QGS parse error masked when live telemetry values are excluded
    assert!(!report.markdown.contains("230.1 50.0 230.0"));
    assert!(report
        .markdown
        .contains("Parse failed (raw telemetry values redacted)"));
}

#[test]
fn diag_012_espressif_303a_classified_as_likely_bridge() {
    let esp = classify_serial_metadata(
        "/dev/ttyACM0",
        &SerialPortType::UsbPort(UsbPortInfo {
            vid: 0x303A,
            pid: 0x1001,
            serial_number: None,
            manufacturer: Some("Espressif".into()),
            product: Some("USB JTAG/serial debug unit".into()),
        }),
        None,
    );
    assert_eq!(esp.confidence, IdentificationConfidence::Likely);
    assert!(esp.is_likely_ups);
    assert!(esp
        .match_reasons
        .iter()
        .any(|r| r.contains("0x303A") && r.contains("UPSED Bridge")));
}

#[test]
fn diag_013_manager_diagnostics_pause_and_expiry() {
    let manager = upsed_lib::multi_port::MultiPortManager::new();
    let port = "BRIDGE:WS:upsed-bridge.local:81";
    assert!(!manager.is_diagnostics_paused(port));

    manager.set_diagnostics_paused(port, Some(Instant::now() + Duration::from_secs(30)));
    assert!(manager.is_diagnostics_paused(port));

    // Past deadline auto-clears.
    manager.set_diagnostics_paused(port, Some(Instant::now() - Duration::from_secs(1)));
    assert!(!manager.is_diagnostics_paused(port));

    manager.set_diagnostics_paused(port, Some(Instant::now() + Duration::from_secs(30)));
    manager.set_diagnostics_paused(port, None);
    assert!(!manager.is_diagnostics_paused(port));
}

#[test]
fn diag_014_bridge_context_report_scrubs_mac_ssid_ip_and_gates_logs() {
    let mut mock = MockSerialPort::with_axpert_golden_responses("BRIDGE:WS:192.168.1.50:81")
        .with_response("QPI", "(PI01");
    let cand = DeviceCandidate {
        candidate_id: "bridge:BRIDGE:WS:192.168.1.50:81".into(),
        transport: CandidateTransport::Esp32Bridge,
        port_name: "BRIDGE:WS:192.168.1.50:81".into(),
        display_label: "ESP32 UPSED Bridge (Wi-Fi WebSocket Bridge)".into(),
        vid: None,
        pid: None,
        manufacturer: Some("UPSED".into()),
        product: Some("Wi-Fi WebSocket Bridge".into()),
        hid_usage_page: None,
        hid_usage: None,
        hid_interface: None,
        hid_path: None,
        serial_port_kind: None,
        confidence: IdentificationConfidence::Confirmed,
        is_likely_ups: true,
        match_reasons: vec!["Verified UPSED Bridge v1.9.0".into()],
        is_actively_connected: false,
        confirmed_protocol_id: Some("01".into()),
        has_usb_serial: false,
        bridge_fw: Some("1.9.0".into()),
        bridge_mac: Some("AA:BB:CC:DD:EE:FF".into()),
    };

    let mut analysis = analyze_transport(&mut mock, &cand, vec![9600], Some(9600));
    analysis.bridge_context = Some(upsed_lib::diagnostics::BridgeDiagnosticContext {
        firmware_version: "1.9.0".into(),
        active_transport: "websocket".into(),
        ups_baud: 9600,
        saved_ups_baud: 2400,
        mode: "diagnostics".into(),
        psram_active: true,
        cache_hits: 10,
        cache_misses: 2,
        raw_mac: Some("AA:BB:CC:DD:EE:FF".into()),
        raw_ssid: Some("MyHomeWiFi_24G".into()),
        raw_ip: Some("192.168.1.50".into()),
        recent_ups_logs: vec![
            "[INFO] [ESP32-FW] [DIAG] Entered Diagnostics Mode on AA:BB:CC:DD:EE:FF (MyHomeWiFi_24G / 192.168.1.50)".into(),
        ],
    });

    // Default: bridge metadata included, MAC/SSID/IP scrubbed, logs excluded.
    let default_report = render_diagnostics_report(&analysis, &[], &RedactionOptions::default());
    assert!(default_report.markdown.contains("### ESP32 Bridge Context"));
    assert!(default_report.markdown.contains("`v1.9.0`"));
    assert!(default_report.markdown.contains("`9600`"));
    assert!(!default_report.markdown.contains("AA:BB:CC:DD:EE:FF"));
    assert!(!default_report.markdown.contains("MyHomeWiFi_24G"));
    assert!(!default_report.markdown.contains("192.168.1.50"));
    assert!(!default_report.markdown.contains("### Recent Bridge UART Logs"));

    // Opt-in bridge logs (with local path/IP still redacted): logs included and scrubbed.
    let logs_opts = RedactionOptions {
        include_bridge_logs: true,
        include_local_port_path: false,
        ..Default::default()
    };
    let logs_report = render_diagnostics_report(&analysis, &[], &logs_opts);
    assert!(logs_report.markdown.contains("### Recent Bridge UART Logs"));
    assert!(logs_report.markdown.contains("[REDACTED-MAC]"));
    assert!(logs_report.markdown.contains("[REDACTED-SSID]"));
    assert!(logs_report.markdown.contains("[REDACTED-IP]"));
    assert!(!logs_report.markdown.contains("AA:BB:CC:DD:EE:FF"));
    assert!(!logs_report.markdown.contains("MyHomeWiFi_24G"));
}

#[test]
fn diag_015_probe_bridge_target_utf8_and_macos_serial_routing() {
    use upsed_lib::diagnostics::inventory::is_serial_port_path;

    // Multi-byte UTF-8 hostname must not panic and is not a serial path.
    assert!(!is_serial_port_path("abé.local"));
    assert!(!is_serial_port_path("upsed-bridge.local"));
    assert!(!is_serial_port_path("192.168.1.50"));

    // Standard Windows & macOS/Linux serial paths must be recognized.
    assert!(is_serial_port_path("COM7"));
    assert!(is_serial_port_path("com12"));
    assert!(is_serial_port_path("/dev/ttyACM0"));
    assert!(is_serial_port_path("/dev/cu.usbmodem1101"));
    assert!(is_serial_port_path(
        "BRIDGE:/dev/cu.usbmodem1101"
            .strip_prefix("BRIDGE:")
            .unwrap()
    ));
}

#[test]
fn diag_016_transfer_diagnostics_pause_preserves_deadline() {
    use std::time::{Duration, Instant};
    use upsed_lib::multi_port::MultiPortManager;

    let manager = MultiPortManager::new();
    let ws_port = "BRIDGE:WS:192.168.1.50:81";
    let usb_port = "BRIDGE:COM7";
    let deadline = Instant::now() + Duration::from_secs(60);

    manager.set_diagnostics_paused(ws_port, Some(deadline));
    assert!(manager.is_diagnostics_paused(ws_port));
    assert!(!manager.is_diagnostics_paused(usb_port));

    manager.transfer_diagnostics_pause(ws_port, usb_port);
    assert!(!manager.is_diagnostics_paused(ws_port));
    assert!(manager.is_diagnostics_paused(usb_port));
}

#[test]
fn diag_017_bridge_logs_mask_numeric_telemetry_when_excluded() {
    let mut mock = MockSerialPort::with_axpert_golden_responses("BRIDGE:WS:192.168.1.50:81")
        .with_response("QPI", "(PI01");
    let cand = DeviceCandidate {
        candidate_id: "bridge:BRIDGE:WS:192.168.1.50:81".into(),
        transport: CandidateTransport::Esp32Bridge,
        port_name: "BRIDGE:WS:192.168.1.50:81".into(),
        display_label: "ESP32 UPSED Bridge".into(),
        vid: None,
        pid: None,
        manufacturer: Some("UPSED".into()),
        product: Some("Wi-Fi WebSocket Bridge".into()),
        hid_usage_page: None,
        hid_usage: None,
        hid_interface: None,
        hid_path: None,
        serial_port_kind: None,
        confidence: IdentificationConfidence::Confirmed,
        is_likely_ups: true,
        match_reasons: vec!["Verified bridge".into()],
        is_actively_connected: false,
        confirmed_protocol_id: None,
        has_usb_serial: false,
        bridge_fw: Some("1.9.0".into()),
        bridge_mac: Some("AA:BB:CC:DD:EE:FF".into()),
    };

    let mut analysis = analyze_transport(&mut mock, &cand, vec![9600], Some(9600));
    analysis.bridge_context = Some(upsed_lib::diagnostics::BridgeDiagnosticContext {
        firmware_version: "1.9.0".into(),
        active_transport: "websocket".into(),
        ups_baud: 9600,
        saved_ups_baud: 2400,
        mode: "diagnostics".into(),
        psram_active: true,
        cache_hits: 0,
        cache_misses: 1,
        raw_mac: Some("AA:BB:CC:DD:EE:FF".into()),
        raw_ssid: None,
        raw_ip: None,
        recent_ups_logs: vec![
            "[WARN] [ESP32-FW] [UPS] Malformed Q1 reply: (NAK 238.0 50.0 13.6".into(),
        ],
    });

    // Bridge logs enabled, live telemetry excluded -> numeric tokens masked, Q1 preserved.
    let masked_opts = RedactionOptions {
        include_bridge_logs: true,
        include_live_telemetry_values: false,
        ..Default::default()
    };
    let masked_report = render_diagnostics_report(&analysis, &[], &masked_opts);
    let masked_logs_section = masked_report
        .markdown
        .split("### Recent Bridge UART Logs")
        .nth(1)
        .expect("Recent Bridge UART Logs section missing")
        .split("### ")
        .next()
        .unwrap();
    assert!(masked_logs_section.contains("Q1"));
    assert!(masked_logs_section.contains("<num>"));
    assert!(!masked_logs_section.contains("238.0"));
    assert!(!masked_logs_section.contains("50.0"));
    assert!(!masked_logs_section.contains("13.6"));

    // Both enabled -> raw numeric values retained.
    let full_opts = RedactionOptions {
        include_bridge_logs: true,
        include_live_telemetry_values: true,
        ..Default::default()
    };
    let full_report = render_diagnostics_report(&analysis, &[], &full_opts);
    let full_logs_section = full_report
        .markdown
        .split("### Recent Bridge UART Logs")
        .nth(1)
        .expect("Recent Bridge UART Logs section missing")
        .split("### ")
        .next()
        .unwrap();
    assert!(full_logs_section.contains("238.0"));
    assert!(full_logs_section.contains("50.0"));
    assert!(full_logs_section.contains("13.6"));
}
