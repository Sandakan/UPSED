# UPSED ESP32-S3 Bridge — Firmware Changelog

All notable changes to the UPSED ESP32-S3 Hardware Bridge firmware are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [1.9.0] - 2026-12-26

### Added
- **Leased Diagnostics Mode (`MODE_DIAGNOSTICS`):** Added `bridge.enterDiagnostics`, `bridge.renewDiagnostics`, and `bridge.exitDiagnostics` JSON-RPC methods with a 15–120s auto-expiring lease and ephemeral session token (`diag_token`). While active, autonomous `Q1` polling, post-command settle bursts, `cmdCache`, and TuyaLink MQTT/interlock are paused, non-owning `ups.cmd` requests are rejected with `-32001`, and the RGB LED displays a cyan-white breathing wave.
- **Configurable & Probeable UPS UART1 Baud Rate:** Added `ups_baud` NVS persistence (`upsed-conf`, default `2400`, allowlisted `1200`–`115200`) and `bridge.setUpsBaud` supporting ephemeral diagnostics probing (auto-restored on exit/lease expiry) and persistent updates.

### Fixed
- **Megatec `I` / `F` Queries & `#`-Prefixed Replies:** Recognized `I` and `F` as read-only static identity queries in `cmd_cache.h` and accepted `#`-prefixed replies in `ups_uart.cpp` without triggering false `bridge.cmdExecuted` broadcasts or post-command `Q1` settle bursts.
- **Cached `(NAK` Error Misclassification:** Returned cached `(NAK` responses in `ups.cmd` as `{ "raw": "(NAK", "cached": true }` instead of JSON-RPC `-32000` timeout errors.
- **ESP-IDF 6 / mbedTLS 4 (`espressif32@9.0.0`) Build Compatibility:** Guarded renamed IEEE 802.11 Wi-Fi disconnect reason constants in `diag_log.h` with `ESP_IDF_VERSION` and switched `tuya_mqtt.h` HMAC-SHA256 signing to PSA Crypto (`psa_mac_compute`) when `MBEDTLS_VERSION_MAJOR >= 4`, preserving compatibility with older toolchains.

---

## [1.8.1] - 2026-12-06

### Fixed
- **WebSocket Zombie Client Lockout (`os error 10054`):** Enabled `WebSocketsServer` ping/pong heartbeats (15s interval, 5s timeout, 2 retries) so half-open/dead TCP connections are automatically freed instead of permanently exhausting client slots.
- **Stale/Same-IP Eviction & Graceful Rejection:** Increased `WEBSOCKETS_SERVER_CLIENT_MAX` to 9 (`BRIDGE_MAX_WS_CLIENTS + 1`), evicting stale (>45s idle) or same-IP zombie sessions when all 8 active slots are occupied, and sending a structured `bridge.rejected` JSON-RPC notification (`max_clients_reached`) on the 9th slot before disconnecting if all 8 active clients are busy.

---

## [1.8.0] - 2026-12-02

### Added
- **TuyaLink Quota-Saver Reporting:** Replaced the fixed 10-second cloud publish loop (~259k messages/month) with smart change-based reporting (`Eco`, `Balanced`, and `Live` profiles; defaults to `Eco` with a 15-minute idle heartbeat). This cuts Tuya Cloud free-tier usage by ~95–98% while still reporting power outages, battery switches, and faults immediately.
- **Saved Quota Settings & Live Counters:** Your selected reporting profile and heartbeat interval now persist across bridge reboots, and the bridge reports live daily/session message counts and last-publish status back to the UPSED desktop app.

---

## [1.7.1] - 2026-11-29

### Security
- **Physical `BOOT` Approval for All Wireless Updates:** Both HTTP and ArduinoOTA wireless update ports now stay closed until you approve an update with the physical `BOOT` button, and close automatically when the 90-second update window ends. Holding `BOOT` for 1 second also opens update mode manually.

### Fixed
- **Update Mode State Preservation:** Fixed incoming status polls accidentally cancelling an active or pending firmware update session.
- **30-Second `BOOT` Grace Period for CLI Uploads:** Uploading over Wi-Fi now automatically prompts for and waits up to 30 seconds for a `BOOT`-button press.

---

## [1.7.0] - 2026-11-28

### Security
- **Passwordless One-Time OTA Tokens:** Replaced the static compile-time OTA password with a random one-time token generated per update session and wiped immediately afterward. Wireless updates require pressing the physical `BOOT` button within 30 seconds; USB updates approve automatically.

### Changed
- **Modular Firmware Codebase:** Split the firmware into focused modules (state, UART, OTA, Wi-Fi, and RPC handling) for easier maintenance.
- **Zero-Secret Firmware Builds:** Removed the `.env` secret requirement so firmware compiles cleanly in public CI and local builds.

---

## [1.6.0] - 2026-10-31

