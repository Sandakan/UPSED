use rusqlite::{params, Result};

use super::types::{epoch_ms_to_rfc3339, rfc3339_to_epoch_ms, TelemetryRecord};
use super::Database;

impl Database {
    pub fn insert_telemetry(&self, record: &TelemetryRecord) -> Result<()> {
        let conn = self.lock_writer();
        let ts_ms = rfc3339_to_epoch_ms(&record.timestamp);
        let mut stmt = conn.prepare_cached(
            "INSERT OR IGNORE INTO telemetry (timestamp, ups_id, grid_voltage, output_voltage, grid_frequency, output_frequency, load_pct, output_watts, battery_voltage, temperature_c)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        )?;
        stmt.execute(params![
            ts_ms,
            record.ups_id,
            record.grid_voltage,
            record.output_voltage,
            record.grid_frequency,
            record.output_frequency,
            record.load_pct,
            record.output_watts,
            record.battery_voltage,
            record.temperature_c,
        ])?;
        Ok(())
    }

    pub fn insert_telemetry_if_not_exists(&self, record: &TelemetryRecord) -> Result<bool> {
        let conn = self.lock_writer();
        let ts_ms = rfc3339_to_epoch_ms(&record.timestamp);
        let mut stmt = conn.prepare_cached(
            "INSERT OR IGNORE INTO telemetry (timestamp, ups_id, grid_voltage, output_voltage, grid_frequency, output_frequency, load_pct, output_watts, battery_voltage, temperature_c)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        )?;
        let changed = stmt.execute(params![
            ts_ms,
            record.ups_id,
            record.grid_voltage,
            record.output_voltage,
            record.grid_frequency,
            record.output_frequency,
            record.load_pct,
            record.output_watts,
            record.battery_voltage,
            record.temperature_c,
        ])?;
        Ok(changed > 0)
    }

    /// Inserts a batch of telemetry records in a single SQLite transaction, ignoring duplicates.
    pub fn insert_telemetry_batch(&self, records: &[TelemetryRecord]) -> Result<usize> {
        if records.is_empty() {
            return Ok(0);
        }
        let conn = self.lock_writer();
        let tx = conn.unchecked_transaction()?;
        let mut inserted = 0usize;
        {
            let mut stmt = tx.prepare_cached(
                "INSERT OR IGNORE INTO telemetry (timestamp, ups_id, grid_voltage, output_voltage, grid_frequency, output_frequency, load_pct, output_watts, battery_voltage, temperature_c)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
            )?;
            for record in records {
                let ts_ms = rfc3339_to_epoch_ms(&record.timestamp);
                inserted += stmt.execute(params![
                    ts_ms,
                    record.ups_id,
                    record.grid_voltage,
                    record.output_voltage,
                    record.grid_frequency,
                    record.output_frequency,
                    record.load_pct,
                    record.output_watts,
                    record.battery_voltage,
                    record.temperature_c,
                ])?;
            }
        }
        tx.commit()?;
        Ok(inserted)
    }

    pub fn get_latest_telemetry_timestamp(&self, ups_id: &str) -> Result<Option<i64>> {
        let conn = self.lock_reader();
        let mut stmt = conn.prepare_cached(
            "SELECT timestamp FROM telemetry WHERE ups_id = ?1 ORDER BY timestamp DESC LIMIT 1",
        )?;
        let mut rows = stmt.query(params![ups_id])?;
        if let Some(row) = rows.next()? {
            let ts_ms: i64 = row.get(0)?;
            return Ok(Some(ts_ms / 1000));
        }
        Ok(None)
    }

    pub fn query_recent_telemetry(
        &self,
        ups_id: &str,
        limit: u32,
    ) -> Result<Vec<TelemetryRecord>> {
        let conn = self.lock_reader();
        let mut stmt = conn.prepare_cached(
            "SELECT id, timestamp, ups_id, grid_voltage, output_voltage, COALESCE(grid_frequency, 50.0), COALESCE(output_frequency, 50.0), load_pct, COALESCE(output_watts, 0), battery_voltage, temperature_c
             FROM telemetry WHERE ups_id = ?1 ORDER BY id DESC LIMIT ?2",
        )?;

        let rows = stmt.query_map(params![ups_id, limit], Self::map_telemetry_row)?;
        let mut results = Vec::new();
        for r in rows {
            results.push(r?);
        }
        results.reverse(); // chronological order
        Ok(results)
    }

    pub fn query_telemetry_range(
        &self,
        ups_id: &str,
        start_time: &str,
        end_time: &str,
        max_points: Option<u32>,
    ) -> Result<Vec<TelemetryRecord>> {
        let conn = self.lock_reader();
        let start_ms = rfc3339_to_epoch_ms(start_time);
        let end_ms = rfc3339_to_epoch_ms(end_time);

        let max_p: Option<i64> = match max_points {
            Some(0) => None,
            Some(limit) => Some(limit.max(100) as i64),
            None => Some(5000),
        };

        let bucket_ms = max_p
            .filter(|_| end_ms > start_ms)
            .map(|limit| (end_ms - start_ms) / limit)
            .unwrap_or(0);

        let mut results = Vec::new();

        if bucket_ms > 1000 {
            let mut stmt = conn.prepare_cached(
                "SELECT MIN(id), (timestamp / ?4) * ?4 AS bucket_ts, ups_id,
                        AVG(grid_voltage), AVG(output_voltage),
                        AVG(COALESCE(grid_frequency, 50.0)), AVG(COALESCE(output_frequency, 50.0)),
                        CAST(ROUND(AVG(load_pct)) AS INTEGER), CAST(ROUND(AVG(COALESCE(output_watts, 0))) AS INTEGER),
                        AVG(battery_voltage), CAST(ROUND(AVG(temperature_c)) AS INTEGER)
                 FROM telemetry
                 WHERE ups_id = ?1 AND timestamp >= ?2 AND timestamp <= ?3
                 GROUP BY timestamp / ?4
                 ORDER BY bucket_ts ASC",
            )?;
            let rows = stmt.query_map(
                params![ups_id, start_ms, end_ms, bucket_ms],
                Self::map_telemetry_row,
            )?;
            for r in rows {
                results.push(r?);
            }
        } else {
            let mut stmt = conn.prepare_cached(
                "SELECT id, timestamp, ups_id, grid_voltage, output_voltage, COALESCE(grid_frequency, 50.0), COALESCE(output_frequency, 50.0), load_pct, COALESCE(output_watts, 0), battery_voltage, temperature_c
                 FROM telemetry
                 WHERE ups_id = ?1 AND timestamp >= ?2 AND timestamp <= ?3
                 ORDER BY timestamp ASC",
            )?;
            let rows = stmt.query_map(params![ups_id, start_ms, end_ms], Self::map_telemetry_row)?;
            for r in rows {
                results.push(r?);
            }
        }

        Ok(results)
    }

    pub fn prune_telemetry(&self, older_than_days: u32, ups_id: Option<&str>) -> Result<usize> {
        let cutoff_ms =
            (chrono::Utc::now() - chrono::Duration::days(older_than_days as i64)).timestamp_millis();
        let conn = self.lock_writer();
        let count = if let Some(id) = ups_id {
            let mut stmt =
                conn.prepare_cached("DELETE FROM telemetry WHERE ups_id = ?1 AND timestamp < ?2")?;
            stmt.execute(params![id, cutoff_ms])?
        } else {
            let mut stmt = conn.prepare_cached("DELETE FROM telemetry WHERE timestamp < ?1")?;
            stmt.execute(params![cutoff_ms])?
        };
        Ok(count)
    }

    pub fn clear_telemetry(&self, ups_id: Option<&str>) -> Result<usize> {
        let conn = self.lock_writer();
        let count = if let Some(id) = ups_id {
            conn.execute("DELETE FROM telemetry WHERE ups_id = ?1", params![id])?
        } else {
            conn.execute("DELETE FROM telemetry", [])?
        };
        Ok(count)
    }

    fn map_telemetry_row(row: &rusqlite::Row) -> rusqlite::Result<TelemetryRecord> {
        let ts_ms: i64 = row.get(1)?;
        Ok(TelemetryRecord {
            id: Some(row.get(0)?),
            timestamp: epoch_ms_to_rfc3339(ts_ms),
            ups_id: row.get(2)?,
            grid_voltage: row.get(3)?,
            output_voltage: row.get(4)?,
            grid_frequency: row.get(5)?,
            output_frequency: row.get(6)?,
            load_pct: row.get(7)?,
            output_watts: row.get(8)?,
            battery_voltage: row.get(9)?,
            temperature_c: row.get(10)?,
        })
    }
}
