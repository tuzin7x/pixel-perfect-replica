import type {CatalogGameAnalysis} from "@/lib/polymarket-catalog-analyses.functions";

export type CatalogPrimaryPick={
  team:"team1"|"team2";
  mode:"sniper"|"analyst"|"underdog";
  label:string;
  percent:number|null;
  exploratory:boolean;
};

/** Only show a pick when an actual bot selected a side.
 * A 51/49 index without a bot selection is NOT a prediction.
 */
export function getCatalogPrimaryPick(
  report:CatalogGameAnalysis|null|undefined,
):CatalogPrimaryPick|null{
  if(!report||report.status!=="analyzed"||!report.assessment)return null;
  const {assessment}=report;
  const chosen=["sniper","analyst","underdog"]
    .map(mode=>assessment.botViews.find(b=>b.mode===mode))
    .find(b=>b?.side==="team1"||b?.side==="team2");
  if(!chosen||!chosen.side)return null;
  const percent=assessment.kind==="neutral"?null:
    100*(chosen.side==="team1"?assessment.probability1:assessment.probability2);
  return {team:chosen.side,mode:chosen.mode,label:chosen.label,
    percent:percent!==null&&Number.isFinite(percent)?Math.round(percent*10)/10:null,
    exploratory:assessment.kind!=="recorded_model"};
}
