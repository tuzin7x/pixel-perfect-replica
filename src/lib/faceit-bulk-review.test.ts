import {describe,expect,it,vi} from "vitest";
import {approveReviewedFaceitBatch} from "./faceit-bulk-review";
const players=[
 {id:"c1",playerId:"p1",faceitId:"f1"},
 {id:"c2",playerId:"p2",faceitId:"f2"},
 {id:"c3",playerId:"p3",faceitId:"f3"},
];
describe("FACEIT bulk review",()=>{
 it("does not approve unverified or empty selections",async()=>{
  const approve=vi.fn(async(_candidate:typeof players[number])=>({linked:true}));
  await expect(approveReviewedFaceitBatch(players,
   new Set(["c1","c2"]),false,approve)).rejects.toThrow("Confirme");
  await expect(approveReviewedFaceitBatch(players,
   new Set<string>(),true,approve)).rejects.toThrow("Selecione");
  expect(approve).not.toHaveBeenCalled();
 });
 it("submits only explicitly selected pairs",async()=>{
  const approve=vi.fn(async(_candidate:typeof players[number])=>({linked:true}));
  const r=await approveReviewedFaceitBatch(players,new Set(["c1","c3"]),true,approve);
  expect(r).toEqual({approvedIds:["c1","c3"],failures:[]});
  expect(approve.mock.calls.length).toBe(2);
  expect(approve.mock.calls[0]?.[0]).toEqual(players[0]);
  expect(approve.mock.calls[1]?.[0]).toEqual(players[2]);
 });
 it("preserves each failure separately without claiming full approval",async()=>{
  const approve=vi.fn(async(c:{id:string})=>{
    if(c.id==="c2")throw new Error("Vínculo conflitante");
    return {linked:true};
  });
  const r=await approveReviewedFaceitBatch(players,
    new Set(players.map(p=>p.id)),true,approve);
  expect(r.approvedIds).toEqual(["c1","c3"]);
  expect(r.failures).toEqual([{id:"c2",reason:"Vínculo conflitante"}]);
  expect(approve).toHaveBeenCalledTimes(3);
 });
 it("blocks duplicate pairs from being approved twice",async()=>{
  const duplicate=[players[0]!,{...players[0]!,id:"second"}];
  const approve=vi.fn(async()=>true);
  const r=await approveReviewedFaceitBatch(duplicate,
    new Set(["c1","second"]),true,approve);
  expect(r.approvedIds).toEqual(["c1"]);
  expect(r.failures).toHaveLength(1);
  expect(approve).toHaveBeenCalledTimes(1);
 });
});
