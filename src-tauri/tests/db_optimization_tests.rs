use rusqlite::Connection;
use upsed_lib::db::{AppSettings, AutoPruneConfig, Database, TelemetryRecord, UpsMetadata};

fn sample_metadata(unique_id: &str, name: &str) -> UpsMetadata {
    UpsMetadata {
        unique_id: unique_id.to_string(),
        name: name.to_string(),
        usb_uuid: None,
        bridge_mac: None,
        hardware_signature: Some("SIG-1000".to_string()),
        rated_va: 1000,
        power_factor: 0.8,
        rated_watts: 800,
        battery_voltage: 24,
        battery_capacity_ah: 9.0,
        battery_chemistry: "VRLA_SLA".to_string(),
        topology: "Online".to_string(),
        poll_interval_secs: 10,
        bridge_ws_host: None,
        last_port: Some("COM3".to_string()),
        is_primary: false,
        updated_at: "2026-12-03T10:00:00+00:00".to_string(),
    }
}

fn sample_telemetry(ups_id: &str, timestamp: &str, grid_v: f32, load_pct: u32) -> TelemetryRecord {
    TelemetryRecord {
        id: None,
        timestamp: timestamp.to_string(),
        ups_id: ups_id.to_string(),
        grid_voltage: grid_v,
        output_voltage: 230.0,
        grid_frequency: 50.0,
        output_frequency: 50.0,
        load_pct,
        output_watts: load_pct * 8,
        battery_voltage: 27.2,
        temperature_c: 32,
    }
}

#[test]
fn test_v1_to_v2_migration_dedup_and_on_update_cascade() {
    let temp_dir = std::env::temp_dir();
    let db_path = temp_dir.join(format!("upsed_v1_mig_{}.db", std::process::id()));
    let _ = std::fs::remove_file(&db_path);

    // Create a v1 database manually with TEXT timestamps and duplicate telemetry rows
    {
        let conn = Connection::open(&db_path).unwrap();
        conn.execute_batch(
            "
            CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE TABLE ups_metadata (
                unique_id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                usb_uuid TEXT,
                bridge_mac TEXT,
                hardware_signature TEXT,
                rated_va INTEGER NOT NULL DEFAULT 1000,
                power_factor REAL NOT NULL DEFAULT 0.8,
                rated_watts INTEGER NOT NULL DEFAULT 800,
                battery_voltage INTEGER NOT NULL DEFAULT 24,
                battery_capacity_ah REAL NOT NULL DEFAULT 9.0,
                battery_chemistry TEXT NOT NULL DEFAULT 'VRLA_SLA',
                topology TEXT NOT NULL DEFAULT 'Online',
                updated_at TEXT NOT NULL
            );
            CREATE TABLE telemetry (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TEXT NOT NULL,
                ups_id TEXT NOT NULL,
                grid_voltage REAL,
                output_voltage REAL,
                grid_frequency REAL DEFAULT 50.0,
                output_frequency REAL DEFAULT 50.0,
                load_pct INTEGER,
                output_watts INTEGER DEFAULT 0,
                battery_voltage REAL,
                temperature_c INTEGER,
                FOREIGN KEY (ups_id) REFERENCES ups_metadata(unique_id) ON DELETE CASCADE
            );
            CREATE TABLE events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TEXT NOT NULL,
                ups_id TEXT,
                event_type TEXT NOT NULL,
                severity TEXT NOT NULL DEFAULT 'info',
                message TEXT NOT NULL,
                acknowledged INTEGER NOT NULL DEFAULT 0,
                FOREIGN KEY (ups_id) REFERENCES ups_metadata(unique_id) ON DELETE CASCADE
            );
            INSERT INTO ups_metadata (unique_id, name, updated_at) VALUES ('BRIDGE-MAC-AABBCCDDEEFF-old', 'Legacy UPS', '2026-12-03T00:00:00Z');
            INSERT INTO telemetry (timestamp, ups_id, grid_voltage, output_voltage, load_pct, battery_voltage, temperature_c)
                VALUES ('2026-12-03T01:00:00+00:00', 'BRIDGE-MAC-AABBCCDDEEFF-old', 230.0, 230.0, 20, 27.0, 30);
            INSERT INTO telemetry (timestamp, ups_id, grid_voltage, output_voltage, load_pct, battery_voltage, temperature_c)
                VALUES ('2026-12-03T01:00:00Z', 'BRIDGE-MAC-AABBCCDDEEFF-old', 231.0, 230.0, 25, 27.0, 30);
            INSERT INTO events (timestamp, ups_id, event_type, severity, message, acknowledged)
                VALUES ('2026-12-03T01:00:00+00:00', 'BRIDGE-MAC-AABBCCDDEEFF-old', 'TEST_EVENT', 'info', 'Legacy event', 0);
            ",
        )
        .unwrap();
    }

    // Open with Database::init -> triggers v1 -> v2 migration
    let db = Database::init(&db_path).unwrap();
    let stats = db.get_db_stats().unwrap();
    // Duplicate timestamp (same instant in +00:00 and Z) should be deduplicated to 1 row
    assert_eq!(stats.telemetry_count, 1);
    assert_eq!(stats.events_count, 1);
    assert!(stats.oldest_telemetry.is_some());

    // Trigger resolve_ups_metadata auto-migration of legacy BRIDGE-MAC-* ID -> should cascade to telemetry & events
    let resolved = db
        .resolve_ups_metadata(
            "BRIDGE-MAC-AABBCCDDEEFF",
            Some("AA:BB:CC:DD:EE:FF"),
            None,
            None,
        )
        .unwrap();
    assert!(resolved.is_some());
    assert_eq!(resolved.unwrap().unique_id, "BRIDGE-MAC-AABBCCDDEEFF");

    let tel = db
        .query_recent_telemetry("BRIDGE-MAC-AABBCCDDEEFF", 10)
        .unwrap();
    assert_eq!(tel.len(), 1);
    assert_eq!(tel[0].ups_id, "BRIDGE-MAC-AABBCCDDEEFF");

    let evs = db
        .query_recent_events(Some("BRIDGE-MAC-AABBCCDDEEFF"), false, 10)
        .unwrap();
    assert_eq!(evs.len(), 1);
    assert_eq!(evs[0].ups_id.as_deref(), Some("BRIDGE-MAC-AABBCCDDEEFF"));

    drop(db);
    let _ = std::fs::remove_file(&db_path);
    let _ = std::fs::remove_file(format!("{}-wal", db_path.display()));
    let _ = std::fs::remove_file(format!("{}-shm", db_path.display()));
}

