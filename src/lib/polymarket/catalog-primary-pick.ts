import type {CatalogGameAnalysis} from "@/lib/polymarket-catalog-analyses.functions";
import {pickDisplay} from "@/lib/pick-display";

export type CatalogPrimaryPick={
  team:"team1"|"team2";
  mode:"ai";
  label:string;
  percent:number|null;
  exploratory:boolean;
};

/** A Gamma-only match must not manufacture a public recommendation from
 * small samples, unlinked teams or an unvalidated index. Use the same
 * independent evidence gate as official fixtures (and reject limited,
 * unlinked and already-started research). */
export function getCatalogPrimaryPick(
  report:CatalogGameAnalysis|null|undefined,
):CatalogPrimaryPick|null{
  if(!report||report.status!=="analyzed"||!report.assessment)return null;
  const display=pickDisplay(report.assessment);
  if(!display.side)return null;
  const chance=display.side==="team1"?
    report.assessment.probability1:report.assessment.probability2;
  return {team:display.side,mode:"ai",label:"7x Intelligence AI",
    percent:Number.isFinite(chance)?Math.round(chance*1000)/10:null,
    exploratory:false};
}
