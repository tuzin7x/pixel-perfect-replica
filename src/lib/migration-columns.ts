/**
 * Pure schema reader over the SQL migrations (no database): which columns each
 * `public` table ends up with after CREATE TABLE, ALTER TABLE ... ADD / DROP /
 * RENAME COLUMN, in file order. Used by the provenance test (rubrica v1,
 * Engenheiro de Dados, critério 6) so a new entity table without
 * `source_id`/`source_url`/`fetched_at` fails CI before it reaches production.
 */

/**
 * Top-level statements of a SQL file. Comments are dropped, dollar-quoted
 * bodies (functions, DO blocks) become '' (their text is not DDL of a table),
 * and a ';' inside a string literal or quoted identifier never splits.
 */
export function sqlStatements(sql: string): string[] {
  const out: string[] = [];
  let cur = "";
  let i = 0;
  while (i < sql.length) {
    const c = sql[i]!;
    const two = sql.slice(i, i + 2);
    if (two === "--") { const nl = sql.indexOf("\n", i); i = nl < 0 ? sql.length : nl; cur += " "; continue; }
    if (two === "/*") { const e = sql.indexOf("*/", i + 2); i = e < 0 ? sql.length : e + 2; cur += " "; continue; }
    if (c === "'" || c === '"') {
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === c) { if (sql[j + 1] === c) { j += 2; continue; } break; }
        j++;
      }
      cur += sql.slice(i, j + 1); i = j + 1; continue;
    }
    if (c === "$") {
      const tag = sql.slice(i).match(/^\$([A-Za-z_][A-Za-z0-9_]*)?\$/);
      if (tag) {
        const end = sql.indexOf(tag[0], i + tag[0].length);
        i = end < 0 ? sql.length : end + tag[0].length; cur += "''"; continue;
      }
    }
    if (c === ";") { if (cur.trim()) out.push(cur); cur = ""; i++; continue; }
    cur += c; i++;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

const IDENT = String.raw`(?:"[^"]+"|[A-Za-z_][A-Za-z0-9_]*)`;
const unquote = (s: string) => s.replace(/^"|"$/g, "").toLowerCase();
const tableName = (raw: string) => unquote(raw.replace(/^public\./i, "").replace(/^"public"\./i, ""));

/** Splits on commas at parenthesis depth 0 (string literals are kept intact). */
function splitTopLevel(body: string): string[] {
  const parts: string[] = [];
  let depth = 0, cur = "", inStr = false;
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (c === "'" ) inStr = !inStr;
    if (!inStr) {
      if (c === "(") depth++;
      else if (c === ")") depth--;
      else if (c === "," && depth === 0) { parts.push(cur); cur = ""; continue; }
    }
    cur += c;
  }
  if (cur.trim()) parts.push(cur);
  return parts;
}

const NOT_A_COLUMN = /^(constraint|primary|unique|check|foreign|exclude|like)\b/i;

/** Applies one migration's DDL to `schema` (table -> columns), in statement order. */
export function applyMigration(schema: Map<string, Set<string>>, sql: string): void {
  for (const stmt of sqlStatements(sql)) {
    const create = stmt.match(new RegExp(String.raw`create\s+(?:unlogged\s+)?table\s+(?:if\s+not\s+exists\s+)?((?:public\.)?${IDENT})\s*\(`, "i"));
    if (create) {
      const name = tableName(create[1]!);
      const start = stmt.indexOf("(", create.index! + create[0].length - 1);
      let depth = 0, end = start;
      for (let i = start; i < stmt.length; i++) {
        if (stmt[i] === "(") depth++;
        else if (stmt[i] === ")") { depth--; if (depth === 0) { end = i; break; } }
      }
      const cols = schema.get(name) ?? new Set<string>();
      for (const part of splitTopLevel(stmt.slice(start + 1, end))) {
        const p = part.trim();
        if (!p || NOT_A_COLUMN.test(p)) continue;
        const m = p.match(new RegExp(`^(${IDENT})`));
        if (m) cols.add(unquote(m[1]!));
      }
      schema.set(name, cols);
      continue;
    }
    const alter = stmt.match(new RegExp(String.raw`alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?((?:public\.)?${IDENT})\s+([\s\S]*)$`, "i"));
    if (!alter) continue;
    const name = tableName(alter[1]!);
    const rest = alter[2]!;
    const rename = rest.match(new RegExp(String.raw`^rename\s+to\s+(${IDENT})`, "i"));
    if (rename) {
      const cols = schema.get(name);
      if (cols) { schema.delete(name); schema.set(tableName(rename[1]!), cols); }
      continue;
    }
    const cols = schema.get(name) ?? new Set<string>();
    for (const action of splitTopLevel(rest)) {
      const a = action.trim();
      const add = a.match(new RegExp(String.raw`^add\s+(?:column\s+)?(?:if\s+not\s+exists\s+)?(${IDENT})`, "i"));
      if (add && !NOT_A_COLUMN.test(unquote(add[1]!))) { cols.add(unquote(add[1]!)); continue; }
      const drop = a.match(new RegExp(String.raw`^drop\s+(?:column\s+)?(?:if\s+exists\s+)?(${IDENT})`, "i"));
      if (drop && !/^(constraint|default|not)$/i.test(unquote(drop[1]!))) { cols.delete(unquote(drop[1]!)); continue; }
      const ren = a.match(new RegExp(String.raw`^rename\s+(?:column\s+)?(${IDENT})\s+to\s+(${IDENT})`, "i"));
      if (ren && !/^constraint$/i.test(unquote(ren[1]!))) { cols.delete(unquote(ren[1]!)); cols.add(unquote(ren[2]!)); }
    }
    if (cols.size) schema.set(name, cols);
  }
}

/** Columns of every table after applying the migrations in the given (file-name) order. */
export function schemaFromMigrations(files: ReadonlyArray<{ name: string; sql: string }>): Map<string, Set<string>> {
  const schema = new Map<string, Set<string>>();
  for (const f of [...files].sort((a, b) => a.name.localeCompare(b.name))) applyMigration(schema, f.sql);
  return schema;
}

export const PROVENANCE_COLUMNS = ["source_id", "source_url", "fetched_at"] as const;

/** Entity tables missing any provenance column, with what is missing. */
export function missingProvenance(schema: ReadonlyMap<string, ReadonlySet<string>>, entityTables: readonly string[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const t of entityTables) {
    const cols = schema.get(t);
    const miss = PROVENANCE_COLUMNS.filter((c) => !cols?.has(c));
    if (!cols) out[t] = ["(tabela ausente nas migrações)"];
    else if (miss.length) out[t] = miss;
  }
  return out;
}
