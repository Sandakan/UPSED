use crate::diagnostics::types::{
    CandidateTransport, DeviceCandidate, IdentificationConfidence, InventoryDiff,
};
use crate::serial::hid_actor;
use crate::serial::scanner::{extract_hid_id, DiscoveredDevice};
use hidapi::DeviceInfo;
use serialport::{SerialPortInfo, SerialPortType};
use std::collections::HashSet;

/// Well-known UPS vendor IDs (excluding ambiguous generic USB-serial bridge chips).
const KNOWN_UPS_VIDS: &[u16] = &[
    0x0665, // Cypress / Voltronic Power / Mecer / Mustek / Apollo
    0x06da, // Phoenixtec Power / Eaton / Powerware / Centralion
    0x05b8, // Sysgration
    0x0925, // Lakeview Research / Richcomm / Armac
    0x0f03, // Unitek UPS Systems
    0x14f0, // General Electric (GE)
    0x1cb0, // Legrand
    0x050d, // Belkin
];

/// Generic USB-to-serial / OEM bridge VIDs that commonly host RS-232 UPS adapters
/// but cannot confirm a UPS from OS metadata alone.
const GENERIC_BRIDGE_VIDS: &[u16] = &[
    0x1a86, // QinHeng CH340 / CH341
    0x0403, // FTDI FT232 / FT2232
    0x10c4, // Silicon Labs CP210x
    0x067b, // Prolific PL2303
    0x0483, // STMicroelectronics VCP / HID
    0x04b4, // Cypress Semiconductor generic
    0x0001, // Generic / unregistered OEM
    0xffff, // Generic / unregistered OEM
];

const UPS_KEYWORDS: &[&str] = &[
    "ups",
    "inverter",
    "voltronic",
    "mustek",
    "mecer",
    "axpert",
    "powercom",
    "megatec",
    "uninterruptible",
];

fn has_ups_keyword(manufacturer: Option<&str>, product: Option<&str>) -> bool {
    let mfr = manufacturer.unwrap_or("").to_lowercase();
    let prod = product.unwrap_or("").to_lowercase();
    UPS_KEYWORDS
        .iter()
        .any(|kw| mfr.contains(kw) || prod.contains(kw))
}

/// Pure metadata classifier for OS serial/COM ports. Sends zero bytes.
pub fn classify_serial_metadata(
    port_name: &str,
    port_type: &SerialPortType,
    active_match: Option<&DiscoveredDevice>,
) -> DeviceCandidate {
    let (vid, pid, manufacturer, product, has_usb_serial, serial_kind) = match port_type {
        SerialPortType::UsbPort(usb) => (
            Some(usb.vid),
            Some(usb.pid),
            usb.manufacturer.clone(),
            usb.product.clone(),
            usb.serial_number
                .as_deref()
                .map(|s| !s.trim().is_empty())
                .unwrap_or(false),
            "USB".to_string(),
        ),
        SerialPortType::PciPort => (None, None, None, None, false, "PCI".to_string()),
        SerialPortType::BluetoothPort => (None, None, None, None, false, "Bluetooth".to_string()),
        SerialPortType::Unknown => (None, None, None, None, false, "Unknown".to_string()),
    };

    let mut match_reasons = Vec::new();
    let (confidence, is_likely_ups) = if let Some(active) = active_match {
        match_reasons.push(format!(
            "Active UPSED connection (protocol P{})",
            active.protocol_id
        ));
        (IdentificationConfidence::Confirmed, true)
    } else if vid.is_some_and(|v| KNOWN_UPS_VIDS.contains(&v)) {
        match_reasons.push(format!(
            "Known UPS Vendor ID (0x{:04X})",
            vid.unwrap_or_default()
        ));
        (IdentificationConfidence::Likely, true)
    } else if has_ups_keyword(manufacturer.as_deref(), product.as_deref()) {
        match_reasons.push("USB descriptor string contains UPS keyword (metadata guess)".into());
        (IdentificationConfidence::Likely, true)
    } else if vid == Some(0x303A) {
        match_reasons.push(
            "Espressif ESP32-S3 USB CDC (0x303A) — likely UPSED Bridge; use Find / Add ESP32 Bridge to probe via JSON-RPC"
                .into(),
        );
        (IdentificationConfidence::Likely, true)
    } else if vid.is_some_and(|v| GENERIC_BRIDGE_VIDS.contains(&v)) {
        match_reasons.push(format!(
            "Generic USB-to-serial adapter (0x{:04X}:0x{:04X}) — metadata guess only",
            vid.unwrap_or_default(),
            pid.unwrap_or_default()
        ));
        (IdentificationConfidence::Ambiguous, true)
    } else if serial_kind == "USB" {
        match_reasons.push("USB serial interface (unrecognized VID/PID)".into());
        (IdentificationConfidence::Unidentified, false)
    } else {
        match_reasons.push(format!("{} serial interface", serial_kind));
        (IdentificationConfidence::Unidentified, false)
    };

    let display_label = match (&manufacturer, &product) {
        (Some(m), Some(p)) if !m.trim().is_empty() && !p.trim().is_empty() => {
            format!("{} {}", m.trim(), p.trim())
        }
        (_, Some(p)) if !p.trim().is_empty() => p.trim().to_string(),
        (Some(m), _) if !m.trim().is_empty() => format!("{} ({})", m.trim(), serial_kind),
        _ if vid.is_some() => format!(
            "USB Serial ({:04X}:{:04X})",
            vid.unwrap_or_default(),
            pid.unwrap_or_default()
        ),
        _ => format!("{} Serial Port", serial_kind),
    };

    let candidate_id = match (vid, pid) {
        (Some(v), Some(p)) => format!("serial:{:04X}:{:04X}:{}", v, p, port_name),
        _ => format!("serial:{}", port_name),
    };

    DeviceCandidate {
        candidate_id,
        transport: CandidateTransport::Serial,
        port_name: port_name.to_string(),
        display_label,
        vid,
        pid,
        manufacturer,
        product,
        hid_usage_page: None,
        hid_usage: None,
        hid_interface: None,
        hid_path: None,
        serial_port_kind: Some(serial_kind),
        confidence,
        is_likely_ups,
        match_reasons,
        is_actively_connected: active_match.is_some(),
        confirmed_protocol_id: active_match.map(|d| d.protocol_id.clone()),
        has_usb_serial,
        bridge_fw: None,
        bridge_mac: None,
    }
}

