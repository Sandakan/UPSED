# UPSED Desktop Application — Changelog

All notable changes to the UPSED cross-platform desktop application are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

---

## [0.5.0] - 2026-12-25

### Added
- **Device Identification & Diagnostics Page:** Added a dedicated **Diagnostics** view in the sidebar (directly above **Settings**), plus quick links in `DeviceConnectModal` and **Settings → Device Identification & Diagnostics**.
- **Metadata-Only Inventory & Live Plug/Unplug Detection:** Lists OS serial/COM ports, USB HID interfaces, and active ESP32 bridges using strictly OS metadata (zero bytes transmitted), separating **Likely UPS Candidates** from collapsible **Other Devices** with live `+ Plugged In` / `- Unplugged` / `Replugged` indicators and a guided **Help Me Find My UPS (Unplug & Replug)** assistant.
- **Tiered Stage T1 Read-Only Analyzer & Megatec `I`/`F` Support:** Added strongly-typed `QueryUpsInfo` (`I`) and `QueryRatingMegatec` (`F`) commands and parsers, active transport lock reuse via `MultiPortManager::with_device_transport`, automatic `[2400, 9600]` serial baud detection, and manual baud-rate override retries.
- **Opt-In Manual Stage T2–T4 Command Test Bench:** Allows users on `Confirmed` (or warned `Ambiguous`) devices to test individual typed Stage T2, T3 (with read-back pre-fill & **Restore Previous Value**), and Stage T4 commands (behind explicit unloaded-UPS opt-in, checklist, `TypedConfirmModal`, and fresh verification) with quick-abort (`CT`/`CS`) buttons and inline physical observation logging.
- **Privacy-First Redaction Preview & User-Assisted Submission:** Generates Markdown and `upsed-diagnostics/v1` JSON reports with `QID` serial numbers, local port/USB/bridge paths, IPs, and live telemetry numeric values redacted by default, toggleable per-field redaction controls, explicit review consent, **Open Pre-filled GitHub Issue** (`.github/ISSUE_TEMPLATE/ups-diagnostics.yml`), **Send via Email**, **Copy MD**, and `.md`/`.json` export.
- **Frontend Component & Unit Test Suite:** Added Vitest + Testing Library (`npm test`) and integrated it into CI alongside `npm run build`.
- **History Visual Analytics Summary Metrics & Reference Lines:** Added compact inline per-series metrics (`Min`, `Avg`, `Max`, `Latest` above the chart; `Spread`, `Median`, `P95` below the legend) laid out side-by-side on desktop, dynamically synced to the zoomed window, with `?` hover/focus tooltips (including `Min`/`Max` timestamps) and toggleable dashed `Min`/`Avg`/`Max` reference lines (`Load %` / `Output W` single-series selector on Power).
- **ESP32-S3 Bridge Diagnostics Integration (`bridge-v1.9.0+`):** Added leased Diagnostics Mode (`MODE_DIAGNOSTICS` with 15–120s auto-expiring lease, `diag_token` isolation, paused autonomous `Q1`/cache/TuyaLink, and cyan-white LED state), configurable & probeable UART1 UPS baud rate (`1200`–`115200`, ephemeral probing + Stage T3 NVS flash save in Diagnostics and **IoT Bridge** settings), explicit **Find / Add ESP32 Bridge** USB/Wi-Fi probing (zero bytes to UPS UART), `0x303A` USB CDC detection, `force_refresh` diagnostics execution, bridge metadata in reports with MAC/SSID/IP scrubbing, and opt-in scrubbed bridge UART logs toggle.

### Changed
- **Support Contact Metadata:** Added `bugs.email` in `package.json` and exported `SUPPORT_EMAIL` / `DIAGNOSTICS_ISSUE_URL` from `src/lib/repo.ts`.
- **Full `en` & `fr` Localization:** Added the `diagnostics` translation namespace and updated `nav`, `modals`, `settings`, and `iot` locale files.

