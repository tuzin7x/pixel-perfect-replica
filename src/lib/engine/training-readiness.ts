/**
 * Transparent release gates for the automated pre-game CS2 bot.
 * The market is an availability filter only, never a probability input.
 * All checks are performed before kick-off.
 */
export type TrainingGate =
  "not_upcoming"|"missing_teams"|"outside_market_window"|
  "insufficient_archive"|"insufficient_team_history"|
  "insufficient_backtest"|"market_not_verified"|"weak_signal"|"ready";
export type ReadinessInput={
  status:string;scheduledAt:string|null;now:number;hasTeams:boolean;
  finishedGames:number;team1Games:number;team2Games:number;
  backtestSamples:number;marketVerified:boolean;probability:number|null;
};
export const GATE_LABELS:Record<TrainingGate,string>={
  not_upcoming:"Partida não é pré-jogo",
  missing_teams:"Equipes ou horário não confirmados",
  outside_market_window:"Fora da janela de análise (1 min a 4 dias)",
  insufficient_archive:"Histórico total abaixo de 50 resultados",
  insufficient_team_history:"Menos de cinco séries anteriores por equipe",
  insufficient_backtest:"Menos de 20 avaliações cronológicas fora da amostra",
  market_not_verified:"Sem mercado Polymarket líquido e verificado",
  weak_signal:"Modelo sem vantagem estatística mínima (58%)",
  ready:"Elegível para seleção pelo CS2 Intelligence AI",
};
export function trainingGate(input:ReadinessInput):TrainingGate{
  if(input.status!=="upcoming")return "not_upcoming";
  const at=input.scheduledAt?Date.parse(input.scheduledAt):NaN;
  if(!input.hasTeams||!Number.isFinite(at))return "missing_teams";
  if(!Number.isFinite(input.now)||at<=input.now+60_000||
    at>input.now+4*86_400_000)return "outside_market_window";
  if(input.finishedGames<50)return "insufficient_archive";
  if(input.team1Games<5||input.team2Games<5)return "insufficient_team_history";
  if(input.backtestSamples<20)return "insufficient_backtest";
  if(!input.marketVerified)return "market_not_verified";
  const p=input.probability;
  if(p===null||!Number.isFinite(p)||p<=0||p>=1||
    Math.max(p,1-p)<.58)return "weak_signal";
  return "ready";
}
