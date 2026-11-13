/** Bot WinRate ledger counts only picks recorded with a real pre-game odd (owner, 2026-11-13:
 * "quero que mostre só apostas com odd"). A pick without `odds_decimal` > 1 is left out of every
 * number of this tab. Pure: the server function feeds it the rows it read. */
export type PricedRow={mode:string;outcome:string|null;odds:number|null;stake:number|null;profit:number|null;createdAt:string};
export type PricedStat={total:number;pending:number;wins:number;losses:number;voids:number;winrate:number|null;
  units:number;staked:number;roi:number|null;bankroll:number;drawdown:number;averageOdds:number|null;averageStake:number|null};

export const hasRealOdd=(odds:number|null|undefined)=>typeof odds==="number"&&Number.isFinite(odds)&&odds>1;

export function pricedBotStats(rows:PricedRow[],bankroll=100):PricedStat{
  const priced=rows.filter(r=>hasRealOdd(r.odds)).sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
  let wins=0,losses=0,voids=0,pending=0,units=0,staked=0,peak=0,drawdown=0,oddSum=0,stakeSum=0,stakeN=0;
  for(const r of priced){
    oddSum+=r.odds as number;
    if(r.stake!==null&&Number.isFinite(r.stake)){stakeSum+=r.stake;stakeN++;}
    if(r.outcome==="won")wins++;else if(r.outcome==="lost")losses++;else if(r.outcome==="void"){voids++;continue;}else{pending++;continue;}
    if(r.stake!==null&&r.profit!==null&&Number.isFinite(r.stake)&&Number.isFinite(r.profit)){
      staked+=r.stake;units+=r.profit;peak=Math.max(peak,units);drawdown=Math.max(drawdown,peak-units);
    }
  }
  return {total:priced.length,pending,wins,losses,voids,winrate:wins+losses?wins/(wins+losses):null,
    units,staked,roi:staked>0?units/staked:null,bankroll:bankroll+units,drawdown,
    averageOdds:priced.length?oddSum/priced.length:null,averageStake:stakeN?stakeSum/stakeN:null};
}
