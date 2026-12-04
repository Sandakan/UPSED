use rusqlite::{params, Result};

use super::types::UpsMetadata;
use super::Database;

impl Database {
    pub fn update_device_usb_uuid(
        &self,
        unique_id: &str,
        new_usb_uuid: &str,
        updated_at: &str,
    ) -> Result<()> {
        let conn = self.lock_writer();
        conn.execute(
            "UPDATE ups_metadata SET usb_uuid = ?1, updated_at = ?2 WHERE unique_id = ?3",
            params![new_usb_uuid, updated_at, unique_id],
        )?;
        Ok(())
    }

    pub fn get_ups_metadata(&self, unique_id: &str) -> Result<Option<UpsMetadata>> {
        let conn = self.lock_reader();
        let mut stmt = conn.prepare_cached(
            "SELECT unique_id, name, usb_uuid, bridge_mac, hardware_signature, rated_va, power_factor, rated_watts, battery_voltage, battery_capacity_ah, battery_chemistry, topology, poll_interval_secs, bridge_ws_host, last_port, is_primary, updated_at
             FROM ups_metadata WHERE unique_id = ?1",
        )?;

        let mut rows = stmt.query(params![unique_id])?;
        if let Some(row) = rows.next()? {
            Ok(Some(Self::map_ups_metadata_row(row)?))
        } else {
            Ok(None)
        }
    }

    pub fn resolve_ups_metadata(
        &self,
        unique_id: &str,
        bridge_mac: Option<&str>,
        usb_uuid: Option<&str>,
        hardware_sig: Option<&str>,
    ) -> Result<Option<UpsMetadata>> {
        if let Some(meta) = self.get_ups_metadata(unique_id)? {
            if (bridge_mac.is_some() && meta.bridge_mac.as_deref() != bridge_mac)
                || (usb_uuid.is_some() && meta.usb_uuid.as_deref() != usb_uuid)
                || (hardware_sig.is_some() && meta.hardware_signature.as_deref() != hardware_sig)
            {
                let _ = self.link_transport_to_profile(unique_id, bridge_mac, usb_uuid, hardware_sig);
            }
            return Ok(Some(meta));
        }

        let clean_mac =
            bridge_mac.map(|m| m.replace(|c: char| !c.is_alphanumeric(), "").to_uppercase());
        if let Some(mac) = clean_mac.as_deref() {
            let legacy_prefix = format!("BRIDGE-MAC-{}", mac);
            let conn = self.lock_writer();
            let mut stmt = conn.prepare_cached(
                "SELECT unique_id FROM ups_metadata WHERE unique_id LIKE ?1 || '%' LIMIT 1",
            )?;
            let legacy_id: Option<String> =
                stmt.query_row(params![legacy_prefix], |row| row.get(0)).ok();
            drop(stmt);

            if let Some(old_id) = legacy_id {
                let canonical_id = format!("BRIDGE-MAC-{}", mac);
                let now = chrono::Utc::now().to_rfc3339();
                tracing::info!(
                    "[DATABASE] Auto-migrating legacy profile '{}' -> canonical '{}'",
                    old_id,
                    canonical_id
                );
                let _ = conn.execute(
                    "UPDATE ups_metadata SET unique_id = ?1, bridge_mac = ?2, hardware_signature = COALESCE(?3, hardware_signature), updated_at = ?4 WHERE unique_id = ?5",
                    params![canonical_id, mac, hardware_sig, now, old_id],
                );
                drop(conn);
                return self.get_ups_metadata(&canonical_id);
            }
        }

        let conn = self.lock_reader();
        if let Some(mac) = clean_mac.as_deref() {
            let mut stmt = conn.prepare_cached(
                "SELECT unique_id FROM ups_metadata WHERE bridge_mac = ?1 LIMIT 1",
            )?;
            if let Ok(matched_id) = stmt.query_row(params![mac], |row| row.get::<_, String>(0)) {
                drop(stmt);
                drop(conn);
                return self.get_ups_metadata(&matched_id);
            }
        }

        if let Some(uuid) = usb_uuid {
            let mut stmt = conn.prepare_cached(
                "SELECT unique_id FROM ups_metadata WHERE usb_uuid = ?1 LIMIT 1",
            )?;
            if let Ok(matched_id) = stmt.query_row(params![uuid], |row| row.get::<_, String>(0)) {
                drop(stmt);
                drop(conn);
                return self.get_ups_metadata(&matched_id);
            }
        }

        Ok(None)
    }

    pub fn link_transport_to_profile(
        &self,
        unique_id: &str,
        bridge_mac: Option<&str>,
        usb_uuid: Option<&str>,
        hardware_sig: Option<&str>,
    ) -> Result<()> {
        let conn = self.lock_writer();
        let clean_mac =
            bridge_mac.map(|m| m.replace(|c: char| !c.is_alphanumeric(), "").to_uppercase());
        let now = chrono::Utc::now().to_rfc3339();
        conn.execute(
            "UPDATE ups_metadata SET
                bridge_mac = COALESCE(?1, bridge_mac),
                usb_uuid = COALESCE(?2, usb_uuid),
                hardware_signature = COALESCE(?3, hardware_signature),
                updated_at = ?4
             WHERE unique_id = ?5",
            params![clean_mac, usb_uuid, hardware_sig, now, unique_id],
        )?;
        Ok(())
    }

