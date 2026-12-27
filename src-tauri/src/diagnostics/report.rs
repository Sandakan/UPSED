use crate::diagnostics::redaction::{
    escape_md_cell, sanitize_raw_cell, scrub_sensitive, transport_descriptor,
};
use crate::diagnostics::types::{
    DiagnosticAnalysis, ManualStageTestEntry, PhysicalObservation, QueryOutcome, RedactionOptions,
    RenderedDiagnosticsReport,
};
use serde_json::{json, Value};

fn outcome_label(outcome: QueryOutcome) -> &'static str {
    match outcome {
        QueryOutcome::Supported => "Supported",
        QueryOutcome::UnsupportedNak => "NAK (Unsupported)",
        QueryOutcome::Timeout => "Timeout",
        QueryOutcome::ParseFailed => "Unrecognized / Parse Failed",
        QueryOutcome::TransportError => "Transport Error",
        QueryOutcome::SkippedByProtocol => "Skipped (Protocol)",
    }
}

fn observation_label(obs: PhysicalObservation) -> &'static str {
    match obs {
        PhysicalObservation::NotRecorded => "Not recorded",
        PhysicalObservation::Expected => "Expected effect",
        PhysicalObservation::NoEffect => "No effect",
        PhysicalObservation::Unexpected => "Unexpected",
    }
}

