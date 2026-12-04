use rusqlite::{params, Result};

use super::types::AutoPruneConfig;
use super::Database;

impl Database {
    pub fn get_setting(&self, key: &str) -> Result<Option<String>> {
        let conn = self.lock_reader();
        let mut stmt = conn.prepare_cached("SELECT value FROM settings WHERE key = ?1")?;
        let mut rows = stmt.query(params![key])?;
        if let Some(row) = rows.next()? {
            Ok(Some(row.get(0)?))
        } else {
            Ok(None)
        }
    }

    pub fn set_setting(&self, key: &str, value: &str) -> Result<()> {
        let conn = self.lock_writer();
        let mut stmt = conn.prepare_cached(
            "INSERT INTO settings (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        )?;
        stmt.execute(params![key, value])?;
        Ok(())
    }

    pub fn get_auto_prune_config(&self) -> Result<AutoPruneConfig> {
        let enabled = self
            .get_setting("auto_prune_enabled")?
            .map(|v| v == "true")
            .unwrap_or(false);
        let retention_days = self
            .get_setting("auto_prune_retention_days")?
            .and_then(|v| v.parse::<u32>().ok())
            .filter(|&d| d > 0)
            .unwrap_or(90);
        Ok(AutoPruneConfig {
            enabled,
            retention_days,
        })
    }

    pub fn set_auto_prune_config(&self, cfg: &AutoPruneConfig) -> Result<()> {
        let retention_days = cfg.retention_days.max(1);
        let conn = self.lock_writer();
        let tx = conn.unchecked_transaction()?;
        {
            let mut stmt = tx.prepare_cached(
                "INSERT INTO settings (key, value) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            )?;
            stmt.execute(params![
                "auto_prune_enabled",
                if cfg.enabled { "true" } else { "false" }
            ])?;
            stmt.execute(params![
                "auto_prune_retention_days",
                retention_days.to_string()
            ])?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn get_auth_credentials(&self) -> Result<Option<crate::auth::CredentialRecord>> {
        let conn = self.lock_reader();
        let mut stmt =
            conn.prepare_cached("SELECT username, password_hash FROM auth_credentials LIMIT 1")?;
        let mut rows = stmt.query([])?;
        if let Some(row) = rows.next()? {
            Ok(Some(crate::auth::CredentialRecord {
                username: row.get(0)?,
                password_hash: row.get(1)?,
            }))
        } else {
            Ok(None)
        }
    }

    pub fn set_auth_credentials(&self, username: &str, password_hash: &str) -> Result<()> {
        let conn = self.lock_writer();
        let now = chrono::Utc::now().to_rfc3339();
        let tx = conn.unchecked_transaction()?;
        tx.execute("DELETE FROM auth_credentials", [])?;
        tx.execute(
            "INSERT INTO auth_credentials (username, password_hash, updated_at) VALUES (?1, ?2, ?3)",
            params![username, password_hash, now],
        )?;
        tx.commit()?;
        Ok(())
    }

    pub fn delete_auth_credentials(&self) -> Result<()> {
        let conn = self.lock_writer();
        conn.execute("DELETE FROM auth_credentials", [])?;
        Ok(())
    }
}
