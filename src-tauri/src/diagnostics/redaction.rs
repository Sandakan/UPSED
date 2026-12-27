use crate::diagnostics::types::{CandidateTransport, DiagnosticAnalysis, RedactionOptions};

pub(crate) fn transport_descriptor(analysis: &DiagnosticAnalysis, include_path: bool) -> String {
    let c = &analysis.candidate;
    if include_path {
        let base = match c.transport {
            CandidateTransport::UsbHid => "USB HID",
            CandidateTransport::Serial => "Serial",
            CandidateTransport::Esp32Bridge => "ESP32 Bridge",
        };
        return format!("{} ({})", base, c.port_name);
    }

    match c.transport {
        CandidateTransport::UsbHid => match (c.vid, c.pid) {
            (Some(v), Some(p)) => format!("USB HID ({:04X}:{:04X})", v, p),
            _ => "USB HID".into(),
        },
        CandidateTransport::Serial => {
            let kind = c.serial_port_kind.as_deref().unwrap_or("Unknown");
            match (c.vid, c.pid) {
                (Some(v), Some(p)) => format!("Serial / {} ({:04X}:{:04X})", kind, v, p),
                _ => format!("Serial / {}", kind),
            }
        }
        CandidateTransport::Esp32Bridge => "ESP32 Bridge (path redacted)".into(),
    }
}

/// Converts raw numeric/bit-string telemetry payloads into structural shape tokens
/// so maintainers can diagnose parser formats without exposing actual grid voltages or loads.
pub(crate) fn mask_telemetry_shape(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed == "(NAK" {
        return "(NAK".into();
    }
    let (prefix, rest) = if let Some(s) = trimmed.strip_prefix('(') {
        ("(", s)
    } else if let Some(s) = trimmed.strip_prefix('#') {
        ("#", s)
    } else {
        ("", trimmed)
    };
    let tokens: Vec<String> = rest
        .split_whitespace()
        .map(|tok| {
            if tok.chars().all(|c| c == '-' || c == '.') {
                "<absent>".to_string()
            } else if tok.len() >= 4 && tok.chars().all(|c| c == '0' || c == '1') {
                format!("<{}-bits>", tok.len())
            } else if tok.parse::<i64>().is_ok() {
                "<int>".to_string()
            } else if tok.parse::<f64>().is_ok() {
                "<num>".to_string()
            } else {
                "<tok>".to_string()
            }
        })
        .collect();
    format!("{}{} [{} tokens]", prefix, tokens.join(" "), tokens.len())
}

pub(crate) fn scrub_ipv4_like(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut token = String::new();
    let flush = |tok: &str, dest: &mut String| {
        let trimmed_start = tok.trim_start_matches('.');
        let lead_len = tok.len() - trimmed_start.len();
        let core = trimmed_start.trim_end_matches('.');
        let trail_len = trimmed_start.len() - core.len();

        let parts: Vec<&str> = core.split('.').collect();
        let is_ip =
            parts.len() == 4 && parts.iter().all(|p| !p.is_empty() && p.parse::<u8>().is_ok());
        if is_ip {
            for _ in 0..lead_len {
                dest.push('.');
            }
            dest.push_str("[REDACTED-IP]");
            for _ in 0..trail_len {
                dest.push('.');
            }
        } else {
            dest.push_str(tok);
        }
    };

    for ch in input.chars() {
        if ch.is_ascii_digit() || ch == '.' {
            token.push(ch);
        } else {
            if !token.is_empty() {
                flush(&token, &mut out);
                token.clear();
            }
            out.push(ch);
        }
    }
    if !token.is_empty() {
        flush(&token, &mut out);
    }
    out
}

