import {describe,it,expect} from "vitest";
import {render,screen,within} from "@testing-library/react";
import {BotPickSignal} from "./bot-pick-signal";
import {PickConfidenceBreakdown} from "./pick-confidence-breakdown";
import {statsByProbabilityBand,type OpinionLite} from "@/lib/opinion-ledger-view";

describe("pick probability bands in the signal",()=>{
  it.each([[.60,"Moderado"],[.6496,"Moderado"],[.65,"Forte"],[.6996,"Forte"],[.70,"Muito forte"]] as const)(
    "shows the band of raw probability %s",(p,label)=>{
      render(<BotPickSignal visual={{name:"Time escolhido",percent:Math.round(p*1000)/10,
        recordedProbability:p,kind:"moderate",title:"Modelo pré-jogo"}}/>);
      expect(screen.getByText(label)).toBeTruthy();
      expect(screen.getByText(label).getAttribute("title")).toContain("não é nível de evidência");
      expect(screen.getByText("Time escolhido").className).toContain("text-amber-400");
      expect(screen.queryByText("Palpite Qualificado por 7x")).toBeNull();
    },
  );
  it("keeps validated green picks' caption and colour",()=>{
    render(<BotPickSignal visual={{name:"Validado",percent:80,recordedProbability:.8,kind:"validated",title:"Modelo"}}/>);
    expect(screen.getByText("Palpite Qualificado por 7x")).toBeTruthy();
    expect(screen.getByText("Validado").className).toContain("text-[#39FF88]");
    expect(screen.queryByText("Muito forte")).toBeNull();
  });
  it.each(["moderate","experimental","frozen"] as const)("does not infer a band from rounded percent for %s",kind=>{
    render(<BotPickSignal visual={{name:"Legado",percent:80,kind,title:"Registro"}}/>);
    expect(screen.queryByText("Muito forte")).toBeNull();
  });
  it("shows the frozen snapshot band without promoting validation",()=>{
    render(<BotPickSignal visual={{name:"Histórico",percent:65,recordedProbability:.6496,kind:"frozen",title:"Registro"}}/>);
    expect(screen.getByText("REGISTRO PRÉ-JOGO")).toBeTruthy();
    expect(screen.getByText("Moderado")).toBeTruthy();
    expect(screen.queryByText("Forte")).toBeNull();
  });
  it("never bands an experimental index even if raw metadata is accidentally present",()=>{
    render(<BotPickSignal visual={{name:"Pesquisa",percent:80,recordedProbability:.8,kind:"experimental",title:"Pesquisa"}}/>);
    expect(screen.getByText("TENDÊNCIA EXPERIMENTAL")).toBeTruthy();
    expect(screen.queryByText("Muito forte")).toBeNull();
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
