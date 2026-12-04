// Ranking oficial da Valve (VRS): importa as edições novas do GitHub da Valve para valve_ranking_entries.
import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { importValveArchive } from "@/lib/valve-archive.server";

const dir=process.env.CREDENTIALS_DIRECTORY;
if(!dir) throw new Error("Credenciais do ranking indisponíveis");
const key=(await readFile(join(dir,"jwt"),"utf8")).trim();
const parts=[{alg:"HS256",typ:"JWT"},{role:"service_role",iss:"supabase",exp:Math.floor(Date.now()/1000)+900}];
const coded=parts.map(p=>Buffer.from(JSON.stringify(p)).toString("base64url")).join(".");
const jwt=`${coded}.${createHmac("sha256",key).update(coded).digest("base64url")}`;
const db=createClient("http://127.0.0.1:17300",jwt,{auth:{persistSession:false},db:{schema:"public"}});
// PostgREST direto (sem /rest/v1): o cliente usa a URL base + /rest/v1, então reescrevemos.
(db as any).rest.url="http://127.0.0.1:17300";
console.log(JSON.stringify(await importValveArchive(db,{maxEditions:6,deadline:Date.now()+150_000})));
