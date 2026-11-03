/** Pure view helpers for the Bot WinRate page (tested). */
export type PnlRow={outcome:"pending"|"won"|"lost"|"void";units:number;profit:number|null;resolvedAt:string|null};

/** Cumulative P&L built ONLY from settled picks that carried a real stake
 * (stake > 0 with a recorded pre-game odd). 0u picks never move the curve. */
export function realPnlSeries(rows:readonly PnlRow[]):Array<{n:number;units:number}>{
  let acc=0;
  return rows
    .filter(r=>(r.outcome==="won"||r.outcome==="lost")&&r.units>0&&r.profit!==null&&r.resolvedAt)
    .slice()
    .sort((a,b)=>Date.parse(a.resolvedAt!)-Date.parse(b.resolvedAt!))
    .map((r,i)=>{acc+=r.profit!;return {n:i+1,units:Math.round(acc*1000)/1000};});
}

/** Winrate counts every resolved pick, with or without odds; voids/pending excluded. */
export function winrateOf(wins:number,losses:number):number|null{
  return wins+losses>0?wins/(wins+losses):null;
}

/** ROI exists only when real stakes were settled. */
export function roiOf(netUnits:number,stakedUnits:number):number|null{
  return stakedUnits>0?netUnits/stakedUnits:null;
}

export function oddsNote(odds:number|null,source:string|null):string{
  return odds!==null&&odds>1?"Odd pré-jogo "+odds.toFixed(2)+(source?" · "+source:""):
    "Odd não registrada · stake 0u · ROI indisponível";
}
