import type {CatalogGameAnalysis} from "@/lib/polymarket-catalog-analyses.functions";

export type CatalogPrimaryPick={
  team:"team1"|"team2";
  mode:"ai";
  label:string;
  percent:number|null;
  exploratory:boolean;
};

/** Select the editorial analyst view when available; weak-data choices are
 * visibly speculative and NEVER masquerade as calibrated percentages. */
export function getCatalogPrimaryPick(
  report:CatalogGameAnalysis|null|undefined,
):CatalogPrimaryPick|null{
  if(!report||report.status==="started"||!report.assessment)return null;
  const {assessment}=report;
  const chosen=assessment.botViews.find(b=>b.mode==="ai"&&
    (b.side==="team1"||b.side==="team2"));
  if(!chosen||!chosen.side)return null;
  // Preliminary (1-2 series) leans never carry a number.
  const percent=assessment.kind==="neutral"||assessment.kind==="preliminary"?null:
    100*(chosen.side==="team1"?assessment.probability1:assessment.probability2);
  return {team:chosen.side,mode:"ai",label:chosen.label,
    percent:percent!==null&&Number.isFinite(percent)?Math.round(percent*10)/10:null,
    exploratory:assessment.kind!=="recorded_model"};
}
