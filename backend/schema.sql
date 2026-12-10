-- Bhajan Sankara — Complete PostgreSQL Schema
-- Auto-executed on FastAPI startup

CREATE TABLE IF NOT EXISTS requests (
    id SERIAL PRIMARY KEY,
    request_code VARCHAR(24) UNIQUE NOT NULL,
    requester_name TEXT NOT NULL,
    requester_email TEXT NOT NULL,
    phone VARCHAR(30) DEFAULT '',
    concept_title TEXT NOT NULL,
    slot_date DATE NOT NULL,
    slot_time TIME NOT NULL,
    venue TEXT NOT NULL,
    notes TEXT DEFAULT '',
    admin_note TEXT DEFAULT '',
    status VARCHAR(30) NOT NULL DEFAULT 'pending', -- pending | approved | confirmed | rejected
    payment_unlocked BOOLEAN NOT NULL DEFAULT FALSE,
    payment_mode VARCHAR(50),
    payment_ref TEXT DEFAULT '',
    paid BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    approved_at TIMESTAMP
);

CREATE TABLE IF NOT EXISTS calendar_slots (
    id SERIAL PRIMARY KEY,
    slot_date DATE NOT NULL,
    slot_time TIME NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'available', -- available | pending | confirmed
    request_id INT REFERENCES requests(id) ON DELETE SET NULL,
    updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
    UNIQUE (slot_date, slot_time)
);

CREATE TABLE IF NOT EXISTS approval_email_logs (
    id SERIAL PRIMARY KEY,
    request_id INT REFERENCES requests(id) ON DELETE CASCADE,
    recipient_email TEXT NOT NULL,
    subject TEXT NOT NULL,
    admin_note TEXT DEFAULT '',
    smtp_status VARCHAR(50) NOT NULL,
    error_detail TEXT DEFAULT '',
    sent_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS events (
    id SERIAL PRIMARY KEY,
    title TEXT NOT NULL,
    event_date_label TEXT NOT NULL,
    venue TEXT NOT NULL,
    program TEXT,
    notes TEXT,
    source_request_id INT REFERENCES requests(id) ON DELETE SET NULL,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS gallery (
    id SERIAL PRIMARY KEY,
    title TEXT NOT NULL,
    category VARCHAR(50) DEFAULT 'Studio Recording',
    location TEXT NOT NULL,
    date_label TEXT,
    songs TEXT,
    description TEXT,
    image_url TEXT,
    video_url TEXT,
    media_type VARCHAR(20) NOT NULL DEFAULT 'photo',
    is_visible BOOLEAN NOT NULL DEFAULT TRUE,
    is_featured BOOLEAN NOT NULL DEFAULT FALSE,
    display_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS gallery_media (
    id SERIAL PRIMARY KEY,
    gallery_id INT UNIQUE REFERENCES gallery(id) ON DELETE CASCADE,
    mime_type VARCHAR(100) NOT NULL,
    file_name TEXT NOT NULL,
    file_size BIGINT NOT NULL,
    file_path TEXT DEFAULT '',
    data BYTEA NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS lyrics (
    id SERIAL PRIMARY KEY,
    title TEXT NOT NULL,
    language VARCHAR(30) NOT NULL,
    metadata TEXT,
    lyrics_text TEXT NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS seva_ledger (
    id SERIAL PRIMARY KEY,
    seva_code VARCHAR(24) UNIQUE NOT NULL,
    category TEXT NOT NULL,
    amount NUMERIC(10, 2) NOT NULL,
    donor_name TEXT NOT NULL,
    donor_email TEXT DEFAULT '',
    phone VARCHAR(25) NOT NULL,
    sankalpam TEXT,
    upi_txn_id VARCHAR(100) NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS email_outbox (
    id SERIAL PRIMARY KEY,
    reference_id TEXT NOT NULL,
    recipient_email TEXT NOT NULL,
    recipient_name TEXT NOT NULL DEFAULT '',
    subject TEXT NOT NULL,
    html_body TEXT NOT NULL,
    email_type VARCHAR(40) NOT NULL DEFAULT 'approval',
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    attempts INT NOT NULL DEFAULT 0,
    last_error TEXT DEFAULT '',
    provider_used VARCHAR(40) DEFAULT '',
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    sent_at TIMESTAMP NULL
);

CREATE INDEX IF NOT EXISTS idx_email_outbox_status_attempts
    ON email_outbox (status, attempts);
