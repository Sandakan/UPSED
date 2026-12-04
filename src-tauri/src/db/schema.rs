use rusqlite::{params, Connection, Result};

use super::types::rfc3339_to_epoch_ms;

const CURRENT_SCHEMA_VERSION: i32 = 3;

pub fn apply_pragmas(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "
        PRAGMA foreign_keys = ON;
        PRAGMA journal_mode = WAL;
        PRAGMA busy_timeout = 5000;
        PRAGMA synchronous = NORMAL;
        PRAGMA cache_size = -64000;
        PRAGMA mmap_size = 268435456;
        PRAGMA temp_store = MEMORY;
        PRAGMA wal_autocheckpoint = 1000;
        ",
    )?;
    Ok(())
}

pub fn init_schema(conn: &Connection) -> Result<()> {
    // Detect very old legacy schema that used port_name without foreign keys
    let needs_fresh_start = is_legacy_port_name_schema(conn);
    if needs_fresh_start {
        tracing::info!(
            "[DATABASE] Legacy schema detected (unlinked port_name). Resetting tables to relational ups_id schema."
        );
        conn.execute_batch(
            "
            PRAGMA foreign_keys = OFF;
            DROP TABLE IF EXISTS telemetry;
            DROP TABLE IF EXISTS events;
            DROP TABLE IF EXISTS ups_metadata;
            PRAGMA foreign_keys = ON;
            ",
        )?;
    }

    let user_version: i32 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
    let has_telemetry_table = table_exists(conn, "telemetry")?;

    if !has_telemetry_table {
        create_v2_schema(conn)?;
        conn.execute_batch(&format!("PRAGMA user_version = {};", CURRENT_SCHEMA_VERSION))?;
        return Ok(());
    }

    if user_version < 2 {
        migrate_v1_to_v2(conn)?;
    }

    if user_version < CURRENT_SCHEMA_VERSION {
        migrate_v2_to_v3(conn)?;
    }

    Ok(())
}

fn is_legacy_port_name_schema(conn: &Connection) -> bool {
    for table in ["telemetry", "events"] {
        if let Ok(cols) = get_table_columns(conn, table) {
            if !cols.is_empty()
                && (cols.contains(&"port_name".to_string())
                    || !cols.contains(&"ups_id".to_string()))
            {
                return true;
            }
        }
    }
    false
}

fn table_exists(conn: &Connection, table_name: &str) -> Result<bool> {
    let exists: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1)",
        params![table_name],
        |r| r.get(0),
    )?;
    Ok(exists)
}

fn get_table_columns(conn: &Connection, table_name: &str) -> Result<Vec<String>> {
    let mut stmt = conn.prepare(&format!("PRAGMA table_info({})", table_name))?;
    let rows = stmt.query_map([], |row| row.get::<_, String>(1))?;
    let mut cols = Vec::new();
    for r in rows {
        cols.push(r?);
    }
    Ok(cols)
}