/// Pure metadata classifier for USB HID device descriptors. Sends zero bytes.
#[allow(clippy::too_many_arguments)]
pub fn classify_hid_metadata(
    port_name: &str,
    vid: u16,
    pid: u16,
    manufacturer: Option<String>,
    product: Option<String>,
    usage_page: u16,
    usage: u16,
    interface_number: i32,
    hid_path: Option<String>,
    has_usb_serial: bool,
    active_match: Option<&DiscoveredDevice>,
) -> DeviceCandidate {
    let mut match_reasons = Vec::new();
    let is_power_page = usage_page == 0x0084 || usage_page == 0x0085;
    let is_vendor_page = (0xff00..=0xffff).contains(&usage_page);
    let kw_hit = has_ups_keyword(manufacturer.as_deref(), product.as_deref());

    let (confidence, is_likely_ups) = if let Some(active) = active_match {
        match_reasons.push(format!(
            "Active UPSED connection (protocol P{})",
            active.protocol_id
        ));
        (IdentificationConfidence::Confirmed, true)
    } else if is_power_page {
        match_reasons.push(format!(
            "USB HID Power/Battery usage page (0x{:04X})",
            usage_page
        ));
        if KNOWN_UPS_VIDS.contains(&vid) {
            match_reasons.push(format!("Known UPS Vendor ID (0x{:04X})", vid));
        }
        (IdentificationConfidence::Likely, true)
    } else if KNOWN_UPS_VIDS.contains(&vid) {
        match_reasons.push(format!("Known UPS Vendor ID (0x{:04X})", vid));
        (IdentificationConfidence::Likely, true)
    } else if kw_hit {
        match_reasons.push("HID descriptor string contains UPS keyword (metadata guess)".into());
        (IdentificationConfidence::Likely, true)
    } else if GENERIC_BRIDGE_VIDS.contains(&vid) || is_vendor_page {
        if GENERIC_BRIDGE_VIDS.contains(&vid) {
            match_reasons.push(format!(
                "Generic/OEM USB HID bridge (0x{:04X}:0x{:04X}) — metadata guess only",
                vid, pid
            ));
        }
        if is_vendor_page {
            match_reasons.push(format!("Vendor-defined HID usage page (0x{:04X})", usage_page));
        }
        (IdentificationConfidence::Ambiguous, true)
    } else {
        match_reasons.push(format!(
            "Non-UPS HID interface (usage page 0x{:04X})",
            usage_page
        ));
        (IdentificationConfidence::Unidentified, false)
    };

    let display_label = match (&manufacturer, &product) {
        (Some(m), Some(p)) if !m.trim().is_empty() && !p.trim().is_empty() => {
            format!("{} {}", m.trim(), p.trim())
        }
        (_, Some(p)) if !p.trim().is_empty() => p.trim().to_string(),
        (Some(m), _) if !m.trim().is_empty() => m.trim().to_string(),
        _ => format!("USB HID ({:04X}:{:04X})", vid, pid),
    };

    let path_tag = hid_path
        .as_deref()
        .filter(|p| !p.is_empty())
        .map(|p| {
            use sha2::{Digest, Sha256};
            let digest = Sha256::digest(p.as_bytes());
            format!(
                "|p{:02x}{:02x}{:02x}{:02x}",
                digest[0], digest[1], digest[2], digest[3]
            )
        })
        .unwrap_or_default();
    let candidate_id = format!(
        "hid:{}|i{}|u{:04X}{}",
        port_name, interface_number, usage_page, path_tag
    );

    DeviceCandidate {
        candidate_id,
        transport: CandidateTransport::UsbHid,
        port_name: port_name.to_string(),
        display_label,
        vid: Some(vid),
        pid: Some(pid),
        manufacturer,
        product,
        hid_usage_page: Some(usage_page),
        hid_usage: Some(usage),
        hid_interface: Some(interface_number),
        hid_path,
        serial_port_kind: None,
        confidence,
        is_likely_ups,
        match_reasons,
        is_actively_connected: active_match.is_some(),
        confirmed_protocol_id: active_match.map(|d| d.protocol_id.clone()),
        has_usb_serial,
        bridge_fw: None,
        bridge_mac: None,
    }
}

