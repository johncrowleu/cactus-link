CREATE TABLE preferences (
  user_id TEXT PRIMARY KEY REFERENCES employees(id),
  theme TEXT NOT NULL CHECK(theme IN ('night','mint','ocean','dusk','glass'))
);
--> statement-breakpoint
CREATE TABLE chat_messages (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  thread TEXT NOT NULL,
  sender TEXT NOT NULL REFERENCES employees(id),
  recipient TEXT NOT NULL REFERENCES employees(id),
  nonce TEXT NOT NULL,
  text TEXT NOT NULL,
  quote_id TEXT REFERENCES chat_messages(id),
  forwarded INTEGER NOT NULL DEFAULT 0 CHECK(forwarded IN (0,1)),
  sent_at TEXT NOT NULL,
  read_at TEXT,
  edited_at TEXT,
  deleted_at TEXT,
  UNIQUE(sender,nonce)
);
--> statement-breakpoint
CREATE INDEX chat_by_thread ON chat_messages(thread,seq);
--> statement-breakpoint
CREATE INDEX chat_unread ON chat_messages(recipient,sender,read_at,seq);
--> statement-breakpoint
