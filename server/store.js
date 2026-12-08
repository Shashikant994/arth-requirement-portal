import { DatabaseSync } from "node:sqlite";
import { mkdirSync, chmodSync } from "node:fs";
import { dirname } from "node:path";
export function createStore(path) {
  if (path !== ":memory:")
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path);
  if (path !== ":memory:") chmodSync(path, 0o600);
  db.exec(`PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS submissions (
    id TEXT PRIMARY KEY, hash TEXT NOT NULL, reference TEXT NOT NULL, status TEXT NOT NULL, created INTEGER NOT NULL
  )`);
  return {
    get: (id) => db.prepare("SELECT * FROM submissions WHERE id = ?").get(id),
    reserve(id, hash, reference) {
      // Only hashes and delivery metadata; never client details or question/answer content.
      db.prepare("DELETE FROM submissions WHERE created < ?").run(
        Date.now() - 30 * 86400000,
      );
      db.prepare("INSERT INTO submissions VALUES (?, ?, ?, ?, ?)").run(
        id,
        hash,
        reference,
        "sending",
        Date.now(),
      );
    },
    sent: (id) =>
      db.prepare("UPDATE submissions SET status = 'sent' WHERE id = ?").run(id),
    uncertain: (id) =>
      db
        .prepare("UPDATE submissions SET status = 'uncertain' WHERE id = ?")
        .run(id),
    release: (id) => db.prepare("DELETE FROM submissions WHERE id = ?").run(id),
    close: () => db.close(),
  };
}
