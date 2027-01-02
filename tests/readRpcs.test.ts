import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { READ_RPCS } from "../src/services/signInTransport";

// Reads may be resent after a dead connection and shared between callers,
// so each one must be a plain read in its latest definition.
const dir = join(__dirname, "..", "supabase", "migrations");
const files = readdirSync(dir)
  .filter((f) => f.endsWith(".sql"))
  .sort();

function latestDefinition(name: string): string | null {
  let found: string | null = null;
  const start = new RegExp(
    `create\\s+(or\\s+replace\\s+)?function\\s+(public\\.)?${name}\\s*\\(`,
    "gi",
  );
  for (const file of files) {
    const sql = readFileSync(join(dir, file), "utf8");
    for (const m of sql.matchAll(start)) {
      const rest = sql.slice(m.index!);
      const next = rest
        .slice(1)
        .search(/create\s+(or\s+replace\s+)?function\s/i);
      found = next < 0 ? rest : rest.slice(0, next + 1);
    }
  }
  return found;
}

for (const rpc of READ_RPCS) {
  test(`${rpc} is a read-only function`, () => {
    const def = latestDefinition(rpc);
    assert.ok(def, `no migration defines ${rpc}`);
    // get_my_profile is volatile only for the clock; it never writes.
    if (rpc !== "get_my_profile")
      assert.match(def!, /\bstable\b/i, `${rpc} should be declared stable`);
    assert.doesNotMatch(
      def!,
      /\b(insert\s+into|update\s+\w+\s+set|delete\s+from|net\.http_)/i,
      `${rpc} must not write`,
    );
  });
}
