use rusqlite::{OptionalExtension, Result};
use std::path::PathBuf;

use super::types::{epoch_ms_to_rfc3339, DbStats};
use super::Database;

impl Database {
    pub fn vacuum_database(&self) -> Result<()> {
        let conn = self.lock_writer();
        conn.execute_batch(
            "
            VACUUM;
            PRAGMA optimize;
            PRAGMA wal_checkpoint(TRUNCATE);
            ",
        )?;
        Ok(())
    }

    /// Runs planner statistics optimization and truncates the WAL journal on graceful shutdown.
    pub fn shutdown_maintenance(&self) -> Result<()> {
        let conn = self.lock_writer();
        conn.execute_batch(
            "
            PRAGMA optimize;
            PRAGMA wal_checkpoint(TRUNCATE);
            ",
        )?;
        Ok(())
    }

    pub fn get_db_stats(&self) -> Result<DbStats> {
        let file_size_bytes = std::fs::metadata(&self.db_path)
            .map(|m| m.len())
            .unwrap_or(0);

        let wal_path = {
            let mut p = self.db_path.clone().into_os_string();
            p.push("-wal");
            PathBuf::from(p)
        };
        let wal_size_bytes = std::fs::metadata(&wal_path)
            .map(|m| m.len())
            .unwrap_or(0);

        let conn = self.lock_reader();
        let telemetry_count: u64 =
            conn.query_row("SELECT COUNT(*) FROM telemetry", [], |r| r.get(0))?;
        let events_count: u64 = conn.query_row("SELECT COUNT(*) FROM events", [], |r| r.get(0))?;
        let profiles_count: u64 =
            conn.query_row("SELECT COUNT(*) FROM ups_metadata", [], |r| r.get(0))?;
        let oldest_telemetry_ms: Option<i64> = conn
            .query_row("SELECT MIN(timestamp) FROM telemetry", [], |r| r.get(0))
            .optional()?
            .flatten();
        let newest_telemetry_ms: Option<i64> = conn
            .query_row("SELECT MAX(timestamp) FROM telemetry", [], |r| r.get(0))
            .optional()?
            .flatten();

        Ok(DbStats {
            file_size_bytes,
            wal_size_bytes,
            telemetry_count,
            events_count,
            profiles_count,
            oldest_telemetry: oldest_telemetry_ms.map(epoch_ms_to_rfc3339),
            newest_telemetry: newest_telemetry_ms.map(epoch_ms_to_rfc3339),
            db_path: self.db_path.to_string_lossy().to_string(),
        })
    }
}