### Fixed
- **RS-232 Response Buffer Truncation:** Increased `PhysicalSerialPort::send_command` read buffer from 64 bytes to 256 bytes so full `QPIGS`, `QPIRI`, `QGS`, and `QMD` responses are not truncated over serial connections.
- **HID Live Enumeration Refresh:** Added `RefreshAndInspectApi` / `with_refreshed_hid_api` and refreshed the HID device list prior to `PortName` opens so newly plugged USB HID UPS devices are detected immediately.
- **Storage Usage Metrics With Mixed Timestamp Types:** Fixed `get_db_stats()` failing with `InvalidColumnType` when legacy `TEXT` timestamp rows exist alongside `INTEGER` epoch-ms rows in `telemetry`, and added an inline error banner in `StorageUsageCard` so query failures are never silently masked as zeros.

### Security
- **Backend Stage T4 Fresh-Verification Window:** Tracked `last_verified_at` separately from sliding session activity in `AuthManager` and added `CommandGate::check_fresh_verification` (≤60s) enforced by `run_diagnostic_stage_command`, alongside `USER_ACTION` SQLite audit logging.
- **Bridge Diagnostics Firmware Gate & Lease Isolation:** Enforced minimum bridge firmware `>= 1.9.0` for running Diagnostics over `Esp32Bridge`, isolated active diagnostics sessions with ephemeral tokens (`-32001` busy rejection for other clients), and required Stage T3 authentication in the desktop app before persisting bridge UART1 baud rates.

---

## [0.4.1] - 2026-12-06

### Added
- **Bridge Connection Rejection Feedback:** Added handling for structured `bridge.rejected` notifications and WebSocket close reasons, surfacing a clear toast notification and diagnostic log when the ESP32-S3 bridge rejects a connection (e.g., `max_clients_reached`).

### Changed
- **Two-Step App Update Flow:** Split app updates into **Download Update** followed by **Install & Restart** across the update banner, About modal, and Settings Updates card so downloading no longer exits the app immediately.
- **Status Bar Update Badges:** Clicking the **App Update** badge now opens the About modal directly, and clicking the **Bridge Update** or **Incompatible Firmware** badge navigates to **IoT → Firmware & OTA**.
- **Real-Time Wireless OTA Flash Progress:** Streamed bridge firmware uploads in 16 KB chunks so the progress bar and KB counter advance smoothly from 40% to 94% during flashing instead of stalling at 40% until reboot.

### Fixed
- **Graceful Bridge WebSocket Teardown:** Implemented `Drop` on `BridgeTransport` and clean WebSocket close frames in LAN/connection probes so desktop disconnects and resets no longer leave half-open zombie sockets on the bridge.
- **False Wake-Recovery Loop:** Fixed `monitor.rs` misclassifying slow blocking network retries and LAN sweeps (>14s) as an OS sleep wall-clock jump, stopping the infinite 18-second wake-recovery retry loop.
- **USB Bridge Prioritization & Detection:** Fixed `probe_serial_bridge` failing on non-JSON/boot serial lines and DTR/RTS reset, prioritized USB (`BRIDGE:COMx`) over Wi-Fi (`BRIDGE:WS:...`) during auto-reconnect, and added automatic promotion from Wi-Fi to USB when a bridge is plugged in (with automatic Wi-Fi fallback if unplugged).

---

## [0.4.0] - 2026-12-04

### Added
- **TuyaLink Quota-Saver Profiles:** Added **Eco**, **Balanced**, and **Live** reporting profiles in **IoT → Smart Home** with configurable idle heartbeat intervals (`30s`–`3600s`) and live daily/session publish counters—helping prevent Tuya Cloud free-tier quota exhaustion.
- **Dashboard Alert Chips:** Streamlined the dashboard hardware status area with concise, non-redundant alert chips for active warnings and faults.

