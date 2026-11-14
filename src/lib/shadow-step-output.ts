/** Pure helper (no server imports) so the job tests exercise the real wiring instead of a mock. */
/** Log output of a shadow recorder step (review of audit Z0/Z1, 2026-11-14): the count, and every guard
 * refusal as an issue, so the job turns "partial" (R22: a refusal is never silent). The callers used to
 * keep only `recorded`, which logged a refused tier-S fixture as a plain "0", like "nothing to do". */
export function shadowStepOutput(r:{recorded:number;refused?:number;refusedByReason?:Record<string,number>}):{text:string;issues:string[]}{
  const by=r.refusedByReason??{};
  const keys=Object.keys(by).sort();
  const text=String(r.recorded)+(keys.length?" recusas: "+keys.map(k=>k+"="+by[k]).join(", "):r.refused?" recusas: "+r.refused:"");
  const issues=keys.length?keys.map(k=>"recusa do gatilho guard_shadow_forecast "+k+" x"+by[k])
    :r.refused?["recusa do gatilho guard_shadow_forecast x"+r.refused]:[];
  return {text,issues};
}
