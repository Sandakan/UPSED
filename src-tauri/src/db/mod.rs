mod events;
mod maintenance;
mod metadata;
mod schema;
mod settings;
mod telemetry;
pub mod types;

use rusqlite::{Connection, Result};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard};

pub use types::*;

pub struct Database {
    pub(crate) writer: Arc<Mutex<Connection>>,
    pub(crate) reader: Arc<Mutex<Connection>>,
    pub(crate) db_path: PathBuf,
}

impl Database {
    pub fn init<P: AsRef<Path>>(path: P) -> Result<Self> {
        let p = path.as_ref();
        let db_path = p.to_path_buf();
        let is_memory = p == Path::new(":memory:") || p.to_str() == Some(":memory:");

        let writer_conn = Connection::open(p)?;
        schema::apply_pragmas(&writer_conn)?;
        schema::init_schema(&writer_conn)?;

        let writer = Arc::new(Mutex::new(writer_conn));

        let reader = if is_memory {
            writer.clone()
        } else {
            let reader_conn = Connection::open(p)?;
            schema::apply_pragmas(&reader_conn)?;
            Arc::new(Mutex::new(reader_conn))
        };

        Ok(Self {
            writer,
            reader,
            db_path,
        })
    }

    pub(crate) fn lock_writer(&self) -> MutexGuard<'_, Connection> {
        self.writer.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub(crate) fn lock_reader(&self) -> MutexGuard<'_, Connection> {
        self.reader.lock().unwrap_or_else(|e| e.into_inner())
    }
}