fn hid_info_to_candidate(dev: &DeviceInfo, active_devices: &[DiscoveredDevice]) -> DeviceCandidate {
    let id_str = extract_hid_id(dev);
    let port_name = format!(
        "USB:{:04X}:{:04X}:{}",
        dev.vendor_id(),
        dev.product_id(),
        id_str
    );
    let path_str = dev.path().to_string_lossy().to_string();
    let hid_path = if path_str.is_empty() {
        None
    } else {
        Some(path_str.clone())
    };
    let active_match = active_devices.iter().find(|d| {
        d.port_name == port_name
            && (d.usb_uuid.is_none() || hid_path.is_none() || d.usb_uuid == hid_path)
    });
    let has_usb_serial = dev
        .serial_number()
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);

    classify_hid_metadata(
        &port_name,
        dev.vendor_id(),
        dev.product_id(),
        dev.manufacturer_string().map(|s| s.to_string()),
        dev.product_string().map(|s| s.to_string()),
        dev.usage_page(),
        dev.usage(),
        dev.interface_number(),
        hid_path,
        has_usb_serial,
        active_match,
    )
}

fn list_serial_candidates(active_devices: &[DiscoveredDevice]) -> Result<Vec<DeviceCandidate>, String> {
    let ports: Vec<SerialPortInfo> = serialport::available_ports()
        .map_err(|e| format!("Serial port enumeration failed: {}", e))?;
    Ok(ports
        .iter()
        .filter(|p| {
            // Suppress native Serial entry when this COM port is already owned by an active ESP32 Bridge.
            let bridge_port = format!("BRIDGE:{}", p.port_name);
            !active_devices.iter().any(|d| d.port_name == bridge_port)
        })
        .map(|p| {
            let active_match = active_devices.iter().find(|d| d.port_name == p.port_name);
            classify_serial_metadata(&p.port_name, &p.port_type, active_match)
        })
        .collect())
}

fn list_hid_candidates(active_devices: &[DiscoveredDevice]) -> Result<Vec<DeviceCandidate>, String> {
    let active_owned = active_devices.to_vec();
    hid_actor::with_refreshed_hid_api(move |api| {
        let mut seen = HashSet::new();
        let mut out = Vec::new();
        for dev in api.device_list() {
            let candidate = hid_info_to_candidate(dev, &active_owned);
            if seen.insert(candidate.candidate_id.clone()) {
                out.push(candidate);
            }
        }
        out
    })
    .ok_or_else(|| "USB HID enumeration timed out while HID subsystem was busy".to_string())
}

