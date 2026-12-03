CREATE TABLE IF NOT EXISTS memories (
    id TEXT PRIMARY KEY,
    author TEXT NOT NULL,
    message TEXT,
    media_key TEXT NOT NULL,
    poster_key TEXT,
    media_type TEXT NOT NULL,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    taken_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    email_hash TEXT,
    ip_hash TEXT
);

CREATE INDEX IF NOT EXISTS idx_memories_status_taken_at
    ON memories (status, taken_at);

CREATE INDEX IF NOT EXISTS idx_memories_created_at
    ON memories (created_at);

CREATE INDEX IF NOT EXISTS idx_memories_email_created
    ON memories (email_hash, created_at);