### Added
- **Continuous Flight-Recorder Buffer:** Continuously records UPS telemetry in RAM whether the desktop app is connected or offline.
- **Automatic Memory Scaling:** Automatically adjusts history capacity based on available PSRAM: up to **32,768 records** (~45–91 hours) on 8 MB PSRAM ESP32-S3 boards, scaling down safely on smaller or non-PSRAM boards.
- **Non-Destructive Incremental Sync:** Desktop apps can query only missing records since a specific timestamp or sequence number without erasing history for other connected clients.

---

## [1.5.0] - 2026-10-28

### Added
- **Smart Bridge LED Modes:** Added **Night Mode** (scheduled dimming to 5%–30% or completely off overnight) and **Desktop Stealth Mode** (dimming or turning off the LED while the UPSED desktop app is actively monitoring).
- **Critical Alert Wakeup:** Power outages and inverter faults automatically override Night and Stealth modes at full brightness so critical alerts are never missed.

---

## [1.4.2] - 2026-10-27

### Fixed
- **Standalone TuyaLink Connection & Clock Sync:** Fixed an issue where repeated NTP clock resets prevented the bridge from syncing time and connecting to Tuya Cloud in standalone mode.

---

## [1.4.1] - 2026-10-25

### Added
- **Clearer OTA Update LED Feedback:** Added distinct LED patterns for wireless updates—blinking magenta while waiting/authenticating, pulsing magenta while streaming firmware, and solid green upon completion before rebooting—with automatic recovery on failed or cancelled updates.

---

## [1.4.0] - 2026-10-25

### Added
- **Self-Healing Tuya Cloud Connections:** Added smart exponential retry backoff (`3s` up to `30s`, with a `60s` cooldown on credential errors), clean socket resets, DNS pre-checks, and multi-server NTP time syncing.
- **Tuya Status LED Overlays:** Added subtle violet pulses while connecting, orange double-blinks on auth/connection errors, and brief mint flashes when telemetry is published.
- **On-Demand Reconnect & Live Status:** Added a **Reconnect Now** command and live retry/state reporting for the UPSED desktop app.

### Fixed
- **OTA Build & Secret Compatibility:** Ensured consistent OTA secret handling across local PlatformIO build environments so existing devices update smoothly.

---

## [1.3.0] - 2026-10-24

### Added
- **Autonomous Polling & Instant Responses:** Polls the UPS every 5 seconds in the background and serves cached responses to desktop clients in under 2 ms without serial bus contention.
- **Urgent Turbo Polling:** Automatically speeds up polling to every 2 seconds during power outages, low battery, battery tests, or faults.
- **Instant State Notifications & Force Refresh:** Broadcasts state changes immediately to connected apps, supports live hardware bypass on demand, and saves polling preferences to flash.

### Fixed
- **Full Status on Time Sync:** Time-sync responses now return and broadcast a complete bridge status snapshot.

---

## [1.2.0] - 2026-10-23

### Added
- **Multi-Client Support:** Allows up to 8 UPSED desktop instances to monitor the same UPS concurrently over Wi-Fi and USB without serial collisions.
- **Smart Command Cache & Real-World Clock:** Caches static and telemetry responses to reduce UPS UART traffic, and syncs real-world time via NTP and host timestamps to backfill early-boot logs and offline history.
- **Cross-Client Event Sync & Paginated History:** Broadcasts command executions to all connected clients and supports paginated, non-destructive offline history downloads.

---

## [1.0.2] - 2026-10-20

### Changed
- **Improved 2400-Baud Serial Reliability:** Increased the UPS serial read timeout (`1400 ms`) and standardized the inter-frame guard delay (`150 ms`) for slower UPS microcontrollers.

### Fixed
- **Cleaner Diagnostic Logs:** Suppressed routine single-retry recovery messages from filling the log buffer, logging warnings only when all retries fail.

---

## [1.0.1] - 2026-10-20

### Changed
- **Lower Wi-Fi Peak Power:** Capped Wi-Fi transmit power to `15 dBm` to prevent current spikes and brownouts during network association.

### Fixed
- **UART Buffer Crash & LED Timing:** Initialized the serial RX buffer before starting serial I/O, added a latch delay between dual onboard RGB LEDs, kept brownout protection active, and rendered the amber boot LED immediately on startup.

---

## [1.0.0] - 2026-10-18

### Added
- **Initial ESP32-S3 Bridge Firmware:** Dual-mode firmware supporting USB/Wi-Fi desktop proxy mode and standalone offline logging.
- **Offline PSRAM Ring Buffer:** Stores up to 8,192 telemetry records (~22.7 hours at 10s intervals) and replays them automatically when the desktop app reconnects.
- **Wireless OTA & LED Status Engine:** Added port 8080 leased firmware updates and multi-color WS2812 LED status feedback.