fn list_bridge_candidates(active_devices: &[DiscoveredDevice]) -> Vec<DeviceCandidate> {
    active_devices
        .iter()
        .filter(|d| d.port_name.starts_with("BRIDGE:"))
        .map(|d| {
            let kind = if d.port_name.starts_with("BRIDGE:WS:") {
                "Wi-Fi WebSocket Bridge"
            } else {
                "USB Serial Bridge"
            };
            DeviceCandidate {
                candidate_id: format!("bridge:{}", d.port_name),
                transport: CandidateTransport::Esp32Bridge,
                port_name: d.port_name.clone(),
                display_label: format!("ESP32 UPSED Bridge ({})", kind),
                vid: None,
                pid: None,
                manufacturer: Some("UPSED".into()),
                product: Some(kind.into()),
                hid_usage_page: None,
                hid_usage: None,
                hid_interface: None,
                hid_path: None,
                serial_port_kind: None,
                confidence: IdentificationConfidence::Confirmed,
                is_likely_ups: true,
                match_reasons: vec![format!(
                    "Active ESP32 Bridge connection (protocol P{})",
                    d.protocol_id
                )],
                is_actively_connected: true,
                confirmed_protocol_id: Some(d.protocol_id.clone()),
                has_usb_serial: false,
                bridge_fw: None,
                bridge_mac: d.bridge_mac.clone(),
            }
        })
        .collect()
}

/// Returns true if `s` looks like a local OS serial port path (e.g. `/dev/...` or `COM7`).
/// Uses ASCII byte checks so arbitrary UTF-8 hostnames cannot panic.
pub fn is_serial_port_path(s: &str) -> bool {
    let bytes = s.as_bytes();
    s.starts_with("/dev/")
        || (bytes.len() >= 4
            && bytes[..3].eq_ignore_ascii_case(b"COM")
            && bytes[3..].iter().all(|b| b.is_ascii_digit()))
}

