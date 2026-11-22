import {createHmac} from "node:crypto";
import {afterEach,beforeEach,describe,expect,it,vi} from "vitest";
import {FACEIT_WEBHOOK_HEADER,FACEIT_WEBHOOK_MAX_BYTES} from "@/lib/ingestion/faceit-webhook";

const mocks=vi.hoisted(()=>({record:vi.fn(),persist:vi.fn(),handleFaceit:vi.fn()}));
// Exercise the actual handlers without starting a router or connecting a DB.
vi.mock("@tanstack/react-router",()=>({createFileRoute:()=> (options:unknown)=>options}));
vi.mock("@/lib/firecrawl-ranking.server",async importOriginal=>({
  ...await importOriginal<typeof import("./firecrawl-ranking.server")>(),
  recordVerifiedFirecrawlWebhook:mocks.record,persistRankedPage:mocks.persist,
}));
vi.mock("@/lib/ingestion/faceit-webhook.server",()=>({handleFaceitEvent:mocks.handleFaceit}));
import {Route as firecrawlRoute} from "@/routes/api/webhooks/firecrawl-ranking";
import {Route as faceitRoute} from "@/routes/api/public/webhooks/faceit";

type Handler=(args:{request:Request})=>Promise<Response>;
const firecrawl=(firecrawlRoute as unknown as {server:{handlers:{POST:Handler}}}).server.handlers.POST;
const faceit=(faceitRoute as unknown as {server:{handlers:{POST:Handler}}}).server.handlers.POST;
const FIRECRAWL_SECRET="firecrawl-test-secret-32-characters";
const FACEIT_SECRET="faceit-test-secret-32-characters-long";
const sign=(raw:string)=>"sha256="+createHmac("sha256",FIRECRAWL_SECRET).update(raw).digest("hex");
function request(raw:string,headers:Record<string,string>={}){
  return new Request("https://app.invalid/webhook",{
    method:"POST",headers:{"content-type":"application/json",...headers},body:raw,
  });
}
beforeEach(()=>{
  vi.clearAllMocks();
  vi.stubEnv("FIRECRAWL_WEBHOOK_SECRET",FIRECRAWL_SECRET);
  vi.stubEnv("FACEIT_WEBHOOK_TOKEN",FACEIT_SECRET);
  mocks.record.mockResolvedValue(true);
  mocks.handleFaceit.mockResolvedValue("recorded");
});
afterEach(()=>vi.unstubAllEnvs());

describe("webhook handler body limits and authentication",()=>{
  it("rejects oversized unauthenticated Firecrawl bytes before recording anything",async()=>{
    const response=await firecrawl({request:request("é".repeat(1_000_001))});
    expect(response.status).toBe(413);
    expect(mocks.record).not.toHaveBeenCalled();
    expect(mocks.persist).not.toHaveBeenCalled();
  });
  it("validates HMAC against the original UTF-8 body with whitespace intact",async()=>{
    const raw=' { "type": "monitor.check.completed", "label": "São Paulo 🎯" }\n';
    const response=await firecrawl({request:request(raw,{"x-firecrawl-signature":sign(raw)})});
    expect(response.status).toBe(200);
    expect(mocks.record).toHaveBeenCalledWith(raw,JSON.parse(raw));
  });
  it("never records a Firecrawl body with a mismatched HMAC",async()=>{
    const raw='{"type":"monitor.check.completed"}';
    const response=await firecrawl({request:request(raw,{"x-firecrawl-signature":sign(raw+" ")})});
    expect(response.status).toBe(401);
    expect(mocks.record).not.toHaveBeenCalled();
  });
  it("rejects multibyte FACEIT content above its byte limit despite a small length header",async()=>{
    const raw="é".repeat(FACEIT_WEBHOOK_MAX_BYTES/2+1);
    const response=await faceit({request:request(raw,{
      [FACEIT_WEBHOOK_HEADER]:FACEIT_SECRET,"content-length":"1",
    })});
    expect(response.status).toBe(413);
    expect(mocks.handleFaceit).not.toHaveBeenCalled();
  });
  it("still accepts an authenticated, valid FACEIT event",async()=>{
    const raw=JSON.stringify({event:"match_status_ready",payload:{id:"1-abcd-1234"}});
    const response=await faceit({request:request(raw,{[FACEIT_WEBHOOK_HEADER]:FACEIT_SECRET})});
    expect(response.status).toBe(202);
    expect(mocks.handleFaceit).toHaveBeenCalledOnce();
  });
  it("rejects an invalid FACEIT token before consuming its body",async()=>{
    const req=request("{}",{[FACEIT_WEBHOOK_HEADER]:"wrong"});
    const response=await faceit({request:req});
    expect(response.status).toBe(401);
    expect(req.bodyUsed).toBe(false);
    expect(mocks.handleFaceit).not.toHaveBeenCalled();
  });
  it("does not let unauthenticated traffic consume the FACEIT delivery allowance",async()=>{
    for(let i=0;i<125;i++){
      const response=await faceit({request:request("{}",{[FACEIT_WEBHOOK_HEADER]:"wrong"})});
      expect(response.status).toBe(401);
    }
    const raw=JSON.stringify({event:"match_status_ready",payload:{id:"1-abcd-1234"}});
    const response=await faceit({request:request(raw,{[FACEIT_WEBHOOK_HEADER]:FACEIT_SECRET})});
    expect(response.status).toBe(202);
    expect(mocks.handleFaceit).toHaveBeenCalledOnce();
  });
});
