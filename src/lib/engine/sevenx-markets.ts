import { netAsk, takerFeePerShare } from "./value-ledger.ts";

export type Contract = { kind: "series" } | { kind: "map"; slot: number } |
  { kind: "total"; line: number } | { kind: "handicap"; line: number };
export type Market = {
  contract: Contract; condition: string; tokens: [string, string]; picks: [string, string]; label: string;
};
type PublishedMarket = { label: string; open: boolean; conditionId: string; outcomes: { name: string; tokenId: string }[] };
type Board = { bestOf: number; score1: number; score2: number; map1: number; currentMap1?: number };
const normalize = (name: string) => name.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const lineNumber = (value: string) => Number(value.replace(",", "."));
const validLine = (line: number) => Number.isFinite(line) && Math.abs(line)<=9.5 && Math.abs(line % 1)===.5;

/** Map the two verified outcome labels to side 1/2 (over/under for totals). Handicap is always from team 1's perspective. */
export function siblingMarket(market: PublishedMarket, aliases: [string[], string[]]): Market | null {
  if (!market.open || market.outcomes.length!==2 ||
      market.outcomes.some(o=>!/^\d{30,95}$/.test(o.tokenId)) ||
      market.outcomes[0]!.tokenId===market.outcomes[1]!.tokenId) return null;
  const map = /^Mapa ([1-5]) · vencedor$/.exec(market.label);
  const total = /^Total de mapas (\d+[,.]5)$/.exec(market.label);
  const handicap = /^Handicap de mapas · (.+) ([-+]\d+[,.]5)$/.exec(market.label);
  const teams = aliases.map(list=>new Set(list.map(normalize).filter(Boolean)));
  const sideOf = (name:string) => {
    const matches=teams.map(group=>group.has(normalize(name)));
    return matches[0]===matches[1]?-1:matches[0]?0:1;
  };
  const findOutcome = (index: number) => market.outcomes.find(outcome=>{
    if(total) return normalize(outcome.name)===(index===0?"mais":"menos");
    return sideOf(outcome.name.replace(/\s*\(?[+-]\d+[.,]5\)?\s*$/,""))===index;
  });
  const first=findOutcome(0),second=findOutcome(1);
  if(!first||!second||first===second) return null;
  let contract: Contract;
  if(map) contract={kind:"map",slot:Number(map[1])};
  else if(total&&validLine(lineNumber(total[1]!))) contract={kind:"total",line:lineNumber(total[1]!)};
  else if(handicap&&validLine(lineNumber(handicap[2]!))) {
    const side=sideOf(handicap[1]!);
    if(side<0) return null;
    contract={kind:"handicap",line:lineNumber(handicap[2]!)*(side===0?1:-1)};
    for(const [i,outcome] of [first,second].entries()){
      const stated=/([+-]\d+[.,]5)\)?\s*$/.exec(outcome.name);
      if(stated&&lineNumber(stated[1]!)!==contract.line*(i===0?1:-1)) return null;
    }
  } else return null;
  const withLine=(name:string,line:number)=>name.replace(/\s*\(?[+-]\d+[.,]5\)?\s*$/,"")+
    " "+(line>0?"+":"")+line.toFixed(1);
  const picks:[string,string]=contract.kind==="handicap"
    ?[withLine(first.name,contract.line),withLine(second.name,-contract.line)]
    :[first.name,second.name];
  return {contract,condition:market.conditionId,tokens:[first.tokenId,second.tokenId],picks,label:market.label};
}

export function modelMapPrior(series1:number,bestOf:number):number {
  let lo=0,hi=1;
  for(let step=0;step<18;step++){
    const mid=(lo+hi)/2;
    const p=contractProbability({kind:"series"},{bestOf,score1:0,score2:0,map1:mid});
    if(p!==null&&p<series1) lo=mid; else hi=mid;
  }
  return (lo+hi)/2;
}

export function seriesOutcome(contract: Exclude<Contract,{kind:"map"}>, a:number, b:number): boolean {
  if(contract.kind==="series") return a>b;
  if(contract.kind==="total") return a+b>contract.line;
  return a-b+contract.line>0;
}

/** Side 1 chance. Future map probabilities are conditional on that map being played. */
export function contractProbability(contract:Contract, board:Board):number|null {
  const {bestOf,score1,score2,map1,currentMap1}=board;
  const need=(bestOf+1)/2, slot=score1+score2+1;
  if(![1,3,5].includes(bestOf)||![score1,score2].every(x=>Number.isInteger(x)&&x>=0&&x<need)||
    ![map1,currentMap1??map1].every(p=>Number.isFinite(p)&&p>=0&&p<=1))return null;
  if(contract.kind==="map") return contract.slot<slot||contract.slot>bestOf?null:(contract.slot===slot?currentMap1??map1:map1);
  if(contract.kind==="total"&&!validLine(contract.line)||contract.kind==="handicap"&&!validLine(contract.line))return null;
  function walk(a:number,b:number):number {
    if(a>=need||b>=need)return Number(seriesOutcome(contract as Exclude<Contract,{kind:"map"}>,a,b));
    const q=a===score1&&b===score2?currentMap1??map1:map1;
    return q*walk(a+1,b)+(1-q)*walk(a,b+1);
  }
  return walk(score1,score2);
}

/** Prefer a supported execution only when its net price exceeds the modeled value of holding. */
export const DEATH_PROBABILITY=.05;
export const DEATH_BID=.10;
/** Morte certa pelo PLACAR (não pela odd): o mapa atual decide a aposta, o rival está em match point
 *  (12+ rounds) e a gente precisa de pelo menos 7 rounds seguidos só para ir à prorrogação. */
export function deathByScore(input:{contract:Contract;bestOf:number;slot:1|2;series1:number;series2:number;round1:number;round2:number}){
  const {contract,bestOf,slot,series1,series2,round1,round2}=input;
  if(![bestOf,series1,series2,round1,round2].every(Number.isInteger))return false;
  const [ourMaps,theirMaps]=slot===1?[series1,series2]:[series2,series1];
  const [ours,theirs]=slot===1?[round1,round2]:[round2,round1];
  const need=(bestOf+1)/2;
  const deciding=contract.kind==="series"?theirMaps===need-1&&ourMaps<need:
    contract.kind==="map"?contract.slot===series1+series2+1:false;
  return deciding&&theirs>=12&&theirs-ours>=7;
}
export function exitValue(input:{odds:number;bid:number;depth:number;probability:number;stakeCents:number}) {
  const {odds,bid,depth,probability,stakeCents}=input;
  if(![odds,bid,depth,probability,stakeCents].every(Number.isFinite)||odds<=1||bid<=0||bid>=1||
      probability<=0||probability>=1||stakeCents<=0) return null;
  const shares=stakeCents/100/netAsk(1/odds);
  if(depth<shares)return null;
  // Só vende na beira da morte: o modelo dá a aposta como quase perdida E o mercado concorda.
  // Nada de realizar lucro ou "achar" que deve vender: fora disso segura até a resolução.
  if(probability>DEATH_PROBABILITY||bid>DEATH_BID)return null;
  const net=bid-takerFeePerShare(bid);
  const proceeds=Math.floor(100*shares*net);
  const hold=Math.floor(100*shares*probability);
  const gain=proceeds-stakeCents;
  if(net-probability<(gain>=0?.04:.07)||proceeds-hold<75)return null;
  return {proceeds,hold,gain,shares,net};
}