#[test]
fn test_batch_insert_and_range_bucketing() {
    let db = Database::init(":memory:").unwrap();
    db.save_ups_metadata(&sample_metadata("ups-1", "Main UPS"))
        .unwrap();

    // Insert 200 records spaced 60s apart (total span = 12,000s = 200 minutes)
    let base = chrono::DateTime::parse_from_rfc3339("2026-12-03T00:00:00Z")
        .unwrap()
        .with_timezone(&chrono::Utc);
    let mut batch = Vec::new();
    for i in 0..200 {
        let ts = (base + chrono::Duration::seconds(i * 60)).to_rfc3339();
        batch.push(sample_telemetry("ups-1", &ts, 220.0 + (i % 10) as f32, 20));
    }

    let inserted = db.insert_telemetry_batch(&batch).unwrap();
    assert_eq!(inserted, 200);

    // Re-inserting the same batch should ignore all duplicates
    let inserted_dup = db.insert_telemetry_batch(&batch).unwrap();
    assert_eq!(inserted_dup, 0);

    let start = base.to_rfc3339();
    let end = (base + chrono::Duration::seconds(200 * 60)).to_rfc3339();

    // max_points = Some(0) disables downsampling and returns all 200 raw points
    let raw = db
        .query_telemetry_range("ups-1", &start, &end, Some(0))
        .unwrap();
    assert_eq!(raw.len(), 200);

    // max_points = Some(100) over 12,000s => bucket_ms = 120_000ms (2 min) => ~100 averaged buckets
    let bucketed = db
        .query_telemetry_range("ups-1", &start, &end, Some(100))
        .unwrap();
    assert!(
        bucketed.len() > 50 && bucketed.len() <= 105,
        "Expected ~100 bucketed points, got {}",
        bucketed.len()
    );

    let stats = db.get_db_stats().unwrap();
    assert_eq!(stats.telemetry_count, 200);
    assert!(stats.oldest_telemetry.is_some());
    assert!(stats.newest_telemetry.is_some());
}

#[test]
fn test_atomicity_settings_and_maintenance() {
    let db = Database::init(":memory:").unwrap();

    // Default AppSettings preserves expected defaults
    assert_eq!(AppSettings::default().poll_interval_secs, 10);

    // Default auto-prune config is disabled with 90-day retention
    let default_prune = db.get_auto_prune_config().unwrap();
    assert_eq!(
        default_prune,
        AutoPruneConfig {
            enabled: false,
            retention_days: 90
        }
    );

    db.set_auto_prune_config(&AutoPruneConfig {
        enabled: true,
        retention_days: 30,
    })
    .unwrap();
    assert_eq!(
        db.get_auto_prune_config().unwrap(),
        AutoPruneConfig {
            enabled: true,
            retention_days: 30
        }
    );

    // set_primary_ups atomically switches primary
    db.save_ups_metadata(&sample_metadata("ups-a", "UPS A"))
        .unwrap();
    db.save_ups_metadata(&sample_metadata("ups-b", "UPS B"))
        .unwrap();
    db.set_primary_ups("ups-a").unwrap();
    assert!(db.get_ups_metadata("ups-a").unwrap().unwrap().is_primary);
    assert!(!db.get_ups_metadata("ups-b").unwrap().unwrap().is_primary);

    db.set_primary_ups("ups-b").unwrap();
    assert!(!db.get_ups_metadata("ups-a").unwrap().unwrap().is_primary);
    assert!(db.get_ups_metadata("ups-b").unwrap().unwrap().is_primary);

    // set_auth_credentials atomically replaces credentials
    db.set_auth_credentials("admin", "hash1").unwrap();
    db.set_auth_credentials("admin2", "hash2").unwrap();
    let creds = db.get_auth_credentials().unwrap().unwrap();
    assert_eq!(creds.username, "admin2");
    assert_eq!(creds.password_hash, "hash2");

    // shutdown_maintenance succeeds cleanly
    db.shutdown_maintenance().unwrap();
}

