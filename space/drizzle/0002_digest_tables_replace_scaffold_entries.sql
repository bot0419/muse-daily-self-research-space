DROP TABLE entry_details;
--> statement-breakpoint
DROP TABLE entries;
--> statement-breakpoint
CREATE TABLE digests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file_name TEXT NOT NULL UNIQUE,
  note_date TEXT NOT NULL,
  title TEXT NOT NULL,
  tags TEXT NOT NULL,
  summary TEXT NOT NULL,
  findings TEXT NOT NULL,
  reservations TEXT NOT NULL,
  open_questions TEXT NOT NULL,
  sources TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE recent_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file_name TEXT NOT NULL UNIQUE,
  note_date TEXT,
  title TEXT NOT NULL,
  gist TEXT NOT NULL,
  sort_order INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE library_meta (
  id INTEGER PRIMARY KEY,
  total_notes INTEGER NOT NULL
);
