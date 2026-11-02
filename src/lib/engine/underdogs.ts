import { rankingKey, type RankedSnapshot } from "./pregame";

/**
 * An underdog here is a team with a WORSE OFFICIAL Valve VRS rank.
 * The model stays completely independent of Valve positions and betting odds.
 * We highlight a disagreement only when a genuine model sample qualifies.
 */
export type UnderdogFixture = {
  id:string;status:string;scheduledAt:string|null;
  team1Id:string|null;team2Id:string|null;
  team1Name:string|null;team2Name:string|null;
};
export type UnderdogEstimate = {
  matchId:string;probability1:number;sufficientData:boolean;
  team1Games:number;team2Games:number;
};
export type UnderdogPick = {
  matchId:string;teamId:string;teamName:string;
  probability:number;valvePosition:number;opponentPosition:number;
  kind:"model_contradicts_valve"|"competitive_underdog";
  summary:string;
  sample1:number;sample2:number;
};
export function analyzeUnderdogCandidates(args:{
  fixtures:UnderdogFixture[];
  predictions:UnderdogEstimate[];
  ranking:RankedSnapshot|null|undefined;
  now?:number;
}):UnderdogPick[] {
  const now=args.now??Date.now();
  const ranking=args.ranking;
  if(!ranking)return [];
  const rankTime=Date.parse(ranking.publishedOn+"T00:00:00Z");
  if(!Number.isFinite(rankTime))return [];
  const rank=new Map(ranking.teams
    .filter(t=>Number.isInteger(t.position)&&t.position>0)
    .map(t=>[rankingKey(t.name),t.position]));
  const pred=new Map(args.predictions.map(p=>[p.matchId,p]));
  const picks:UnderdogPick[]=[];
  for(const match of args.fixtures){
    const at=match.scheduledAt?Date.parse(match.scheduledAt):NaN;
    if(match.status!=="upcoming"||!Number.isFinite(at)||at<=now||
      !match.team1Id||!match.team2Id||!match.team1Name||!match.team2Name||
      rankTime>at||at-rankTime>75*86400_000)continue;
    const left=rank.get(rankingKey(match.team1Name)),right=rank.get(rankingKey(match.team2Name));
    if(left===undefined||right===undefined||Math.abs(left-right)<8)continue;
    const p=pred.get(match.id);
    if(!p?.sufficientData||p.team1Games<5||p.team2Games<5||
      !Number.isFinite(p.probability1)||p.probability1<=0||p.probability1>=1)continue;
    const underdogIsTeam1=left>right;
    const modelProbability=underdogIsTeam1?p.probability1:1-p.probability1;
    // Neither below 25% nor nearly-equal-ranked fixtures are informative.
    if(modelProbability<.25)continue;
    const kind=modelProbability>.5
      ?"model_contradicts_valve":"competitive_underdog";
    const teamName=underdogIsTeam1?match.team1Name:match.team2Name;
    picks.push({
      matchId:match.id,teamId:underdogIsTeam1?match.team1Id:match.team2Id,
      teamName,probability:modelProbability,kind,
      valvePosition:underdogIsTeam1?left:right,
      opponentPosition:underdogIsTeam1?right:left,
      summary:kind==="model_contradicts_valve"
        ?"Apesar de estar atrás no ranking Valve, o modelo histórico independente indica maior chance de vitória."
        :"Mesmo atrás no ranking Valve, o modelo atribui uma chance competitiva de surpresa.",
      sample1:p.team1Games,sample2:p.team2Games,
    });
  }
  return picks.sort((a,b)=>{
    const priority=a.kind===b.kind?0:a.kind==="model_contradicts_valve"?-1:1;
    return priority||b.probability-a.probability;
  });
}
