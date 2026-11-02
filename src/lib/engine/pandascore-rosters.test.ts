import {describe,it,expect} from "vitest";
import {parsePandaRoster} from "./pandascore-rosters.server";
const raw={
  name:"Team Vitality",
  players:[
    {id:123,name:"ZywOo",first_name:"Mathieu",last_name:"Herbaut",nationality:"FR"},
    {id:124,name:"flameZ",first_name:"Shahar",last_name:"Shushan",nationality:"IL"},
  ],
};
describe("safe PandaScore player onboarding",()=>{
  it("extracts only player IDs from the exact official team",()=>{
    expect(parsePandaRoster(raw,"Vitality")).toEqual([
      {externalId:"123",nickname:"ZywOo",realName:"Mathieu Herbaut",country:"FR"},
      {externalId:"124",nickname:"flameZ",realName:"Shahar Shushan",country:"IL"},
    ]);
  });
  it("never attributes players to a different organization",()=>{
    expect(parsePandaRoster(raw,"FURIA")).toEqual([]);
    expect(parsePandaRoster({}, "Vitality")).toEqual([]);
  });
  it("ignores duplicate or non-numeric IDs without guessing",()=>{
    expect(parsePandaRoster({...raw,players:[
      raw.players[0],raw.players[0],{id:"bad-id",name:"Copycat"},
    ]},"Team Vitality")).toHaveLength(1);
  });
  it("does not make up missing real names or countries",()=>{
    expect(parsePandaRoster({name:"Vitality",players:[
      {id:800,name:"Unknown Player"},
    ]},"Vitality")).toEqual([
      {externalId:"800",nickname:"Unknown Player",realName:null,country:null},
    ]);
  });
});