fn create_v2_schema(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS ups_metadata (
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

        CREATE TABLE IF NOT EXISTS telemetry (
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

        CREATE TABLE IF NOT EXISTS events (
            id INTEGER PRIMARY KEY,
            timestamp INTEGER NOT NULL,
            ups_id TEXT,
            event_type TEXT NOT NULL,
            severity TEXT NOT NULL DEFAULT 'info',
            message TEXT NOT NULL,
            acknowledged INTEGER NOT NULL DEFAULT 0,
            FOREIGN KEY (ups_id) REFERENCES ups_metadata(unique_id) ON DELETE CASCADE ON UPDATE CASCADE
        );

        CREATE TABLE IF NOT EXISTS auth_credentials (
            username TEXT PRIMARY KEY,
            password_hash TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
        ",
    )?;
    create_v2_indexes(conn)
}

fn create_v2_indexes(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        "
        CREATE INDEX IF NOT EXISTS idx_telemetry_time ON telemetry(timestamp ASC);
        CREATE INDEX IF NOT EXISTS idx_telemetry_ups_id ON telemetry(ups_id, id DESC);
        CREATE INDEX IF NOT EXISTS idx_events_ack ON events(acknowledged);
        CREATE INDEX IF NOT EXISTS idx_events_ups_id ON events(ups_id, id DESC);
        CREATE INDEX IF NOT EXISTS idx_events_ups_time ON events(ups_id, timestamp DESC);
        CREATE INDEX IF NOT EXISTS idx_ups_metadata_bridge_mac ON ups_metadata(bridge_mac);
        CREATE INDEX IF NOT EXISTS idx_ups_metadata_usb_uuid ON ups_metadata(usb_uuid);
        CREATE INDEX IF NOT EXISTS idx_ups_metadata_hw_sig ON ups_metadata(hardware_signature);
        ",
    )?;
    Ok(())
}

fn ensure_ups_metadata_columns(conn: &Connection) -> Result<()> {
    let cols = get_table_columns(conn, "ups_metadata")?;
    if !cols.iter().any(|c| c == "poll_interval_secs") {
        conn.execute(
            "ALTER TABLE ups_metadata ADD COLUMN poll_interval_secs INTEGER NOT NULL DEFAULT 10",
            [],
        )?;
    }
    if !cols.iter().any(|c| c == "bridge_ws_host") {
        conn.execute("ALTER TABLE ups_metadata ADD COLUMN bridge_ws_host TEXT", [])?;
    }
    if !cols.iter().any(|c| c == "last_port") {
        conn.execute("ALTER TABLE ups_metadata ADD COLUMN last_port TEXT", [])?;
    }
    if !cols.iter().any(|c| c == "is_primary") {
        conn.execute(
            "ALTER TABLE ups_metadata ADD COLUMN is_primary INTEGER NOT NULL DEFAULT 0",
            [],
        )?;
    }
    Ok(())
}

fn migrate_v1_to_v2(conn: &Connection) -> Result<()> {
    tracing::info!("[DATABASE] Migrating SQLite schema from v1 (TEXT timestamps) to v2 (INTEGER epoch ms)...");
    conn.execute_batch("PRAGMA foreign_keys = OFF;")?;

    let migration_result = (|| -> Result<()> {
        let tx = conn.unchecked_transaction()?;

        tx.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS auth_credentials (
                username TEXT PRIMARY KEY,
                password_hash TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            ",
        )?;

        if table_exists(&tx, "ups_metadata")? {
            ensure_ups_metadata_columns(&tx)?;
        }

        // Rebuild telemetry with INTEGER timestamp, ON UPDATE CASCADE, and UNIQUE(ups_id, timestamp)
        tx.execute_batch(
            "
            DROP TABLE IF EXISTS telemetry_v2;
            CREATE TABLE telemetry_v2 (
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
            ",
        )?;

        {
            let mut select_stmt = tx.prepare(
                "SELECT id, timestamp, ups_id, grid_voltage, output_voltage, grid_frequency, output_frequency, load_pct, output_watts, battery_voltage, temperature_c FROM telemetry ORDER BY id ASC",
            )?;
            let mut insert_stmt = tx.prepare(
                "INSERT OR IGNORE INTO telemetry_v2 (id, timestamp, ups_id, grid_voltage, output_voltage, grid_frequency, output_frequency, load_pct, output_watts, battery_voltage, temperature_c)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
            )?;

            let mut rows = select_stmt.query([])?;
            while let Some(row) = rows.next()? {
                let id: i64 = row.get(0)?;
                let ts_val = row.get_ref(1)?;
                let ts_ms = match ts_val {
                    rusqlite::types::ValueRef::Integer(ms) => ms,
                    rusqlite::types::ValueRef::Text(bytes) => {
                        let s = std::str::from_utf8(bytes).unwrap_or("");
                        rfc3339_to_epoch_ms(s)
                    }
                    _ => chrono::Utc::now().timestamp_millis(),
                };
                let ups_id: String = row.get(2)?;
                let grid_v: Option<f64> = row.get(3)?;
                let out_v: Option<f64> = row.get(4)?;
                let grid_f: Option<f64> = row.get(5)?;
                let out_f: Option<f64> = row.get(6)?;
                let load_pct: Option<i64> = row.get(7)?;
                let out_w: Option<i64> = row.get(8)?;
                let batt_v: Option<f64> = row.get(9)?;
                let temp_c: Option<i64> = row.get(10)?;

                insert_stmt.execute(params![
                    id, ts_ms, ups_id, grid_v, out_v, grid_f, out_f, load_pct, out_w, batt_v, temp_c
                ])?;
            }
        }

        tx.execute_batch(
            "
            DROP TABLE telemetry;
            ALTER TABLE telemetry_v2 RENAME TO telemetry;
            ",
        )?;

        // Rebuild events with INTEGER timestamp and ON UPDATE CASCADE
        if table_exists(&tx, "events")? {
            tx.execute_batch(
                "
                DROP TABLE IF EXISTS events_v2;
                CREATE TABLE events_v2 (
                    id INTEGER PRIMARY KEY,
                    timestamp INTEGER NOT NULL,
                    ups_id TEXT,
                    event_type TEXT NOT NULL,
                    severity TEXT NOT NULL DEFAULT 'info',
                    message TEXT NOT NULL,
                    acknowledged INTEGER NOT NULL DEFAULT 0,
                    FOREIGN KEY (ups_id) REFERENCES ups_metadata(unique_id) ON DELETE CASCADE ON UPDATE CASCADE
                );
                ",
            )?;

            {
                let mut select_stmt = tx.prepare(
                    "SELECT id, timestamp, ups_id, event_type, severity, message, acknowledged FROM events ORDER BY id ASC",
                )?;
                let mut insert_stmt = tx.prepare(
                    "INSERT INTO events_v2 (id, timestamp, ups_id, event_type, severity, message, acknowledged)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                )?;

                let mut rows = select_stmt.query([])?;
                while let Some(row) = rows.next()? {
                    let id: i64 = row.get(0)?;
                    let ts_val = row.get_ref(1)?;
                    let ts_ms = match ts_val {
                        rusqlite::types::ValueRef::Integer(ms) => ms,
                        rusqlite::types::ValueRef::Text(bytes) => {
                            let s = std::str::from_utf8(bytes).unwrap_or("");
                            rfc3339_to_epoch_ms(s)
                        }
                        _ => chrono::Utc::now().timestamp_millis(),
                    };
                    let ups_id: Option<String> = row.get(2)?;
                    let event_type: String = row.get(3)?;
                    let severity: Option<String> = row.get(4)?;
                    let message: String = row.get(5)?;
                    let acknowledged: Option<i64> = row.get(6)?;

                    insert_stmt.execute(params![
                        id,
                        ts_ms,
                        ups_id,
                        event_type,
                        severity.unwrap_or_else(|| "info".to_string()),
                        message,
                        acknowledged.unwrap_or(0)
                    ])?;
                }
            }

            tx.execute_batch(
                "
                DROP TABLE events;
                ALTER TABLE events_v2 RENAME TO events;
                ",
            )?;
        }

        create_v2_indexes(&tx)?;
        tx.execute_batch("PRAGMA user_version = 2;")?;
        tx.commit()?;
        Ok(())
    })();

    let _ = conn.execute_batch("PRAGMA foreign_keys = ON;");
    migration_result?;
    tracing::info!("[DATABASE] Schema migration to v2 complete.");
    Ok(())
}

/// Drops the redundant `idx_telemetry_ups_time` index (already covered by `UNIQUE(ups_id, timestamp)`),
/// reclaims freelist pages via `VACUUM`, and truncates any accumulated WAL file.
fn migrate_v2_to_v3(conn: &Connection) -> Result<()> {
    tracing::info!("[DATABASE] Migrating SQLite schema to v3 (dropping duplicate telemetry index and compacting)...");
    conn.execute_batch(
        "
        DROP INDEX IF EXISTS idx_telemetry_ups_time;
        PRAGMA user_version = 3;
        VACUUM;
        PRAGMA optimize;
        PRAGMA wal_checkpoint(TRUNCATE);
        ",
    )?;
    tracing::info!("[DATABASE] Schema migration to v3 complete.");
    Ok(())
}