    pub fn get_disambiguation_candidates(&self, hardware_sig: &str) -> Result<Vec<UpsMetadata>> {
        let conn = self.lock_reader();
        let mut stmt = conn.prepare_cached(
            "SELECT unique_id, name, usb_uuid, bridge_mac, hardware_signature, rated_va, power_factor, rated_watts, battery_voltage, battery_capacity_ah, battery_chemistry, topology, poll_interval_secs, bridge_ws_host, last_port, is_primary, updated_at
             FROM ups_metadata WHERE hardware_signature = ?1 ORDER BY updated_at DESC",
        )?;
        let rows = stmt.query_map(params![hardware_sig], Self::map_ups_metadata_row)?;

        let mut list = Vec::new();
        for r in rows {
            list.push(r?);
        }
        Ok(list)
    }

    pub fn save_ups_metadata(&self, meta: &UpsMetadata) -> Result<()> {
        let conn = self.lock_writer();
        let mut stmt = conn.prepare_cached(
            "INSERT INTO ups_metadata (unique_id, name, usb_uuid, bridge_mac, hardware_signature, rated_va, power_factor, rated_watts, battery_voltage, battery_capacity_ah, battery_chemistry, topology, poll_interval_secs, bridge_ws_host, last_port, is_primary, updated_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)
             ON CONFLICT(unique_id) DO UPDATE SET
                name = excluded.name,
                usb_uuid = COALESCE(excluded.usb_uuid, ups_metadata.usb_uuid),
                bridge_mac = COALESCE(excluded.bridge_mac, ups_metadata.bridge_mac),
                hardware_signature = COALESCE(excluded.hardware_signature, ups_metadata.hardware_signature),
                rated_va = excluded.rated_va,
                power_factor = excluded.power_factor,
                rated_watts = excluded.rated_watts,
                battery_voltage = excluded.battery_voltage,
                battery_capacity_ah = excluded.battery_capacity_ah,
                battery_chemistry = excluded.battery_chemistry,
                topology = excluded.topology,
                poll_interval_secs = excluded.poll_interval_secs,
                bridge_ws_host = COALESCE(excluded.bridge_ws_host, ups_metadata.bridge_ws_host),
                last_port = COALESCE(excluded.last_port, ups_metadata.last_port),
                is_primary = excluded.is_primary,
                updated_at = excluded.updated_at",
        )?;
        stmt.execute(params![
            meta.unique_id,
            meta.name,
            meta.usb_uuid,
            meta.bridge_mac,
            meta.hardware_signature,
            meta.rated_va,
            meta.power_factor,
            meta.rated_watts,
            meta.battery_voltage,
            meta.battery_capacity_ah,
            meta.battery_chemistry,
            meta.topology,
            meta.poll_interval_secs as i64,
            meta.bridge_ws_host,
            meta.last_port,
            if meta.is_primary { 1 } else { 0 },
            meta.updated_at,
        ])?;
        Ok(())
    }

    pub fn list_all_ups_metadata(&self) -> Result<Vec<UpsMetadata>> {
        let conn = self.lock_reader();
        let mut stmt = conn.prepare_cached(
            "SELECT unique_id, name, usb_uuid, bridge_mac, hardware_signature, rated_va, power_factor, rated_watts, battery_voltage, battery_capacity_ah, battery_chemistry, topology, poll_interval_secs, bridge_ws_host, last_port, is_primary, updated_at
             FROM ups_metadata ORDER BY is_primary DESC, updated_at DESC",
        )?;

        let rows = stmt.query_map([], Self::map_ups_metadata_row)?;
        let mut results = Vec::new();
        for r in rows {
            results.push(r?);
        }
        Ok(results)
    }

    pub fn delete_ups_metadata(&self, unique_id: &str) -> Result<()> {
        let conn = self.lock_writer();
        conn.execute("DELETE FROM ups_metadata WHERE unique_id = ?1", params![unique_id])?;
        Ok(())
    }

    pub fn set_primary_ups(&self, unique_id: &str) -> Result<()> {
        let conn = self.lock_writer();
        let tx = conn.unchecked_transaction()?;
        tx.execute("UPDATE ups_metadata SET is_primary = 0", [])?;
        tx.execute(
            "UPDATE ups_metadata SET is_primary = 1 WHERE unique_id = ?1",
            params![unique_id],
        )?;
        tx.commit()?;
        Ok(())
    }

    fn map_ups_metadata_row(row: &rusqlite::Row) -> rusqlite::Result<UpsMetadata> {
        let is_primary_int: i64 = row.get(15)?;
        Ok(UpsMetadata {
            unique_id: row.get(0)?,
            name: row.get(1)?,
            usb_uuid: row.get(2)?,
            bridge_mac: row.get(3)?,
            hardware_signature: row.get(4)?,
            rated_va: row.get(5)?,
            power_factor: row.get(6)?,
            rated_watts: row.get(7)?,
            battery_voltage: row.get(8)?,
            battery_capacity_ah: row.get(9)?,
            battery_chemistry: row.get(10)?,
            topology: row.get(11)?,
            poll_interval_secs: row.get::<_, i64>(12)? as u64,
            bridge_ws_host: row.get(13)?,
            last_port: row.get(14)?,
            is_primary: is_primary_int != 0,
            updated_at: row.get(16)?,
        })
    }
}