pub(crate) fn scrub_mac_like(input: &str) -> String {
    let bytes = input.as_bytes();
    if bytes.len() < 17 {
        return input.to_string();
    }
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    while i < bytes.len() {
        if i + 17 <= bytes.len() {
            let slice = &bytes[i..i + 17];
            let sep = slice[2];
            let prev_ok = i == 0 || !bytes[i - 1].is_ascii_alphanumeric();
            let next_ok = i + 17 == bytes.len() || !bytes[i + 17].is_ascii_alphanumeric();
            let is_mac = prev_ok
                && next_ok
                && (sep == b':' || sep == b'-')
                && [2, 5, 8, 11, 14].iter().all(|&idx| slice[idx] == sep)
                && [0, 1, 3, 4, 6, 7, 9, 10, 12, 13, 15, 16]
                    .iter()
                    .all(|&idx| slice[idx].is_ascii_hexdigit());
            if is_mac {
                out.push_str("[REDACTED-MAC]");
                i += 17;
                continue;
            }
        }
        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

pub(crate) fn scrub_sensitive(
    text: &str,
    analysis: &DiagnosticAnalysis,
    options: &RedactionOptions,
) -> String {
    let mut s = text.to_string();

    if !options.include_serial_number {
        if let Some(sn) = analysis.raw_serial_number.as_deref() {
            let clean = sn.trim();
            if clean.len() >= 4 {
                s = s.replace(clean, "[REDACTED-SERIAL]");
            }
        }
    }

    if !options.include_firmware {
        if let Some(fw) = analysis.firmware_version.as_deref() {
            let clean = fw.trim();
            if clean.len() >= 2 {
                s = s.replace(clean, "[REDACTED-FW]");
            }
        }
    }

    if !options.include_local_port_path {
        if !analysis.candidate.port_name.is_empty() {
            s = s.replace(&analysis.candidate.port_name, "[REDACTED-PORT]");
        }
        if let Some(hp) = analysis.candidate.hid_path.as_deref() {
            if !hp.is_empty() {
                s = s.replace(hp, "[REDACTED-PATH]");
            }
        }
        if let Some(mac) = analysis.candidate.bridge_mac.as_deref() {
            let clean = mac.trim();
            if clean.len() >= 6 {
                s = s.replace(clean, "[REDACTED-MAC]");
            }
        }
        if let Some(bc) = analysis.bridge_context.as_ref() {
            if let Some(mac) = bc.raw_mac.as_deref() {
                let clean = mac.trim();
                if clean.len() >= 6 {
                    s = s.replace(clean, "[REDACTED-MAC]");
                }
            }
            if let Some(ssid) = bc.raw_ssid.as_deref() {
                let clean = ssid.trim();
                if clean.len() >= 2 {
                    s = s.replace(clean, "[REDACTED-SSID]");
                }
            }
            if let Some(ip) = bc.raw_ip.as_deref() {
                let clean = ip.trim();
                if !clean.is_empty() {
                    s = s.replace(clean, "[REDACTED-IP]");
                }
            }
        }
        s = scrub_mac_like(&s);
        s = scrub_ipv4_like(&s);
    }

    s
}

/// Replaces standalone or prefixed numeric telemetry values (e.g. `238.0`, `13.6`, `50.0`)
/// with `<num>` while preserving command names (`Q1`, `QPIGS`), hex/version identifiers, and bracketed tags.
pub(crate) fn mask_numeric_tokens(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut chars = input.chars().peekable();
    let mut in_brackets = false;
    let mut prev_is_ident = false;

    while let Some(c) = chars.next() {
        if c == '[' {
            in_brackets = true;
            prev_is_ident = false;
            out.push(c);
            continue;
        }
        if c == ']' {
            in_brackets = false;
            prev_is_ident = false;
            out.push(c);
            continue;
        }
        if !in_brackets && !prev_is_ident && c.is_ascii_digit() {
            let mut token = String::new();
            token.push(c);
            while let Some(&next) = chars.peek() {
                if next.is_ascii_digit() || next == '.' {
                    token.push(chars.next().unwrap());
                } else {
                    break;
                }
            }
            let next_is_ident = chars
                .peek()
                .map(|n| n.is_ascii_alphabetic() || *n == '_')
                .unwrap_or(false);
            let dot_count = token.bytes().filter(|&b| b == b'.').count();
            // Mask decimal numbers (e.g. 238.0, 13.6) and standalone integers >= 2 digits
            if !next_is_ident
                && (dot_count == 1 && !token.ends_with('.') || (dot_count == 0 && token.len() >= 2))
            {
                out.push_str("<num>");
            } else {
                out.push_str(&token);
            }
            prev_is_ident = next_is_ident;
            continue;
        }
        prev_is_ident = c.is_ascii_alphanumeric() || c == '_';
        out.push(c);
    }

    out
}

pub(crate) fn sanitize_raw_cell(
    raw: Option<&str>,
    command_code: &str,
    contains_sensitive: bool,
    analysis: &DiagnosticAnalysis,
    options: &RedactionOptions,
) -> String {
    let Some(raw_val) = raw else {
        return "—".into();
    };
    if raw_val == "(NAK" {
        return "(NAK".into();
    }

    if command_code == "QID" {
        return if options.include_serial_number {
            scrub_sensitive(raw_val, analysis, options)
        } else {
            "[REDACTED]".into()
        };
    }

    if command_code == "QVFW" && !options.include_firmware {
        return "[REDACTED]".into();
    }

    if contains_sensitive {
        if options.include_live_telemetry_values {
            return scrub_sensitive(raw_val, analysis, options);
        }
        if options.include_telemetry_structure {
            return mask_telemetry_shape(raw_val);
        }
        return "[REDACTED]".into();
    }

    if options.include_sanitized_raw_responses {
        scrub_sensitive(raw_val, analysis, options)
    } else {
        "[REDACTED]".into()
    }
}

pub(crate) fn escape_md_cell(s: &str) -> String {
    s.replace('|', "\\|").replace('\n', " ").replace('\r', "")
}
