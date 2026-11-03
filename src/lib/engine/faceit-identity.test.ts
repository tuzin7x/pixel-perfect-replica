import {describe,it,expect} from "vitest";
import {assessFaceitCandidate,matchingOfficialSteam,
  type FaceitCandidateIdentity} from "./faceit-identity";
const faceit:FaceitCandidateIdentity={
  id:"0cd6b9fe-ff1a-4780-83b3-e623781501be",
  nickname:"Player-123",country:"BR",hasCs2:true,
  sourceUrl:"https://www.faceit.com/en/players/Player-123",
  gamePlayerId:"76561198000000000",
};
const panda={id:"4321",nickname:"player-123",country:"BR"};
describe("FACEIT candidate review must not silently merge people",()=>{
  it("requires exact nickname, a CS2 account and matching nationality",()=>{
    expect(assessFaceitCandidate(panda,faceit)).toEqual({
      eligible:true,reason:"nickname_and_country_candidate",
    });
    expect(assessFaceitCandidate({...panda,country:"AR"},faceit).reason)
      .toBe("country_mismatch");
    expect(assessFaceitCandidate({...panda,nickname:"player_123"},faceit).reason)
      .toBe("nickname_mismatch");
    expect(assessFaceitCandidate(panda,{...faceit,hasCs2:false}).eligible)
      .toBe(false);
  });
  it("still considers same name and country provisional evidence only",()=>{
    expect(assessFaceitCandidate(panda,faceit).reason)
      .toBe("nickname_and_country_candidate");
    expect(assessFaceitCandidate({...panda,country:null},faceit).reason)
      .toBe("nickname_only_candidate");
  });
  it("auto-links only when two official records share the SAME SteamID64",()=>{
    const raw={id:4321,name:"Player-123",steam_id:"76561198000000000"};
    expect(matchingOfficialSteam(raw,"4321","player-123",faceit))
      .toBe("76561198000000000");
    expect(matchingOfficialSteam({...raw,steam_id:"76561198000000001"},
      "4321","player-123",faceit)).toBeNull();
    expect(matchingOfficialSteam({...raw,id:4322},"4321",
      "player-123",faceit)).toBeNull();
    expect(matchingOfficialSteam({...raw,name:"impostor"},"4321",
      "player-123",faceit)).toBeNull();
  });
  it("never accepts ambiguous or guessed Steam identifiers",()=>{
    expect(matchingOfficialSteam({id:4321,name:"Player-123"},
      "4321","player-123",faceit)).toBeNull();
    expect(matchingOfficialSteam({id:4321,name:"Player-123",
      steam_id:"76561198000000000",steam_id64:"76561198000000099"},
      "4321","player-123",faceit)).toBeNull();
  });
});
