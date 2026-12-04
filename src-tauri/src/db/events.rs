use rusqlite::{params, Result};

use super::types::{epoch_ms_to_rfc3339, rfc3339_to_epoch_ms, EventLogRecord};
use super::Database;

impl Database {
    pub fn insert_event(&self, record: &EventLogRecord) -> Result<()> {
        let conn = self.lock_writer();
        let ts_ms = rfc3339_to_epoch_ms(&record.timestamp);
        let mut stmt = conn.prepare_cached(
            "INSERT INTO events (timestamp, ups_id, event_type, severity, message, acknowledged)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        )?;
        stmt.execute(params![
            ts_ms,
            record.ups_id,
            record.event_type,
            record.severity,
            record.message,
            if record.acknowledged { 1 } else { 0 },
        ])?;
        Ok(())
    }

    pub fn query_recent_events(
        &self,
        ups_id: Option<&str>,
        include_system: bool,
        limit: u32,
    ) -> Result<Vec<EventLogRecord>> {
        let conn = self.lock_reader();
        let list = match (ups_id, include_system) {
            (Some(id), true) => {
                let mut stmt = conn.prepare_cached(
                    "SELECT id, timestamp, ups_id, event_type, COALESCE(severity, 'info'), message, COALESCE(acknowledged, 0)
                     FROM events WHERE ups_id = ?1 OR ups_id IS NULL ORDER BY id DESC LIMIT ?2",
                )?;
                let rows = stmt
                    .query_map(params![id, limit], Self::map_event_row)?
                    .collect::<Result<Vec<_>, _>>()?;
                rows
            }
            (Some(id), false) => {
                let mut stmt = conn.prepare_cached(
                    "SELECT id, timestamp, ups_id, event_type, COALESCE(severity, 'info'), message, COALESCE(acknowledged, 0)
                     FROM events WHERE ups_id = ?1 ORDER BY id DESC LIMIT ?2",
                )?;
                let rows = stmt
                    .query_map(params![id, limit], Self::map_event_row)?
                    .collect::<Result<Vec<_>, _>>()?;
                rows
            }
            (None, _) => {
                let mut stmt = conn.prepare_cached(
                    "SELECT id, timestamp, ups_id, event_type, COALESCE(severity, 'info'), message, COALESCE(acknowledged, 0)
                     FROM events ORDER BY id DESC LIMIT ?1",
                )?;
                let rows = stmt
                    .query_map(params![limit], Self::map_event_row)?
                    .collect::<Result<Vec<_>, _>>()?;
                rows
            }
        };
        Ok(list)
    }

    fn map_event_row(row: &rusqlite::Row) -> rusqlite::Result<EventLogRecord> {
        let ts_ms: i64 = row.get(1)?;
        let ack_int: i64 = row.get(6)?;
        Ok(EventLogRecord {
            id: Some(row.get(0)?),
            timestamp: epoch_ms_to_rfc3339(ts_ms),
            ups_id: row.get(2)?,
            event_type: row.get(3)?,
            severity: row.get(4)?,
            message: row.get(5)?,
            acknowledged: ack_int != 0,
        })
    }

    pub fn clear_events(&self, ups_id: Option<&str>) -> Result<()> {
        let conn = self.lock_writer();
        if let Some(id) = ups_id {
            conn.execute("DELETE FROM events WHERE ups_id = ?1", params![id])?;
        } else {
            conn.execute("DELETE FROM events", [])?;
        }
        Ok(())
    }

    pub fn acknowledge_event(&self, event_id: i64) -> Result<()> {
        let conn = self.lock_writer();
        let mut stmt = conn.prepare_cached("UPDATE events SET acknowledged = 1 WHERE id = ?1")?;
        stmt.execute(params![event_id])?;
        Ok(())
    }

    pub fn acknowledge_all_events(&self, ups_id: Option<&str>) -> Result<usize> {
        let conn = self.lock_writer();
        let rows = if let Some(id) = ups_id {
            conn.execute(
                "UPDATE events SET acknowledged = 1 WHERE (ups_id = ?1 OR ups_id IS NULL) AND acknowledged = 0",
                params![id],
            )?
        } else {
            conn.execute("UPDATE events SET acknowledged = 1 WHERE acknowledged = 0", [])?
        };
        Ok(rows)
    }
}
