use super::codec::ProtocolError;
use serde::{Deserialize, Serialize};

/// Parsed telemetry from the `Q1` command.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Q1Status {
    pub grid_voltage_v: f32,
    pub grid_frequency_hz: f32,
    pub output_voltage_v: f32,
    pub output_frequency_hz: f32,
    pub output_load_pct: u32,
    pub output_watts: u32,
    pub battery_voltage_v: f32,
    pub temperature_c: i32,
    pub utility_fail: bool,
    pub battery_low: bool,
    pub bypass_active: bool,
    pub ups_failed: bool,
    pub test_in_progress: bool,
    pub shutdown_active: bool,
    pub beeper_on: bool,
    pub raw_status_bits: String,
}

impl Q1Status {
    pub fn parse(response: &str) -> Result<Self, ProtocolError> {
        let content = response
            .strip_prefix('(')
            .ok_or_else(|| ProtocolError::ParseError("Q1 response must start with '('".into()))?;

        let parts: Vec<&str> = content.split_whitespace().collect();
        if parts.len() < 8 {
            return Err(ProtocolError::ParseError(format!(
                "Q1 response has too few tokens: expected at least 8, got {}",
                parts.len()
            )));
        }

        // Format variation 1: Axpert solar inverter 9-token format:
        // (grid_v grid_f out_v out_f out_load out_watts bat_v temp status_bits
        if parts.len() >= 9 {
            let grid_v: f32 = parts[0]
                .parse()
                .map_err(|e| ProtocolError::ParseError(format!("Invalid grid voltage: {}", e)))?;
            let grid_f: f32 = parts[1]
                .parse()
                .map_err(|e| ProtocolError::ParseError(format!("Invalid grid frequency: {}", e)))?;
            let out_v: f32 = parts[2]
                .parse()
                .map_err(|e| ProtocolError::ParseError(format!("Invalid output voltage: {}", e)))?;
            let out_f: f32 = parts[3]
                .parse()
                .map_err(|e| ProtocolError::ParseError(format!("Invalid output frequency: {}", e)))?;
            let out_load: u32 = parts[4]
                .parse()
                .map_err(|e| ProtocolError::ParseError(format!("Invalid output load: {}", e)))?;
            let out_watts: u32 = parts[5].parse().unwrap_or(0);
            let bat_v: f32 = parts[6]
                .parse()
                .map_err(|e| ProtocolError::ParseError(format!("Invalid battery voltage: {}", e)))?;
            let temp_c: i32 = parts[7].parse().unwrap_or(25);
            let status_bits = parts[8].to_string();

            let bytes = status_bits.as_bytes();
            let utility_fail = bytes.first().copied().unwrap_or(b'0') == b'1';
            let battery_low = bytes.get(1).copied().unwrap_or(b'0') == b'1';
            let bypass_active = bytes.get(2).copied().unwrap_or(b'0') == b'1';
            let ups_failed = bytes.get(3).copied().unwrap_or(b'0') == b'1';
            let test_in_progress = bytes.get(5).copied().unwrap_or(b'0') == b'1';
            let shutdown_active = bytes.get(6).copied().unwrap_or(b'0') == b'1';
            let beeper_on = bytes.get(7).copied().unwrap_or(b'0') == b'1';

            return Ok(Self {
                grid_voltage_v: grid_v,
                grid_frequency_hz: grid_f,
                output_voltage_v: out_v,
                output_frequency_hz: out_f,
                output_load_pct: out_load,
                output_watts: out_watts,
                battery_voltage_v: bat_v,
                temperature_c: temp_c,
                utility_fail,
                battery_low,
                bypass_active,
                ups_failed,
                test_in_progress,
                shutdown_active,
                beeper_on,
                raw_status_bits: status_bits,
            });
        }

        // Format variation 2: Standard Megatec / Voltronic 8-token format:
        // (grid_v fault_v out_v out_load out_f bat_v temp status_bits
        // e.g. "(231.4 231.5 229.7 021 50.0 2.26 29.3 00000001"
        // Note: If parts[4] contains '.' (float frequency like "50.0") or cannot parse as u32,
        // it is standard Megatec format where token 3 is load and token 4 is frequency.
        let is_standard_megatec = parts[4].contains('.') || parts[4].parse::<u32>().is_err();

        let (grid_v, grid_f, out_v, out_f, out_load, bat_v, temp_c, status_bits) = if is_standard_megatec {
            let g_v: f32 = parts[0]
                .parse()
                .map_err(|e| ProtocolError::ParseError(format!("Invalid grid voltage: {}", e)))?;
            let fault_or_freq: f32 = parts[1].parse().unwrap_or(0.0);
            let o_v: f32 = parts[2]
                .parse()
                .map_err(|e| ProtocolError::ParseError(format!("Invalid output voltage: {}", e)))?;
            let o_load: u32 = parts[3]
                .parse::<u32>()
                .or_else(|_| parts[3].parse::<f32>().map(|f| f as u32))
                .map_err(|e| ProtocolError::ParseError(format!("Invalid output load: {}", e)))?;
            let o_f: f32 = parts[4]
                .parse()
                .map_err(|e| ProtocolError::ParseError(format!("Invalid output frequency: {}", e)))?;

            // In standard Megatec, token 1 is input fault voltage.
            // If it happens to be within AC frequency bounds (40-70Hz), use as grid_f; otherwise grid_f matches out_f.
            let g_f = if (40.0..=70.0).contains(&fault_or_freq) {
                fault_or_freq
            } else {
                o_f
            };

            let mut bat: f32 = parts[5]
                .parse()
                .map_err(|e| ProtocolError::ParseError(format!("Invalid battery voltage: {}", e)))?;

            // Voltronic/Megatec cell voltage normalization:
            // Standard lead-acid cells are ~2.0 - 2.3 V/cell.
            // If bat < 4.0 V, the hardware is reporting Volts Per Cell (V/cell, e.g. 2.26).
            // In a standard 24V UPS pack (12 cells): 2.26 * 12 = 27.12V.
            if bat > 1.5 && bat < 4.0 {
                bat = (bat * 12.0 * 10.0).round() / 10.0;
            }

            let temp: i32 = parts[6]
                .parse::<f32>()
                .map(|f| f.round() as i32)
                .unwrap_or(25);
            let bits = parts[7].to_string();

            (g_v, g_f, o_v, o_f, o_load, bat, temp, bits)
        } else {
            let g_v: f32 = parts[0]
                .parse()
                .map_err(|e| ProtocolError::ParseError(format!("Invalid grid voltage: {}", e)))?;
            let g_f: f32 = parts[1]
                .parse()
                .map_err(|e| ProtocolError::ParseError(format!("Invalid grid frequency: {}", e)))?;
            let o_v: f32 = parts[2]
                .parse()
                .map_err(|e| ProtocolError::ParseError(format!("Invalid output voltage: {}", e)))?;
            let o_f: f32 = parts[3]
                .parse()
                .map_err(|e| ProtocolError::ParseError(format!("Invalid output frequency: {}", e)))?;
            let o_load: u32 = parts[4]
                .parse()
                .map_err(|e| ProtocolError::ParseError(format!("Invalid output load: {}", e)))?;
            let mut bat: f32 = parts[5]
                .parse()
                .map_err(|e| ProtocolError::ParseError(format!("Invalid battery voltage: {}", e)))?;
            if bat > 1.5 && bat < 4.0 {
                bat = (bat * 12.0 * 10.0).round() / 10.0;
            }
            let temp: i32 = parts[6].parse().unwrap_or(25);
            let bits = parts[7].to_string();

            (g_v, g_f, o_v, o_f, o_load, bat, temp, bits)
        };

        let bytes = status_bits.as_bytes();
        let utility_fail = bytes.first().copied().unwrap_or(b'0') == b'1';
        let battery_low = bytes.get(1).copied().unwrap_or(b'0') == b'1';
        let bypass_active = bytes.get(2).copied().unwrap_or(b'0') == b'1';
        let ups_failed = bytes.get(3).copied().unwrap_or(b'0') == b'1';
        let test_in_progress = bytes.get(5).copied().unwrap_or(b'0') == b'1';
        let shutdown_active = bytes.get(6).copied().unwrap_or(b'0') == b'1';
        let beeper_on = bytes.get(7).copied().unwrap_or(b'0') == b'1';

        Ok(Self {
            grid_voltage_v: grid_v,
            grid_frequency_hz: grid_f,
            output_voltage_v: out_v,
            output_frequency_hz: out_f,
            output_load_pct: out_load,
            output_watts: 0,
            battery_voltage_v: bat_v,
            temperature_c: temp_c,
            utility_fail,
            battery_low,
            bypass_active,
            ups_failed,
            test_in_progress,
            shutdown_active,
            beeper_on,
            raw_status_bits: status_bits,
        })
    }

