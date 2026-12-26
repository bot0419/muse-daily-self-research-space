// Runs the real parser against a throwaway library directory. privileged.ts
// resolves library/ from process.cwd() at import time, so the working
// directory is switched around its first import. tests/setup.ts imports this
// module before anything else can load the parser.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, ".tmp");
const libraryDir = join(root, "library");
mkdirSync(libraryDir, { recursive: true });

const previousCwd = process.cwd();
process.chdir(root);
const { Privileged, PrivilegedHandlers } = await import("../space/server/src/privileged");
process.chdir(previousCwd);

/** Replace the library with `files` and return the parsed result. */
export async function parseFiles(files: Record<string, string>) {
  rmSync(libraryDir, { recursive: true, force: true });
  mkdirSync(libraryDir);
  for (const [name, text] of Object.entries(files)) writeFileSync(join(libraryDir, name), text);
  return PrivilegedHandlers.readNoteLibrary({});
}

/** Contract violations in a parse result; empty when Muse would accept it. */
export function contractIssues(result: unknown): string[] {
  const parsed = Privileged.readNoteLibrary.response.safeParse(result);
  return parsed.success ? [] : parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
}
