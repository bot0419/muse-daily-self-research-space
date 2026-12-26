// 研究筆記閱讀器 has no database tables.
//
// The reader parses the Markdown copies in the space's `library/` folder
// at request time (server/src/privileged.ts) and shapes the result in
// memory (server/src/actions.ts). No parsed content is stored anywhere:
// the notes / categories / library_meta tables from the earlier
// database-backed design were dropped (migration 0004) and nothing has
// replaced them. This module intentionally exports no tables.

export {};
