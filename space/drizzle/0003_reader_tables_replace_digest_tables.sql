DROP TABLE digests;
--> statement-breakpoint
DROP TABLE recent_notes;
--> statement-breakpoint
DROP TABLE library_meta;
--> statement-breakpoint
CREATE TABLE notes (
  file_name TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT,
  index_line TEXT,
  index_order INTEGER NOT NULL,
  started_date TEXT,
  tags TEXT NOT NULL,
  char_count INTEGER NOT NULL,
  reading_minutes INTEGER NOT NULL,
  excerpt TEXT NOT NULL,
  featured TEXT,
  featured_heading TEXT,
  provenance TEXT,
  toc TEXT NOT NULL,
  sources TEXT NOT NULL,
  open_questions TEXT NOT NULL,
  outgoing TEXT NOT NULL,
  incoming TEXT NOT NULL,
  body TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE categories (
  name TEXT PRIMARY KEY,
  sort_order INTEGER NOT NULL,
  note_count INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE library_meta (
  id INTEGER PRIMARY KEY,
  total_notes INTEGER NOT NULL,
  total_categories INTEGER NOT NULL,
  total_chars INTEGER NOT NULL,
  parsed_at INTEGER NOT NULL
);