    /// Parses telemetry from the `QS` command (Voltronic QS / P01 protocol).
    /// Format: `(input_v input_fault_v output_v load_pct output_f battery_v temp status_bits`
    pub fn parse_qs(response: &str) -> Result<Self, ProtocolError> {
        let content = response
            .strip_prefix('(')
            .ok_or_else(|| ProtocolError::ParseError("QS response must start with '('".into()))?;

        let parts: Vec<&str> = content.split_whitespace().collect();
        if parts.len() < 8 {
            return Err(ProtocolError::ParseError(format!(
                "QS response has too few tokens: expected at least 8, got {}",
                parts.len()
            )));
        }

        let grid_v: f32 = parts[0]
            .parse()
            .map_err(|e| ProtocolError::ParseError(format!("Invalid grid voltage: {}", e)))?;
        let _fault_v: f32 = parts[1].parse().unwrap_or(0.0);
        let out_v: f32 = parts[2]
            .parse()
            .map_err(|e| ProtocolError::ParseError(format!("Invalid output voltage: {}", e)))?;
        let out_load: u32 = parts[3]
            .parse()
            .map_err(|e| ProtocolError::ParseError(format!("Invalid output load: {}", e)))?;
        let out_f: f32 = parts[4]
            .parse()
            .map_err(|e| ProtocolError::ParseError(format!("Invalid output frequency: {}", e)))?;
        let mut bat_v: f32 = parts[5]
            .parse()
            .map_err(|e| ProtocolError::ParseError(format!("Invalid battery voltage: {}", e)))?;
        if bat_v > 1.5 && bat_v < 4.0 {
            bat_v = (bat_v * 12.0 * 10.0).round() / 10.0;
        }
        let temp_f: f32 = parts[6].parse().unwrap_or(25.0);
        let temp_c = temp_f as i32;

        let status_bits = parts[7].to_string();
        let bytes = status_bits.as_bytes();
        let utility_fail = bytes.first().copied().unwrap_or(b'0') == b'1';
        let battery_low = bytes.get(1).copied().unwrap_or(b'0') == b'1';
        let bypass_active = bytes.get(2).copied().unwrap_or(b'0') == b'1';
        let ups_failed = bytes.get(3).copied().unwrap_or(b'0') == b'1';
        let test_in_progress = bytes.get(5).copied().unwrap_or(b'0') == b'1';
        let shutdown_active = bytes.get(6).copied().unwrap_or(b'0') == b'1';
        let beeper_on = bytes.get(7).copied().unwrap_or(b'0') == b'1';

        Ok(Self {
            grid_voltage_v: grid_v,
            grid_frequency_hz: out_f,
            output_voltage_v: out_v,
            output_frequency_hz: out_f,
            output_load_pct: out_load,
            output_watts: 0,
            battery_voltage_v: bat_v,
            temperature_c: temp_c,
            utility_fail,
            battery_low,
            bypass_active,
            ups_failed,
            test_in_progress,
            shutdown_active,
            beeper_on,
            raw_status_bits: status_bits,
        })
    }
}

