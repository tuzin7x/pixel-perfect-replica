import {describe,expect,it,vi} from "vitest";
import {readWebhookBody,WebhookBodyError} from "./webhook-body";

const encoder=new TextEncoder();
function streamingRequest(chunks:Uint8Array[],headers:Record<string,string>={}){
  let index=0;
  const cancel=vi.fn();
  const body=new ReadableStream<Uint8Array>({
    pull(controller){
      if(index<chunks.length)controller.enqueue(chunks[index++]!);
      else controller.close();
    },
    cancel,
  });
  return {request:new Request("https://app.invalid/webhook",{
    method:"POST",body,headers,duplex:"half",
  } as RequestInit),cancel};
}

describe("bounded webhook body reader",()=>{
  it("preserves whitespace and split UTF-8 characters at the exact byte cap",async()=>{
    const raw=' { "equipe": "São Paulo 🎯" }\n';
    const bytes=encoder.encode(raw);
    const {request}=streamingRequest(Array.from(bytes,b=>new Uint8Array([b])));
    expect(await readWebhookBody(request,bytes.byteLength)).toBe(raw);
  });
  it.each([{}, {"content-length":"1"}, {"content-length":"invalid"}])(
    "limits actual chunks even without a trustworthy Content-Length: %j",async headers=>{
      const {request,cancel}=streamingRequest([
        encoder.encode("1234"),encoder.encode("56789"),encoder.encode("unread"),
      ],headers);
      await expect(readWebhookBody(request,8)).rejects.toMatchObject({status:413});
      expect(cancel).toHaveBeenCalledOnce();
    },
  );
  it("counts UTF-8 bytes instead of JavaScript string length",async()=>{
    const raw="🎯🎯🎯";
    expect(raw.length).toBeLessThan(8);
    const {request}=streamingRequest([encoder.encode(raw)]);
    await expect(readWebhookBody(request,8)).rejects.toMatchObject({status:413});
  });
  it("rejects declared oversized bodies without reading them or waiting for cancellation",async()=>{
    const cancel=vi.fn(()=>new Promise<void>(()=>{}));
    const request=new Request("https://app.invalid/webhook",{
      method:"POST",headers:{"content-length":"999999"},
      body:new ReadableStream<Uint8Array>({cancel}),duplex:"half",
    } as RequestInit);
    await expect(readWebhookBody(request,8)).rejects.toMatchObject({status:413});
    expect(cancel).toHaveBeenCalledOnce();
  });
  it("returns a sanitized 400 error when the body stream fails",async()=>{
    const body=new ReadableStream<Uint8Array>({
      start(controller){controller.error(new Error("private transport details"));},
    });
    const request=new Request("https://app.invalid/webhook",{
      method:"POST",body,duplex:"half",
    } as RequestInit);
    await expect(readWebhookBody(request,8)).rejects.toEqual(new WebhookBodyError(400));
  });
  it("accepts an empty body",async()=>{
    expect(await readWebhookBody(new Request("https://app.invalid/webhook"),8)).toBe("");
  });
});
