---
name: upsed-release
description: >-
  End-to-end release checklist, pre-release verification commands, version/changelog
  sync, git tagging, and GitHub Draft publishing workflow for both UPSED Desktop App
  (v*) and ESP32-S3 Bridge Firmware (bridge-v*) releases. Use when preparing, verifying,
  or publishing a release or generating release commands.
---

# UPSED Release Runbook

UPSED maintains **two independent release streams** on GitHub, each triggered by its own tag prefix and CI workflow:

| Stream | Tag Pattern | CI Workflow | Version Source of Truth | Changelog |
| :--- | :--- | :--- | :--- | :--- |
| **Desktop App** | `vX.Y.Z` | `.github/workflows/release.yml` | `package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json` | `CHANGELOG.md` |
| **Bridge Firmware** | `bridge-vX.Y.Z` | `.github/workflows/release-bridge.yml` | `upsed-bridge/include/config.h` (`BRIDGE_FIRMWARE_VER`) | `upsed-bridge/CHANGELOG.md` |

> [!IMPORTANT]
> **Agent Autonomy Boundary:** Always run all local verification checks and update versions/changelogs first, then **print** the exact `git add`, `git commit`, `git tag`, and `git push` commands for the user to run. Never push to a remote or publish a release without explicit user approval.

---

## 1. Pre-Release Checklist: Desktop App (`vX.Y.Z`)

### Step 1.1 — Sync Version Manifests
Ensure exact `X.Y.Z` SemVer parity across all three manifests:
1. `package.json` → `"version": "X.Y.Z"`
2. `src-tauri/Cargo.toml` → `version = "X.Y.Z"`
3. `src-tauri/tauri.conf.json` → `"version": "X.Y.Z"`

### Step 1.2 — Update Root Changelog
Update `CHANGELOG.md` following [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/):
- Move items from `## [Unreleased]` into `## [X.Y.Z] - YYYY-MM-DD` (using `### Added`, `### Changed`, `### Fixed`, `### Security` as appropriate), leaving an empty `## [Unreleased]` section at the top if used.
- Update any comparison links at the bottom of `CHANGELOG.md` if present.

### Step 1.3 — Run All Verification Gates
Run these checks in order before generating release commands:

```powershell
# 1. Rust mock integration & unit test suite (all tests must pass, 0 failures)
cargo test --manifest-path src-tauri/Cargo.toml

# 2. Rust static analysis & lints (0 warnings allowed)
cargo clippy --manifest-path src-tauri/Cargo.toml --tests -- -D warnings

# 3. Frontend TypeScript typecheck & Vite production bundle
npm run build
```

> [!NOTE]
> - **If `upsed.exe` is currently running on Windows**, `cargo test` may fail with `os error 5 (Access is denied)` when linking `target/debug/upsed.exe`. Either close UPSED first, or run `cargo check --lib --tests --manifest-path src-tauri/Cargo.toml` and `cargo test --lib --manifest-path src-tauri/Cargo.toml` (plus `cargo test --tests --manifest-path src-tauri/Cargo.toml` if no binary lock conflicts) and note the scope.
> - **If running in an agent sandbox where `node`/`npm`/`tsc` are not on `PATH`**, explicitly tell the user to run `npm run build` (and/or `npx tsc --noEmit`) in their local terminal before tagging.

---

## 2. Pre-Release Checklist: ESP32-S3 Bridge Firmware (`bridge-vX.Y.Z`)

### Step 2.1 — Bump Firmware Version
Update `upsed-bridge/include/config.h`:
```c
#define BRIDGE_FIRMWARE_VER "X.Y.Z"
```
CI (`release-bridge.yml`) strictly enforces that the pushed tag `bridge-vX.Y.Z` matches `BRIDGE_FIRMWARE_VER` in `config.h`; a mismatch will fail the workflow.

### Step 2.2 — Update Firmware Changelog
Add a `## [X.Y.Z] - YYYY-MM-DD` entry to `upsed-bridge/CHANGELOG.md` following Keep a Changelog conventions.

### Step 2.3 — Compile & Verify Firmware Artifact
```powershell
# Preferred (uses PlatformIO via project wrapper)
npm run bridge:build

# Direct PlatformIO CLI (e.g. if npm is unavailable; on Windows use BypassSandbox if needed)
pio run --project-dir upsed-bridge
# Fallback Windows path if pio is not on PATH:
& "$env:USERPROFILE\.platformio\penv\Scripts\pio.exe" run --project-dir upsed-bridge
```

If `upsed-bridge/pre_ota.py` was modified, also verify Python syntax:
```powershell
python -m py_compile upsed-bridge/pre_ota.py
```

---

## 3. Git Hygiene & Release Commands

Before printing commands, verify the working tree and tag availability:

```powershell
# Confirm only intended release/feature files are modified and no secrets (.env) are staged
git status

# Confirm the target tag does not already exist
git tag -l "vX.Y.Z"          # for Desktop App
git tag -l "bridge-vX.Y.Z"   # for Bridge Firmware
```

Once all checks pass, present the exact commands for the user to run:

### Desktop App Release Commands
```bash
git add -A
git commit -m "chore(release): prepare UPSED vX.Y.Z"
git tag -a vX.Y.Z -m "UPSED vX.Y.Z"
git push origin master --follow-tags
```

### Bridge Firmware Release Commands
```bash
git add -A
git commit -m "chore(bridge): release ESP32-S3 bridge firmware vX.Y.Z"
git tag -a bridge-vX.Y.Z -m "Bridge Firmware vX.Y.Z"
git push origin master --follow-tags
```

*(Adjust the commit message using Conventional Commits to accurately reflect the release changes if releasing directly alongside a feature/fix commit.)*

---

## 4. Post-Push CI & GitHub Draft Publishing

Both release workflows create **Draft** GitHub Releases so artifacts can be reviewed before going live:

- **Desktop App (`vX.Y.Z`)**:
  - `.github/workflows/release.yml` runs `.github/workflows/test.yml`, builds Windows/Linux/macOS installers, signs updater bundles (`TAURI_SIGNING_PRIVATE_KEY`), and uploads `latest.json` + `.sig` files to a Draft release.
  - **Publishing:** In GitHub Releases (or via `gh release edit vX.Y.Z --draft=false --latest`), publish the release and keep it marked as **Latest** so the desktop auto-updater resolves `releases/latest/download/latest.json`.

- **Bridge Firmware (`bridge-vX.Y.Z`)**:
  - `.github/workflows/release-bridge.yml` builds `upsed-bridge-firmware.bin`, generates `bridge-manifest.json` (with `sha256`, `size`, `version`, `board`), and creates a Draft release.
  - **CRITICAL WARNING when publishing:** Leave **"Set as the latest release"** **UNCHECKED** on GitHub! If a `bridge-v*` release is marked as Latest, `releases/latest/download/latest.json` will 404 and break desktop app auto-updates.
  - Optional GitHub CLI publish command for Bridge Firmware:
    ```bash
    gh release edit bridge-vX.Y.Z --draft=false --latest=false
    ```
