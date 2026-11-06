import {describe,it,expect} from "vitest";
import {render,screen,within} from "@testing-library/react";
import {BotPickSignal} from "./bot-pick-signal";
import {PickConfidenceBreakdown} from "./pick-confidence-breakdown";
import {statsByProbabilityBand,type OpinionLite} from "@/lib/opinion-ledger-view";

describe("one bot, one pick look",()=>{
  it.each(["validated","consensus","moderate","ml","frozen"] as const)("shows every %s pick the same way",kind=>{
    render(<BotPickSignal visual={{name:"Time escolhido",percent:66.5,recordedProbability:.665,kind,title:"Palpite"}}/>);
    expect(screen.getByText("Time escolhido").className).toContain("text-[#39FF88]");
    expect(screen.getByText("Palpite Qualificado por 7x")).toBeTruthy();
    expect(screen.queryByText(/ML|ALTA CONFIANÇA|MODERADO|Muito forte/)).toBeNull();
  });
  it("shows Skippar when there is no pick",()=>{
    render(<BotPickSignal visual={null}/>);
    expect(screen.getByText("Skippar")).toBeTruthy();
  });
});

describe("confidence breakdown in Bot WinRate",()=>{
  it("shows win/loss sample counts, actual WinRate and unavailable empty bands",()=>{
    const row=(id:string,outcome:OpinionLite["outcome"]):OpinionLite=>({id,outcome,kind:"moderate",format:"BO3",
      scheduledAt:"2026-11-05T10:00:00Z",settledAt:null,team1Name:"A",team2Name:"B",tournament:null,
      referenceOdds:null,recordedProbability:.66});
    render(<PickConfidenceBreakdown bands={statsByProbabilityBand([row("1","won"),row("2","lost"),row("3","pending"),row("4","void")])}/>);
    const table=screen.getByRole("table",{name:"Winrate por faixa de probabilidade"});
    const strong=within(table).getByText("Forte").closest("tr")!;
    expect(within(strong).getByText("50%")).toBeTruthy();
    expect(within(strong).getByText("n=2")).toBeTruthy();
    const moderate=within(table).getByText("Moderado").closest("tr")!;
    expect(within(moderate).getByText("—")).toBeTruthy();
    expect(within(table).getByText("Muito forte")).toBeTruthy();
    expect(within(table).getByText("Sem faixa")).toBeTruthy();
  });
});