### Changed
- **Organized Settings Experience:** Split Settings into dedicated, easier-to-navigate sections for notifications, polling intervals, security access, system startup, and UPS profiles, with improved translations and error messages.
- **Faster History & Smaller Database Footprint:** Upgraded the local database to store timestamps as numeric epochs, batch telemetry writes, and automatically drop a duplicate index while compacting leftover migration space on startup.
- **Thorough Compact DB:** Clicking **Compact DB** in Settings now also truncates the SQLite write-ahead log (`upsed.db-wal`) so disk usage drops immediately.

### Fixed
- **UI Layout Polish:** Cleaned up redundant scrollbars and overflow behavior across views for a smoother responsive layout.

---

## [0.3.2] - 2026-11-30

### Added
- **Application Updates Settings Card:** Added a dedicated updates card in Settings showing your installed version, last check time, signature verification status, an automatic update toggle, expandable release notes, download progress, and **Check for Updates** / **Update & Restart** buttons.
- **Header Update Pill & Periodic Checks:** Added 6-hour background update checks alongside the startup check, clearer update notifications, and a persistent **App Update** pill in the top bar to reopen dismissed update banners.

### Changed
- **Theme-Aware Update Banner & About Dialog:** Updated the update banner to match Light and Dark themes with an expandable **What's New** preview and progress bar, and improved error visibility in the About dialog.

### Fixed
- **Unified Multi-Platform Release Publishing:** Consolidated Windows, macOS, and Linux release builds into a single draft release with a complete auto-updater manifest.

---

## [0.3.1] - 2026-11-30

### Changed
- **Redesigned In-App Notifications:** Restyled toast notifications to match UPSED's flat card design across Light and Dark themes, with a subtle severity bar, tinted icon, status pill, action button, and a hover-pausable auto-dismiss progress bar.

### Fixed
- **Stale Bridge Update Pill:** Kept the top-bar **Bridge Update** pill in sync with the IoT view, automatically refreshing after firmware updates or connection switches and clearing when firmware info is unavailable.
- **Internal Code Cleanup:** Resolved a Rust static-analysis lint warning in multi-port transport management.

---

## [0.3.0] - 2026-11-28

### Added
- **Storage Usage & Maintenance Card:** Added a Storage Usage card in Settings showing disk space used by the database, WAL journal, and log files, along with record counts and date ranges. Includes quick buttons to open data/log folders, **Compact DB**, and auth-protected **Prune Telemetry** (`> 90d`, `> 30d`, `Clear All`) and **Clear Old Logs**.
- **Standalone Bridge Firmware Updates & Passwordless OTA:** Updated bridge update checks to discover independent `bridge-v*` firmware releases, and added support for physical `BOOT`-button and USB-approved wireless firmware updates without needing a static secret in `.env`.

### Changed
- **Separate Desktop & Bridge Release Streams:** Separated ESP32-S3 bridge firmware releases from desktop app releases so bridge updates never interfere with desktop auto-updates.

### Fixed
- **Settings Security Banner Username:** Fixed the authenticated username placeholder rendering literally as `{{username}}` in Settings.

---

## [0.2.0] - 2026-11-27

### Added
- **Signed In-App Auto-Updates:** Added built-in application auto-updates with cryptographic signature verification, a non-intrusive update banner with download progress, one-click **Update & Restart**, and **Check for Updates** in the About dialog.

### Changed
- **Reorganized Documentation:** Streamlined the main README and split detailed guides into dedicated docs for features, architecture/safety, auto-updates/signing, and testing.
- **Draft Releases for Review:** Updated the release pipeline to create a draft release for review before publishing.

---

## [0.1.7] - 2026-11-26

### Changed
- **Smoother Power Flow Animations:** Switched power flow diagram animations to GPU-composited transforms for lower CPU usage.
- **Release Checksums:** Added SHA-256 checksums for all desktop installers in release manifests.

### Fixed
- **Header vs. Dropdown Status Sync:** Fixed the top-bar UPS status pill and dropdown menu occasionally showing different connection states.
- **Animation Resume on Focus:** Ensured power flow animations resume immediately when the window regains focus instead of waiting for the next poll.
- **System Tray `0W` Load Tooltip:** Calculated estimated wattage from your UPS profile's rated capacity when the hardware reports `0W`.

