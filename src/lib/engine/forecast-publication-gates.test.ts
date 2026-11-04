import {describe,it,expect} from "vitest";
import {shouldRecordForecastVersion as can} from "./forecast-publication-gates";
import {ODDSMAKER_BO3_VERSION as v2} from "./odds-maker-bo3";
describe("immutable certified pregame upgrade",()=>{
 it("allows brand new forecasts",()=>{
  expect(can(undefined,"elo-series-v1")).toBe(true);
 });
 it("allows a new certified BO3 prediction beside prior Elo",()=>{
  expect(can(new Set(["elo-series-v1"]),v2)).toBe(true);
 });
 it("never upgrades a match with an immutable opinion already recorded",()=>{
  expect(can(new Set(["elo-series-v1"]),v2,true)).toBe(false);
  expect(can(undefined,v2,true)).toBe(false);
 });
 it("prevents duplicate or downgraded forecasts",()=>{
  expect(can(new Set([v2]),v2)).toBe(false);
  expect(can(new Set([v2]),"elo-series-v1")).toBe(false);
  expect(can(new Set(["elo-series-v1"]),"logit-elo-form-v1")).toBe(false);
 });
});
