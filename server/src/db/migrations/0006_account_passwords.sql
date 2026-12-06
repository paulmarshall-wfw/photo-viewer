ALTER TABLE users ADD COLUMN password_hash TEXT;
ALTER TABLE users ADD COLUMN session_expires_at TEXT;

UPDATE users SET session_token = NULL, invite_token = NULL;