---

## [0.1.6] - 2026-11-24

### Added
- **Verified Bridge Firmware Downloads:** Added SHA-256 integrity verification before flashing downloaded ESP32 bridge firmware updates.
- **Developer Debugging Presets:** Added VS Code launch and task configurations for Rust backend and WebView2 frontend debugging.

### Changed
- **Updated Repository Links:** Pointed in-app changelog and GitHub links to the `master` branch.

---

## [0.1.5] - 2026-11-24

### Added
- **Background OS Notifications:** Moved native OS Action Center notifications into the Rust backend so UPS alarms and state changes still notify you even when the window is closed to the system tray.
- **Top-Bar Scanning Indicator:** Added a pulsing **Scanning...** badge directly in the top-bar UPS selector while searching for devices.

### Changed
- **Zero-Footprint System Tray Mode:** Closing to the tray now unloads the UI completely (`0%` UI CPU/RAM usage) while keeping background UPS monitoring and the tray icon active; clicking the tray icon reopens the window on demand.
- **Dependency & Toolchain Upgrades:** Updated core frontend libraries (Vite, React tooling, Recharts, TanStack Query, Tailwind CSS) and Rust/Tauri dependencies.

### Fixed
- **Pause Animations When Hidden:** Automatically paused CSS and SVG animations when the window is minimized, hidden, or unfocused.
- **Windows Test Runner Linking:** Fixed a Windows DLL entry-point error when running the Rust test suite.
- **Keep WebSocket Alive on UPS Timeouts:** Prevented brief UPS serial timeouts from unnecessarily dropping and reconnecting the bridge WebSocket.
- **Reduced Port Scan Contention:** Skipped redundant WebSocket probes and LAN sweeps when an ESP32 bridge is already connected.

---

## [0.1.4] - 2026-11-09

### Added
- **Sleep & Wake Recovery:** Added automatic detection when your PC wakes from sleep, resetting stale connections and running a fast reconnection burst.
- **Automatic LAN Rediscovery:** If a bridge's IP address changes after wake or router renewal, UPSED now automatically scans the local subnet to reconnect.
- **Reconnecting Indicator:** Switched the top-bar status pill to an amber pulsing **Reconnecting...** badge when telemetry hasn't updated for over two poll intervals.

### Fixed
- **WebSocket Reconnection After Sleep:** Fixed an issue where a broken pre-sleep socket prevented reconnecting to the bridge's primary address before falling back to mDNS.
- **Zombie Socket Cleanup:** Immediately closed dead WebSocket handles when draining notifications.

---

## [0.1.3] - 2026-10-31

### Added
- **Incremental Offline Sync:** When reconnecting to an ESP32 bridge, UPSED now fetches only the telemetry records missed since your last saved timestamp.
- **Non-Destructive Multi-Device Sync:** Multiple UPSED desktop instances can now pull offline history from the same bridge without erasing records for other computers.
- **Bridge History Metadata:** Added sequence numbers and oldest/newest history timestamps to bridge status snapshots.

---

## [0.1.2] - 2026-10-28

### Added
- **Bridge LED Night & Stealth Modes:** Added support for scheduled overnight LED dimming/off hours and **Desktop Proxy Stealth Mode** (dimming or turning off the bridge LED while the desktop app is actively monitoring).
- **Critical Alert Wakeup:** Power outages and inverter faults automatically wake the bridge LED at full brightness unless disabled.
- **Protected Illumination Controls:** Added authenticated settings and quick-toggle controls for bridge LED modes with audit logging.

---

## [0.1.1] - 2026-10-27

### Added
- **Clearer Buffered Log Playback:** Added start and end markers in logs when replaying buffered ESP32 bridge events after reconnecting, making it easy to tell historical replay apart from live events.

---

## [0.1.0] - 2026-10-24

### Fixed