/// Parsed response from `QPIGS` (General Status query on newer protocol variants).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct QpigsStatus {
    pub grid_voltage_v: f32,
    pub grid_frequency_hz: f32,
    pub output_voltage_v: f32,
    pub output_frequency_hz: f32,
    pub output_apparent_power_va: u32,
    pub output_active_power_w: u32,
    pub output_load_pct: u32,
    pub bus_voltage_v: u32,
    pub battery_voltage_v: f32,
    pub battery_charge_current_a: u32,
    pub battery_capacity_pct: u32,
    pub heatsink_temp_c: i32,
}

impl QpigsStatus {
    pub fn parse(response: &str) -> Result<Self, ProtocolError> {
        let content = response.strip_prefix('(').ok_or_else(|| {
            ProtocolError::ParseError("QPIGS response must start with '('".into())
        })?;

        let parts: Vec<&str> = content.split_whitespace().collect();
        if parts.len() < 11 {
            return Err(ProtocolError::ParseError(format!(
                "QPIGS response expects at least 11 tokens, got {}",
                parts.len()
            )));
        }

        Ok(Self {
            grid_voltage_v: parts[0].parse().unwrap_or(0.0),
            grid_frequency_hz: parts[1].parse().unwrap_or(0.0),
            output_voltage_v: parts[2].parse().unwrap_or(0.0),
            output_frequency_hz: parts[3].parse().unwrap_or(0.0),
            output_apparent_power_va: parts[4].parse().unwrap_or(0),
            output_active_power_w: parts[5].parse().unwrap_or(0),
            output_load_pct: parts[6].parse().unwrap_or(0),
            bus_voltage_v: parts[7].parse().unwrap_or(0),
            battery_voltage_v: parts[8].parse().unwrap_or(0.0),
            battery_charge_current_a: parts[9].parse().unwrap_or(0),
            battery_capacity_pct: parts[10].parse().unwrap_or(0),
            heatsink_temp_c: parts.get(11).and_then(|p| p.parse().ok()).unwrap_or(25),
        })
    }
}

