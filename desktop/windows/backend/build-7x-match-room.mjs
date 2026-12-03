import { readFileSync, writeFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";

const [template, engine, output] = process.argv.slice(2);
if (!template || !engine || !output) {
  throw new Error("Informe o HTML do painel, o módulo sevenx-live-map.ts e o HTML de saída.");
}
const source = readFileSync(template, "utf8");
const marker = "/* SEVENX_LIVE_MAP_ENGINE */";
if (source.split(marker).length !== 2) throw new Error("Marcador do modelo ausente ou duplicado.");
const script = stripTypeScriptTypes(readFileSync(engine, "utf8"))
  .replace("export function sevenxLiveMap(", "function sevenxLiveMap(");
if (/<\/script/i.test(script)) throw new Error("O módulo contém fechamento de script.");
writeFileSync(output, source.replace(marker, () => script), "utf8");