- **Clean Application Termination & Instant Shutdown:** Resolved an issue where quitting the application hung or failed to immediately exit on macOS due to the dedicated `upsed-hid-actor` OS thread blocking indefinitely on an open channel receiver. Implemented `HidActorCommand::Shutdown` and `shutdown_actor()` to close open device handles and terminate the actor loop on `RunEvent::ExitRequested`, followed by an immediate process exit on `RunEvent::Exit`.
- **macOS Ad-Hoc Bundle Code Signing:** Configured `"signingIdentity": "-"` and `"hardenedRuntime": false` in `tauri.conf.json` so `npm run tauri build` signs the bundle with ad-hoc certificates, correctly binding `Info.plist` entries and preventing macOS Sequoia TCC from silently denying Local Network permissions to GUI binaries. Added quarantine clearing and re-signing instructions to the project README.
- **Startup Bridge Connection Race Condition & Granular Socket Diagnostics:** Fixed a race condition in `connect_device_internal` where multiple concurrent startup threads simultaneously dispatched WebSocket handshakes to the ESP32 bridge on port 81 by wrapping connection attempts in a serialization mutex (`CONNECT_LOCK`). Added detailed diagnostic reporting to `connect_ws` exposing DNS resolution, TCP connect, and WebSocket handshake errors directly in app logs.
- **macOS Production App Local Network Bridge Discovery & mDNS Fallback:** Resolved issue where packaged macOS application bundles reported "no devices found" for Wi-Fi connected ESP32 Bridges. Configured macOS Local Network Privacy declarations (`NSLocalNetworkUsageDescription` and `NSBonjourServices`) in `Info.plist` to prevent macOS Sequoia from blocking local socket connections. Fixed a bug in `BridgeTransport::open` where the configured fallback IP was discarded when parsing `BRIDGE:WS:` ports, and enhanced `try_ws_rpc` to automatically attempt the fallback IP when `upsed-bridge.local` fails to resolve. Improved `scan_lan_for_bridge` connection timeout (300ms) across local subnets to reliably discover Wi-Fi ESP32 devices.
- **macOS Apple Silicon PAC Signature Crash on Device Detection:** Resolved production `EXC_BREAKPOINT (SIGTRAP)` breakpoint traps in `__CFCheckCFInfoPACSignature` during USB HID device enumeration. On Apple Silicon (ARM64e), `IOHIDManager` was corrupted when `hidapi::HidApi::new()` and device handles were created and accessed across concurrent Tokio runtime worker threads. Re-architected all USB HID device discovery, UUID resolution, report I/O, and handle lifetimes into a dedicated OS actor thread (`upsed-hid-actor`), completely isolating `IOKit` / `CFRunLoop` interactions to a single OS thread and eliminating `unsafe impl Send for HidTransport`. Added regression test `hid_006` verifying multithreaded concurrent HID scanning stability.

### Added