/// Parsed warning bits from `QPIWS`.
#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
pub struct QpiwsWarnings {
    pub inverter_fault: bool,
    pub bus_over_fault: bool,
    pub bus_under_fault: bool,
    pub bus_soft_fail: bool,
    pub line_fail: bool,
    pub opvshort: bool,
    pub inverter_voltage_too_low: bool,
    pub inverter_voltage_too_high: bool,
    pub over_temperature: bool,
    pub fan_locked: bool,
    pub battery_voltage_high: bool,
    pub battery_low: bool,
    pub battery_under: bool,
    pub overload: bool,
    pub eeprom_fault: bool,
    pub raw_bits: String,
}

impl QpiwsWarnings {
    pub fn parse(response: &str) -> Result<Self, ProtocolError> {
        let content = response.strip_prefix('(').ok_or_else(|| {
            ProtocolError::ParseError("QPIWS response must start with '('".into())
        })?;

        let chars: Vec<char> = content.trim().chars().collect();
        let get_bit = |idx: usize| chars.get(idx).copied().unwrap_or('0') == '1';

        Ok(Self {
            inverter_fault: get_bit(0),
            bus_over_fault: get_bit(1),
            bus_under_fault: get_bit(2),
            bus_soft_fail: get_bit(3),
            line_fail: get_bit(4),
            opvshort: get_bit(5),
            inverter_voltage_too_low: get_bit(6),
            inverter_voltage_too_high: get_bit(7),
            over_temperature: get_bit(8),
            fan_locked: get_bit(9),
            battery_voltage_high: get_bit(10),
            battery_low: get_bit(11),
            battery_under: get_bit(12),
            overload: get_bit(13),
            eeprom_fault: get_bit(14),
            raw_bits: content.trim().to_string(),
        })
    }
}

/// Parsed rating parameters from `QPIRI`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct QpiriRatings {
    pub rated_grid_voltage_v: f32,
    pub rated_grid_current_a: f32,
    pub rated_output_voltage_v: f32,
    pub rated_output_frequency_hz: f32,
    pub rated_output_current_a: f32,
    pub rated_output_apparent_power_va: u32,
    pub rated_output_active_power_w: u32,
    pub rated_battery_voltage_v: f32,
    pub max_charge_current_a: u32,
}

impl QpiriRatings {
    pub fn parse(response: &str) -> Result<Self, ProtocolError> {
        let content = response.strip_prefix('(').ok_or_else(|| {
            ProtocolError::ParseError("QPIRI response must start with '('".into())
        })?;

        let parts: Vec<&str> = content.split_whitespace().collect();
        if parts.len() < 7 {
            return Err(ProtocolError::ParseError(format!(
                "QPIRI response requires at least 7 fields, got {}",
                parts.len()
            )));
        }

        Ok(Self {
            rated_grid_voltage_v: parts[0].parse().unwrap_or(230.0),
            rated_grid_current_a: parts[1].parse().unwrap_or(21.7),
            rated_output_voltage_v: parts[2].parse().unwrap_or(230.0),
            rated_output_frequency_hz: parts[3].parse().unwrap_or(50.0),
            rated_output_current_a: parts[4].parse().unwrap_or(21.7),
            rated_output_apparent_power_va: parts[5].parse().unwrap_or(5000),
            rated_output_active_power_w: parts[6].parse().unwrap_or(5000),
            rated_battery_voltage_v: parts.get(7).and_then(|p| p.parse().ok()).unwrap_or(48.0),
            max_charge_current_a: parts.get(9).and_then(|p| p.parse().ok()).unwrap_or(60),
        })
    }
}

/// Parses the Protocol ID from `QPI`.
pub fn parse_protocol_id(response: &str) -> Result<String, ProtocolError> {
    let content = response
        .strip_prefix('(')
        .ok_or_else(|| ProtocolError::ParseError("QPI response must start with '('".into()))?;

    let trimmed = content.trim();
    if trimmed.eq_ignore_ascii_case("NAK") {
        return Err(ProtocolError::CommandNak);
    }

    if let Some(id) = trimmed.strip_prefix("PI") {
        Ok(id.trim().to_string())
    } else if !trimmed.is_empty() && trimmed.len() <= 10 && trimmed.chars().all(|c| c.is_alphanumeric()) {
        Ok(trimmed.to_string())
    } else {
        Err(ProtocolError::ParseError(format!(
            "Invalid Protocol ID format: {}",
            trimmed
        )))
    }
}