#[test]
fn test_v2_to_v3_drops_duplicate_index_and_truncates_wal() {
    let temp_dir = std::env::temp_dir();
    let db_path = temp_dir.join(format!("upsed_v2_mig_{}.db", std::process::id()));
    let _ = std::fs::remove_file(&db_path);
    let _ = std::fs::remove_file(db_path.with_extension("db-wal"));
    let _ = std::fs::remove_file(db_path.with_extension("db-shm"));

    // Simulate a v2 database with the redundant idx_telemetry_ups_time index and a non-empty WAL
    {
        let conn = Connection::open(&db_path).unwrap();
        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE TABLE auth_credentials (username TEXT PRIMARY KEY, password_hash TEXT NOT NULL, updated_at TEXT NOT NULL);
            CREATE TABLE ups_metadata (
                unique_id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                usb_uuid TEXT,
                bridge_mac TEXT,
                hardware_signature TEXT,
                rated_va INTEGER NOT NULL DEFAULT 1000,
                power_factor REAL NOT NULL DEFAULT 0.8,
                rated_watts INTEGER NOT NULL DEFAULT 800,
                battery_voltage INTEGER NOT NULL DEFAULT 24,
                battery_capacity_ah REAL NOT NULL DEFAULT 9.0,
                battery_chemistry TEXT NOT NULL DEFAULT 'VRLA_SLA',
                topology TEXT NOT NULL DEFAULT 'Online',
                poll_interval_secs INTEGER NOT NULL DEFAULT 10,
                bridge_ws_host TEXT,
                last_port TEXT,
                is_primary INTEGER NOT NULL DEFAULT 0,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE telemetry (
                id INTEGER PRIMARY KEY,
                timestamp INTEGER NOT NULL,
                ups_id TEXT NOT NULL,
                grid_voltage REAL,
                output_voltage REAL,
                grid_frequency REAL DEFAULT 50.0,
                output_frequency REAL DEFAULT 50.0,
                load_pct INTEGER,
                output_watts INTEGER DEFAULT 0,
                battery_voltage REAL,
                temperature_c INTEGER,
                FOREIGN KEY (ups_id) REFERENCES ups_metadata(unique_id) ON DELETE CASCADE ON UPDATE CASCADE,
                UNIQUE(ups_id, timestamp)
            );
            CREATE TABLE events (
                id INTEGER PRIMARY KEY,
                timestamp INTEGER NOT NULL,
                ups_id TEXT,
                event_type TEXT NOT NULL,
                severity TEXT NOT NULL DEFAULT 'info',
                message TEXT NOT NULL,
                acknowledged INTEGER NOT NULL DEFAULT 0,
                FOREIGN KEY (ups_id) REFERENCES ups_metadata(unique_id) ON DELETE CASCADE ON UPDATE CASCADE
            );
            CREATE UNIQUE INDEX idx_telemetry_ups_time ON telemetry(ups_id, timestamp ASC);
            PRAGMA user_version = 2;
            ",
        )
        .unwrap();
    }

    let db = Database::init(&db_path).unwrap();

    // Verify idx_telemetry_ups_time was dropped and user_version bumped to 3
    {
        let conn = Connection::open(&db_path).unwrap();
        let version: i32 = conn.query_row("PRAGMA user_version", [], |r| r.get(0)).unwrap();
        assert_eq!(version, 3);

        let dup_exists: bool = conn
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'index' AND name = 'idx_telemetry_ups_time')",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(!dup_exists, "redundant idx_telemetry_ups_time should be dropped");
    }

    // Insert a record (creates WAL activity), then verify vacuum_database truncates the WAL to 0 bytes
    db.save_ups_metadata(&sample_metadata("ups-1", "UPS 1")).unwrap();
    let rec = sample_telemetry("ups-1", "2026-12-04T10:00:00+00:00", 230.0, 25);
    assert!(db.insert_telemetry_if_not_exists(&rec).unwrap());
    // Uniqueness via UNIQUE(ups_id, timestamp) must still be enforced without idx_telemetry_ups_time
    assert!(!db.insert_telemetry_if_not_exists(&rec).unwrap());

    db.vacuum_database().unwrap();
    let stats = db.get_db_stats().unwrap();
    assert_eq!(stats.wal_size_bytes, 0, "vacuum_database should truncate the WAL file");

    drop(db);
    let _ = std::fs::remove_file(&db_path);
    let _ = std::fs::remove_file(db_path.with_extension("db-wal"));
    let _ = std::fs::remove_file(db_path.with_extension("db-shm"));
}