- **Hardware Bridge Permission Gate & Audit Logging:** Extended the security barrier to protect persistent ESP32 Hardware Bridge operations. Modifying Wi-Fi provisioning credentials, TuyaLink cloud settings, dual-mode failover endpoints, or wiping flash backlogs now requires active authenticated authorization (Stage T3 equivalent), while wireless OTA firmware flashing requires fresh OS native verification (Stage T4 equivalent). All persistent bridge modifications record the verified user into the SQLite audit trail and broadcast to the in-app event stream.
- **Direct OS Auth-on-Commit in IoT View:** Integrated `useAuth` into the IoT Bridge panel with an actionable security banner, lock icons on protected action buttons, and automatic direct OS verification prompts when saving configurations or confirming OTA flashing.
- **OS Native User Verification (Touch ID & Windows Hello):** Introduced platform-native biometric and PIN authentication for hardware safety gates (`LocalAuthentication` on macOS, `UserConsentVerifier` on Windows, and `pkexec` Polkit on Linux), eliminating manual username/password setup when OS-level user locks are present.
- **Hybrid Security Fallback:** Seamlessly preserves Argon2id password authentication with OS Keyring / SQLite storage for headless systems or Windows accounts lacking biometrics/PIN without redundant keyring prompts during normal biometric operation.
- **Granular Stage T4 Fresh Verification:** Stage T4 Power Control operations (delayed shutdown, auto-restore, inverter toggle) require a fresh OS Native Auth prompt alongside typed user confirmation before command dispatch.
- **Multi-Port Hardware Management:** Auto-discovery and concurrent polling across USB HID (`0665:5161`) and serial RS-232 COM ports with persistent device profile binding and UUID roaming.
- **4-Stage Safety Command Gate:** Enforced risk-tier access control (`T1ReadOnly`, `T2NonDestructive`, `T3ConfigWrite`, `T4PowerControl`) protected by Argon2id password authentication and OS native credentials (macOS Keychain, Windows Credential Manager, Linux Secret Service) with SQLite fallback.
- **Dual-Timer Background Monitor:** 400ms fast watch tick for non-blocking bridge notification drain & direct-serial targeted test completion probes; interval tick for SQLite WAL persistence and in-place chart smoothing.
- **Direct-Serial Bus Protection:** Skips direct serial and USB HID devices during the 400ms fast tick to prevent 2400-baud UART bus contention.
- **Real-Time Interactive Topology:** Single-line electrical power flow schematic diagram visualizing active grid, rectifier, inverter, and battery charging/discharging conduits with live battery self-test animation.
- **Hardware Alarm & Notification System:** Rising-edge transition detection engine dispatching glassmorphic in-app toasts (`react-hot-toast`) and OS Action Center notifications via `@tauri-apps/plugin-notification`.
- **ESP32 Bridge Integration:** Dedicated IoT panel supporting TCP/WebSocket telemetry, Wi-Fi provisioning, TuyaLink MQTT smart home integration, and wireless in-app OTA firmware flashing with live multi-stage visualizer.
- **Battery Health & Peukert Runtime Engine:** Automatic nominal voltage detection, state-of-charge calculation, and load-compensated runtime predictions across VRLA/SLA and LiFePO4 chemistries.
- **Opt-In OS Native Battery Bridge:** Virtual laptop battery emulation across Windows Tray, Linux UPower (`/dev/uhid`), and macOS `IOPMLib` (strictly opt-in by default).
- **In-App Release Notes & Markdown Changelog Viewer:** Multi-tab About dialog rendering formatted application and firmware changelogs live via `marked` with GitHub synchronization and resilient error recovery.
- **Tuya IoT Batch Import Excel (.xlsx) Generator:** Native spreadsheet workbook generation matching official Tuya developer specifications, with strict transfer codes (`rw`/`ro`), column formatting, and native OS Save Dialog integration via `rfd` and `@tauri-apps/plugin-opener`.
- **Tuya IoT Connection Reliability & Desktop Reconnect:** Granular real-time state machine tracking (`waiting_ntp`, `connecting`, `connected`, `retrying`, `auth_failed`) with smart exponential backoff (`3s -> 6s -> 12s -> 24s -> 30s`), dedicated 60s cooldown for auth rejections, and an on-demand "Reconnect Now" RPC control in the IoT panel.
- **Tuya Hardware LED Status Overlays:** Added WS2812 RGB LED status indication guide and firmware overlay support for Tuya connecting (periodic violet pulse), connection error / auth failure (periodic orange double-blink), and telemetry report delivery (brief 80ms mint tick).
- **Multi-Environment Local PlatformIO Build Detection:** Enhanced `find_local_bridge_firmware()` to discover binaries compiled across both `esp32-s3-devkitc-1` and `esp32-s3-ota` build targets, and enabled the local build option radio button in developer mode with intelligent build status indicators.
- **OTA Diagnostic Guide & Visual State Indicators:** Documented dual-stage OTA visual feedback in the IoT bridge status guide: Blinking Magenta (200ms cycle) for authentication and staged leases, and Pulsing Magenta (800ms wave) for active firmware streaming.