/// Renders both a GitHub-ready Markdown report and a structured JSON payload
/// according to the user's explicit `RedactionOptions`.
pub fn render_diagnostics_report(
    analysis: &DiagnosticAnalysis,
    manual_tests: &[ManualStageTestEntry],
    options: &RedactionOptions,
) -> RenderedDiagnosticsReport {
    let mut included_sections = vec![
        "Identification Summary".to_string(),
        "App & OS Version".to_string(),
        "Stage T1 Query Matrix".to_string(),
    ];
    let mut redacted_fields = Vec::new();

    let include_manual = options.include_manual_stage_tests && !manual_tests.is_empty();
    let mut track = |enabled: bool, label: &str| {
        if enabled {
            included_sections.push(label.into());
        } else {
            redacted_fields.push(label.into());
        }
    };

    track(options.include_firmware, "Firmware Version");
    track(options.include_usb_strings, "USB Manufacturer / Product Strings");
    track(options.include_serial_number, "Hardware Serial Number (QID)");
    if !manual_tests.is_empty() {
        track(include_manual, "Manual Stage T2–T4 Verification Results");
    }

    if options.include_local_port_path {
        included_sections.push("Local Port / Device Path".into());
    } else {
        redacted_fields.push("Local Port / Device Path & IP Addresses".into());
    }
    if options.include_live_telemetry_values {
        included_sections.push("Live Telemetry Values".into());
    } else if options.include_telemetry_structure {
        included_sections.push("Telemetry Structure Shape (numeric values masked)".into());
        redacted_fields.push("Live Telemetry Numeric Values".into());
    } else {
        redacted_fields.push("Live Telemetry Payloads".into());
    }

    let raw_label = options
        .user_ups_brand_model
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .or_else(|| analysis.model_name.clone())
        .unwrap_or_else(|| "Unidentified UPS".into());
    let label = scrub_sensitive(&raw_label, analysis, options);

    let title = format!(
        "[Diagnostics] {} ({:?}{})",
        label,
        analysis.identification_status,
        analysis
            .confirmed_protocol_id
            .as_deref()
            .map(|p| format!(", P{}", p))
            .unwrap_or_default()
    );

    let transport_str = transport_descriptor(analysis, options.include_local_port_path);
    let model_display = analysis
        .model_name
        .as_deref()
        .map(|s| scrub_sensitive(s, analysis, options))
        .unwrap_or_else(|| "Not reported".into());
    let mfr_display = analysis
        .manufacturer_reported
        .as_deref()
        .map(|s| scrub_sensitive(s, analysis, options))
        .unwrap_or_else(|| "Not reported".into());
    let fw_display = if options.include_firmware {
        analysis
            .firmware_version
            .as_deref()
            .map(|s| scrub_sensitive(s, analysis, options))
            .unwrap_or_else(|| "Not reported".into())
    } else {
        "[REDACTED]".into()
    };
    let usb_mfr = if options.include_usb_strings {
        analysis
            .candidate
            .manufacturer
            .as_deref()
            .map(|s| scrub_sensitive(s, analysis, options))
            .unwrap_or_else(|| "Not reported".into())
    } else {
        "[REDACTED]".into()
    };
    let usb_prod = if options.include_usb_strings {
        analysis
            .candidate
            .product
            .as_deref()
            .map(|s| scrub_sensitive(s, analysis, options))
            .unwrap_or_else(|| "Not reported".into())
    } else {
        "[REDACTED]".into()
    };
    let sig_display = analysis
        .hardware_signature
        .as_deref()
        .map(|s| scrub_sensitive(s, analysis, options))
        .unwrap_or_else(|| "Unavailable".into());

    let mut md = format!(
        "## {title}\n\n### Identification Summary\n\n| Field | Value |\n| --- | --- |\n\
| Identification Status | `{:?}` |\n\
| Assessment | {} |\n\
| Protocol ID | {} |\n\
| Model (reported) | {} |\n\
| Manufacturer (reported) | {} |\n\
| Firmware Version | {} |\n\
| Transport | {} |\n\
| USB Metadata | Mfr: {} / Product: {} |\n",
        analysis.identification_status,
        escape_md_cell(&scrub_sensitive(&analysis.status_explanation, analysis, options)),
        analysis
            .confirmed_protocol_id
            .as_deref()
            .map(|p| format!("`P{}`", p))
            .unwrap_or_else(|| "Unconfirmed".into()),
        escape_md_cell(&model_display),
        escape_md_cell(&mfr_display),
        escape_md_cell(&fw_display),
        escape_md_cell(&transport_str),
        escape_md_cell(&usb_mfr),
        escape_md_cell(&usb_prod),
    );
    if !analysis.baud_rates_tried.is_empty() {
        md.push_str(&format!(
            "| Serial Baud Rates | Tried: {:?} / Used: {} |\n",
            analysis.baud_rates_tried,
            analysis.baud_rate_used.map(|b| b.to_string()).unwrap_or_else(|| "None".into())
        ));
    }
    let serial_display = match (analysis.serial_number_detected, options.include_serial_number) {
        (true, true) => analysis.raw_serial_number.as_deref().unwrap_or("Present"),
        (true, false) => "Detected (`[REDACTED]`)",
        (false, _) => "Not reported",
    };
    md.push_str(&format!(
        "| Hardware Signature | {} |\n| Serial Number (QID) | {} |\n| UPSED Version | `v{}` |\n| Operating System | `{} ({})` |\n| Generated (UTC) | `{}` |\n\n",
        escape_md_cell(&sig_display),
        serial_display,
        analysis.app_version,
        analysis.os_name,
        analysis.os_arch,
        analysis.generated_at_utc,
    ));

    if let Some(brand) = options.user_ups_brand_model.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        md.push_str(&format!("**User-Reported Brand / Model:** {}\n\n", scrub_sensitive(brand, analysis, options)));
    }
    if let Some(notes) = options.user_notes.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        md.push_str(&format!("**User Notes:**\n{}\n\n", scrub_sensitive(notes, analysis, options)));
    }

    md.push_str("### Stage T1 Read-Only Query Results\n\n");
    md.push_str("| Command | Phase | Outcome | Parsed Summary | Sanitized Response / Shape |\n| --- | --- | --- | --- | --- |\n");
    let mut json_queries: Vec<Value> = Vec::with_capacity(analysis.queries.len());
    for q in &analysis.queries {
        let sanitized = sanitize_raw_cell(
            q.raw_response.as_deref(),
            &q.command_code,
            q.contains_sensitive_data,
            analysis,
            options,
        );
        let summary = if q.command_code == "QVFW" && !options.include_firmware {
            "[REDACTED]".into()
        } else if let Some(s) = q.parsed_summary.as_deref() {
            scrub_sensitive(s, analysis, options)
        } else if q.error_detail.is_some()
            && q.contains_sensitive_data
            && !options.include_live_telemetry_values
            && q.outcome == QueryOutcome::ParseFailed
        {
            "Parse failed (raw telemetry values redacted)".into()
        } else {
            q.error_detail
                .as_deref()
                .map(|s| scrub_sensitive(s, analysis, options))
                .unwrap_or_else(|| "—".into())
        };
        md.push_str(&format!(
            "| `{}` ({}) | `{:?}` | {} | {} | `{}` |\n",
            q.command_code,
            escape_md_cell(&q.command_name),
            q.phase,
            outcome_label(q.outcome),
            escape_md_cell(&summary),
            escape_md_cell(&sanitized)
        ));
        json_queries.push(json!({
            "command_code": q.command_code,
            "command_name": q.command_name,
            "phase": q.phase,
            "outcome": q.outcome,
            "parsed_summary": summary,
            "sanitized_response": sanitized,
            "duration_ms": q.duration_ms,
        }));
    }
    md.push('\n');

    let mut json_manual: Vec<Value> = Vec::new();
    if include_manual {
        md.push_str("### Manual Stage T2–T4 Verification Results\n\n");
        md.push_str("| Stage | Command | Parameters | Protocol Override | Outcome | Physical Observation | Notes |\n| --- | --- | --- | --- | --- | --- | --- |\n");
        for m in manual_tests {
            let note_str = m
                .observation_note
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|s| scrub_sensitive(s, analysis, options))
                .unwrap_or_else(|| "—".into());
            md.push_str(&format!(
                "| `{:?}` | `{}` ({}) | {} | {} | {} | {} | {} |\n",
                m.stage,
                m.command_code,
                escape_md_cell(&m.command_name),
                escape_md_cell(&m.parameter_summary),
                if m.protocol_override_used { "Yes" } else { "No" },
                outcome_label(m.outcome),
                observation_label(m.observation),
                escape_md_cell(&note_str),
            ));
            json_manual.push(json!({
                "stage": m.stage,
                "command_code": m.command_code,
                "command_name": m.command_name,
                "parameter_summary": m.parameter_summary,
                "protocol_override_used": m.protocol_override_used,
                "outcome": m.outcome,
                "observation": m.observation,
                "observation_note": note_str,
                "duration_ms": m.duration_ms,
            }));
        }
        md.push('\n');
    }

    let mut json_bridge_ctx = Value::Null;
    if let Some(bc) = analysis.bridge_context.as_ref() {
        included_sections.push("ESP32 Bridge Metadata".into());
        let mac_display = if options.include_local_port_path {
            bc.raw_mac.as_deref().unwrap_or("Not reported")
        } else {
            "[REDACTED]"
        };
        let ssid_display = if options.include_local_port_path {
            bc.raw_ssid.as_deref().unwrap_or("Not reported")
        } else {
            "[REDACTED]"
        };
        let ip_display = if options.include_local_port_path {
            bc.raw_ip.as_deref().unwrap_or("Not reported")
        } else {
            "[REDACTED]"
        };
        let scrubbed_logs: Vec<String> = bc
            .recent_ups_logs
            .iter()
            .map(|l| {
                let s = scrub_sensitive(l, analysis, options);
                if options.include_live_telemetry_values {
                    s
                } else {
                    crate::diagnostics::redaction::mask_numeric_tokens(&s)
                }
            })
            .collect();
        let include_logs = options.include_bridge_logs && !scrubbed_logs.is_empty();
        if !bc.recent_ups_logs.is_empty() {
            if include_logs {
                included_sections.push("Recent Bridge UART Logs".into());
            } else {
                redacted_fields.push("Recent Bridge UART Logs".into());
            }
        }

        md.push_str(&format!(
            "### ESP32 Bridge Context\n\n| Field | Value |\n| --- | --- |\n\
| Bridge Firmware | `v{}` |\n\
| Link Medium | `{}` |\n\
| Active UART1 Baud | `{}` |\n\
| Saved UART1 Baud | `{}` |\n\
| Bridge Mode | `{}` |\n\
| PSRAM Active | {} |\n\
| Command Cache | {} hits / {} misses |\n\
| Bridge MAC | {} |\n\
| Wi-Fi SSID | {} |\n\
| Bridge IP | {} |\n\n",
            escape_md_cell(&bc.firmware_version),
            escape_md_cell(&bc.active_transport),
            bc.ups_baud,
            bc.saved_ups_baud,
            escape_md_cell(&bc.mode),
            if bc.psram_active { "Yes" } else { "No" },
            bc.cache_hits,
            bc.cache_misses,
            escape_md_cell(mac_display),
            escape_md_cell(ssid_display),
            escape_md_cell(ip_display),
        ));

        if include_logs {
            md.push_str("### Recent Bridge UART Logs\n\n```text\n");
            for line in &scrubbed_logs {
                md.push_str(line);
                md.push('\n');
            }
            md.push_str("```\n\n");
        }

        json_bridge_ctx = json!({
            "firmware_version": bc.firmware_version,
            "active_transport": bc.active_transport,
            "ups_baud": bc.ups_baud,
            "saved_ups_baud": bc.saved_ups_baud,
            "mode": bc.mode,
            "psram_active": bc.psram_active,
            "cache_hits": bc.cache_hits,
            "cache_misses": bc.cache_misses,
            "mac": options.include_local_port_path.then(|| bc.raw_mac.clone()).flatten(),
            "ssid": options.include_local_port_path.then(|| bc.raw_ssid.clone()).flatten(),
            "ip": options.include_local_port_path.then(|| bc.raw_ip.clone()).flatten(),
            "recent_ups_logs": include_logs.then_some(scrubbed_logs),
        });
    }

    md.push_str(&format!(
        "### Privacy & Redaction Disclosure\n\n- **Included:** {}\n- **Redacted:** {}\n",
        included_sections.join(", "),
        if redacted_fields.is_empty() {
            "None (user opted to include all fields)".into()
        } else {
            redacted_fields.join(", ")
        }
    ));

    let json_payload = json!({
        "schema": "upsed-diagnostics/v1",
        "title": title,
        "generated_at_utc": analysis.generated_at_utc,
        "app_version": analysis.app_version,
        "os": { "name": analysis.os_name, "arch": analysis.os_arch },
        "identification": {
            "status": analysis.identification_status,
            "explanation": scrub_sensitive(&analysis.status_explanation, analysis, options),
            "protocol_id": analysis.confirmed_protocol_id,
            "model_name": analysis.model_name.as_deref().map(|s| scrub_sensitive(s, analysis, options)),
            "manufacturer_reported": analysis.manufacturer_reported.as_deref().map(|s| scrub_sensitive(s, analysis, options)),
            "firmware_version": options.include_firmware.then(|| analysis.firmware_version.as_deref().map(|s| scrub_sensitive(s, analysis, options))).flatten(),
            "hardware_signature": analysis.hardware_signature.as_deref().map(|s| scrub_sensitive(s, analysis, options)),
            "serial_number_detected": analysis.serial_number_detected,
            "serial_number": options.include_serial_number.then(|| analysis.raw_serial_number.clone()).flatten(),
            "capabilities": analysis.capabilities,
        },
        "transport": {
            "descriptor": transport_str,
            "vid": analysis.candidate.vid,
            "pid": analysis.candidate.pid,
            "manufacturer": options.include_usb_strings.then(|| analysis.candidate.manufacturer.as_deref().map(|s| scrub_sensitive(s, analysis, options))).flatten(),
            "product": options.include_usb_strings.then(|| analysis.candidate.product.as_deref().map(|s| scrub_sensitive(s, analysis, options))).flatten(),
            "baud_rates_tried": analysis.baud_rates_tried,
            "baud_rate_used": analysis.baud_rate_used,
            "hid_usage_page": analysis.candidate.hid_usage_page,
            "hid_usage": analysis.candidate.hid_usage,
        },
        "bridge_context": (!json_bridge_ctx.is_null()).then_some(json_bridge_ctx),
        "user_info": {
            "ups_brand_model": options.user_ups_brand_model.as_deref().map(|s| scrub_sensitive(s, analysis, options)),
            "notes": options.user_notes.as_deref().map(|s| scrub_sensitive(s, analysis, options)),
        },
        "stage_t1_queries": json_queries,
        "manual_stage_tests": include_manual.then_some(json_manual),
        "redaction": { "included_sections": included_sections, "redacted_fields": redacted_fields },
    });

    RenderedDiagnosticsReport {
        title,
        markdown: md,
        json: serde_json::to_string_pretty(&json_payload).unwrap_or_else(|_| "{}".into()),
        included_sections,
        redacted_fields,
    }
}
