/**
 * Missing optional bot ledger migrations are not the same as failed queries.
 * A permission/RLS error must surface as an error, never as an empty dashboard.
 */
export function missingBotLedgerSchema(error:unknown):boolean {
  if(!error || typeof error!=="object")return false;
  const value=error as {code?:unknown;message?:unknown};
  const code=typeof value.code==="string"?value.code:"";
  const message=typeof value.message==="string"?value.message:"";
  if(!["42P01","42883","PGRST202","PGRST205"].includes(code))return false;
  const missingTarget=/\b(bot_picks|bot_pick_reviews|bot_winrate_metrics)\b/i.test(message);
  return missingTarget;
}