/// Parses the Device Serial Number from `QID`.
pub fn parse_device_id(response: &str) -> Result<String, ProtocolError> {
    let content = response
        .strip_prefix('(')
        .ok_or_else(|| ProtocolError::ParseError("QID response must start with '('".into()))?;
    Ok(content.trim().to_string())
}

/// Parses Firmware Version from `QVFW`.
pub fn parse_firmware_version(response: &str) -> Result<String, ProtocolError> {
    let content = response
        .strip_prefix('(')
        .ok_or_else(|| ProtocolError::ParseError("QVFW response must start with '('".into()))?;

    if let Some(fw) = content.strip_prefix("VERFW:") {
        Ok(fw.trim().to_string())
    } else {
        Ok(content.trim().to_string())
    }
}

/// Parsed response from the Megatec `I` (UPS information) command.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MegatecUpsInfo {
    pub company: String,
    pub model: String,
    pub version: String,
}

/// Parses a Megatec `I` response (`#<15-char company><10-char model><10-char version>`
/// or whitespace-separated fallback starting with `#`).
pub fn parse_megatec_ups_info(response: &str) -> Result<MegatecUpsInfo, ProtocolError> {
    let trimmed = response.trim_matches(|c: char| c == '\r' || c == '\n' || c == '\0');
    let content = trimmed
        .strip_prefix('#')
        .ok_or_else(|| ProtocolError::ParseError("Megatec I response must start with '#'".into()))?;

    if content.trim().is_empty() {
        return Err(ProtocolError::ParseError("Megatec I response is empty".into()));
    }

    // Standard Megatec fixed-width payload: 15-byte company + 10-byte model + 10-byte version
    if content.len() >= 35 && content.is_ascii() {
        let company = content[0..15].trim().to_string();
        let model = content[15..25].trim().to_string();
        let version = content[25..].trim().to_string();
        return Ok(MegatecUpsInfo {
            company,
            model,
            version,
        });
    }

    let parts: Vec<&str> = content.split_whitespace().collect();
    match parts.as_slice() {
        [company, model, version, ..] => Ok(MegatecUpsInfo {
            company: (*company).to_string(),
            model: (*model).to_string(),
            version: (*version).to_string(),
        }),
        [company, model] => Ok(MegatecUpsInfo {
            company: (*company).to_string(),
            model: (*model).to_string(),
            version: String::new(),
        }),
        [only] => Ok(MegatecUpsInfo {
            company: String::new(),
            model: (*only).to_string(),
            version: String::new(),
        }),
        _ => Err(ProtocolError::ParseError("Megatec I response could not be parsed".into())),
    }
}

/// Parsed response from the Megatec `F` (rating information) command.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MegatecRatingInfo {
    pub rating_voltage_v: f32,
    pub rating_current_a: f32,
    pub battery_voltage_v: f32,
    pub frequency_hz: f32,
}

/// Parses a Megatec `F` response, e.g. `#230.0 004 24.00 50.0`.
pub fn parse_megatec_rating(response: &str) -> Result<MegatecRatingInfo, ProtocolError> {
    let trimmed = response.trim_matches(|c: char| c == '\r' || c == '\n' || c == '\0');
    let content = trimmed
        .strip_prefix('#')
        .ok_or_else(|| ProtocolError::ParseError("Megatec F response must start with '#'".into()))?;

    let parts: Vec<&str> = content.split_whitespace().collect();
    if parts.len() < 4 {
        return Err(ProtocolError::ParseError(format!(
            "Megatec F response expects 4 tokens, got {}",
            parts.len()
        )));
    }

    Ok(MegatecRatingInfo {
        rating_voltage_v: parts[0]
            .parse()
            .map_err(|e| ProtocolError::ParseError(format!("Invalid rating voltage: {}", e)))?,
        rating_current_a: parts[1]
            .parse()
            .map_err(|e| ProtocolError::ParseError(format!("Invalid rating current: {}", e)))?,
        battery_voltage_v: parts[2]
            .parse()
            .map_err(|e| ProtocolError::ParseError(format!("Invalid battery voltage: {}", e)))?,
        frequency_hz: parts[3]
            .parse()
            .map_err(|e| ProtocolError::ParseError(format!("Invalid frequency: {}", e)))?,
    })
}

