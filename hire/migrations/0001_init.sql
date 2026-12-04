CREATE TABLE recruiters (
  email TEXT PRIMARY KEY,
  first_name TEXT, last_name TEXT, linkedin TEXT, recruiter_type TEXT, agency TEXT,
  created_at INTEGER, updated_at INTEGER
);
CREATE TABLE codes (
  email TEXT PRIMARY KEY,
  code_hash TEXT, expires_at INTEGER, attempts INTEGER DEFAULT 0
);
CREATE TABLE drafts (
  draft_id TEXT PRIMARY KEY,
  email TEXT, meta_json TEXT, answers_json TEXT, updated_at INTEGER
);
CREATE INDEX idx_drafts_email_updated ON drafts (email, updated_at);
CREATE TABLE submissions (
  id TEXT PRIMARY KEY,
  draft_id TEXT UNIQUE,
  email TEXT, first_name TEXT, hiring_company TEXT,
  confidential INTEGER, role_title TEXT, posting_url TEXT,
  answers_json TEXT, message TEXT,
  score INTEGER, breakdown_json TEXT, tier TEXT, disqualifiers_json TEXT,
  created_at INTEGER, nick_notified_at INTEGER, day2_sent_at INTEGER, deleted_at INTEGER
);
CREATE INDEX idx_submissions_created ON submissions (created_at);
CREATE TABLE notes (
  email TEXT PRIMARY KEY,
  first_name TEXT, company TEXT, text TEXT, show_tier INTEGER, tier TEXT,
  created_at INTEGER, updated_at INTEGER
);
CREATE TABLE rate_limits (
  key TEXT PRIMARY KEY, window_start INTEGER, count INTEGER
);
CREATE TABLE outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  to_addr TEXT, subject TEXT, html TEXT, text TEXT, kind TEXT, ref TEXT,
  status TEXT, error TEXT, attempts INTEGER DEFAULT 0, created_at INTEGER, sent_at INTEGER
);