/// Explicitly probes an ESP32-S3 bridge over USB CDC or Wi-Fi WebSocket using JSON-RPC `bridge.ping` only.
/// Sends ZERO bytes to the UPS UART1 interface.
pub fn probe_bridge_candidate(
    target: &str,
    active_devices: &[DiscoveredDevice],
    fallback_ws_host: Option<&str>,
) -> Result<DeviceCandidate, String> {
    use crate::serial::bridge_adapter::{
        is_bridge_fw_compatible, probe_serial_bridge, probe_ws_bridge, BRIDGE_DEFAULT_WS_PORT,
        MIN_DIAGNOSTICS_BRIDGE_FW,
    };

    let trimmed = target.trim();
    if trimmed.is_empty() {
        return Err("Enter a USB serial port (e.g. COM7 / /dev/ttyACM0) or Wi-Fi host/IP.".into());
    }

    let is_serial_path = is_serial_port_path(trimmed);

    let (port_name, status, kind) = if let Some(rest) = trimmed.strip_prefix("BRIDGE:WS:") {
        let (pn, st) = probe_ws_bridge(rest)
            .ok_or_else(|| format!("No UPSED ESP32 bridge responded at ws://{}", rest))?;
        (pn, st, "Wi-Fi WebSocket Bridge")
    } else if let Some(rest) = trimmed.strip_prefix("BRIDGE:") {
        if is_serial_port_path(rest) {
            let st = probe_serial_bridge(rest).ok_or_else(|| {
                format!("No UPSED ESP32 bridge responded on USB port '{}'", rest)
            })?;
            (format!("BRIDGE:{}", rest), st, "USB Serial Bridge")
        } else if rest.contains('.') || rest.contains(':') || rest == "upsed-bridge.local" {
            let (pn, st) = probe_ws_bridge(rest)
                .ok_or_else(|| format!("No UPSED ESP32 bridge responded at ws://{}", rest))?;
            (pn, st, "Wi-Fi WebSocket Bridge")
        } else {
            let st = probe_serial_bridge(rest).ok_or_else(|| {
                format!("No UPSED ESP32 bridge responded on USB port '{}'", rest)
            })?;
            (format!("BRIDGE:{}", rest), st, "USB Serial Bridge")
        }
    } else if is_serial_path {
        let st = probe_serial_bridge(trimmed).ok_or_else(|| {
            format!("No UPSED ESP32 bridge responded on USB port '{}'", trimmed)
        })?;
        (format!("BRIDGE:{}", trimmed), st, "USB Serial Bridge")
    } else {
        let addr = trimmed
            .trim_start_matches("ws://")
            .trim_end_matches('/');
        let host_with_port = if addr.contains(':') {
            addr.to_string()
        } else {
            format!("{}:{}", addr, BRIDGE_DEFAULT_WS_PORT)
        };
        let (pn, st) = probe_ws_bridge(&host_with_port)
            .or_else(|| {
                fallback_ws_host.and_then(|fb| {
                    if fb != addr {
                        probe_ws_bridge(fb)
                    } else {
                        None
                    }
                })
            })
            .ok_or_else(|| {
                format!("No UPSED ESP32 bridge responded at ws://{}", host_with_port)
            })?;
        (pn, st, "Wi-Fi WebSocket Bridge")
    };

    let active_match = active_devices.iter().find(|d| d.port_name == port_name);
    let compat = is_bridge_fw_compatible(&status.fw, MIN_DIAGNOSTICS_BRIDGE_FW);
    let mut match_reasons = vec![format!(
        "Verified UPSED Bridge v{} via JSON-RPC ping ({} baud)",
        status.fw,
        if status.ups_baud > 0 { status.ups_baud } else { 2400 }
    )];
    if !compat {
        match_reasons.push(format!(
            "Firmware update required for Diagnostics (>= v{})",
            MIN_DIAGNOSTICS_BRIDGE_FW
        ));
    }

    Ok(DeviceCandidate {
        candidate_id: format!("bridge:{}", port_name),
        transport: CandidateTransport::Esp32Bridge,
        port_name,
        display_label: format!("ESP32 UPSED Bridge ({})", kind),
        vid: None,
        pid: None,
        manufacturer: Some("UPSED".into()),
        product: Some(kind.into()),
        hid_usage_page: None,
        hid_usage: None,
        hid_interface: None,
        hid_path: None,
        serial_port_kind: None,
        confidence: IdentificationConfidence::Confirmed,
        is_likely_ups: true,
        match_reasons,
        is_actively_connected: active_match.is_some(),
        confirmed_protocol_id: active_match.map(|d| d.protocol_id.clone()),
        has_usb_serial: false,
        bridge_fw: Some(status.fw),
        bridge_mac: (!status.mac.trim().is_empty()).then_some(status.mac),
    })
}

/// Inventories all serial ports, USB HID interfaces, and active ESP32 bridges
/// strictly using OS metadata. Never transmits any bytes to hardware.
/// Returns an error if OS enumeration fails or times out so callers retain the previous snapshot.
pub fn list_diagnostic_candidates(
    active_devices: &[DiscoveredDevice],
) -> Result<Vec<DeviceCandidate>, String> {
    let mut candidates = Vec::new();
    candidates.extend(list_bridge_candidates(active_devices));
    candidates.extend(list_serial_candidates(active_devices)?);
    candidates.extend(list_hid_candidates(active_devices)?);

    // Deduplicate identical candidate_ids, preferring the highest-confidence entry.
    candidates.sort_by(|a, b| {
        a.confidence
            .cmp(&b.confidence)
            .then_with(|| a.display_label.cmp(&b.display_label))
            .then_with(|| a.candidate_id.cmp(&b.candidate_id))
    });

    let mut seen_ids = HashSet::new();
    candidates.retain(|c| seen_ids.insert(c.candidate_id.clone()));
    Ok(candidates)
}

/// Computes newly plugged (`added`) and unplugged (`removed`) candidate IDs
/// between two metadata-only inventory snapshots.
pub fn diff_inventory_snapshots(
    previous: &[DeviceCandidate],
    current: &[DeviceCandidate],
) -> InventoryDiff {
    let prev_ids: HashSet<&str> = previous.iter().map(|c| c.candidate_id.as_str()).collect();
    let curr_ids: HashSet<&str> = current.iter().map(|c| c.candidate_id.as_str()).collect();

    let mut added: Vec<String> = curr_ids
        .difference(&prev_ids)
        .map(|s| (*s).to_string())
        .collect();
    let mut removed: Vec<String> = prev_ids
        .difference(&curr_ids)
        .map(|s| (*s).to_string())
        .collect();
    added.sort();
    removed.sort();

    InventoryDiff { added, removed }
}
