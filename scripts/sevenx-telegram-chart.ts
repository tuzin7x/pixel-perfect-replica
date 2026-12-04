import { dollars, STAKE_CENTS, type BankRow, type openTelegramBank } from "./sevenx-telegram-bank.ts";

type Tick = { t: number; price: number };
type Position = { time: number; value: number };
const xml = (s: string) => s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&apos;"})[c]!);
const time = (ms: number) => new Intl.DateTimeFormat("pt-BR", { timeZone:"America/Sao_Paulo", hour:"2-digit",minute:"2-digit" }).format(ms);
const label = (x: number,y: number,s: string,size = 22,fill = "#edf0fa") => `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}">${xml(s)}</text>`;
const shell = (title: string, subtitle: string, color: string, inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="580" viewBox="0 0 1080 580" font-family="DejaVu Sans, sans-serif">
  <rect width="1080" height="580" rx="22" fill="#10121b"/><rect x="4" y="4" width="1072" height="572" rx="20" fill="none" stroke="${color}" stroke-opacity=".75" stroke-width="3"/>
  ${label(32,42,"7x Intelligence · BANCA SIMULADA",16,"#bf9dff")}${label(32,83,title.slice(0,58),29)}${label(32,113,subtitle.slice(0,92),17,"#a9aec9")}${inner}</svg>`;
const card = (x: number, name: string, value: string, color = "#edf0fa") => `<rect x="${x}" y="452" width="240" height="88" rx="11" fill="#191d2b"/>${label(x+16,480,name,15,"#a9aec9")}${label(x+16,518,value,24,color)}`;
function plot(from: number, to: number, low: number, high: number, points: readonly Position[], color: string, step = false) {
  const x = (t: number) => 76+930*(t-from)/Math.max(1,to-from);
  const y = (v: number) => 390-235*(v-low)/Math.max(.001,high-low);
  const grid = [0,.25,.5,.75,1].map(p => `<line x1="76" x2="1006" y1="${y(low+(high-low)*p)}" y2="${y(low+(high-low)*p)}" stroke="#323747"/>`).join("");
  const trace = points.map((p,i)=>i===0 ? `M ${x(p.time)} ${y(p.value)}` :
    step ? `H ${x(p.time)} V ${y(p.value)}` : `L ${x(p.time)} ${y(p.value)}`).join(" ");
  const path = trace ? `<path d="${trace}" fill="none" stroke="${color}" stroke-width="3" stroke-linejoin="round"/>` : "";
  const dot = (t: number,v: number,c: string) => `<circle cx="${x(t)}" cy="${y(v)}" r="7" fill="${c}" stroke="#10121b" stroke-width="2"/>`;
  return { x,y,dot,body:grid+path+label(76,424,time(from),14,"#a9aec9")+label(953,424,time(to),14,"#a9aec9") };
}

export function settlementChart(row: BankRow, phase: string, cashCents: number, history: readonly Tick[]) {
  const entryTime = row.quote_at ?? row.opened_at;
  const close = row.closed_at ?? row.opened_at;
  const entryPrice = 1/row.odds;
  const ticks = history.filter(point=>Number.isFinite(point.t)&&point.t<=close&&point.price>0&&point.price<1)
    .sort((a,b)=>a.t-b.t);
  const from = Math.min(entryTime,ticks[0]?.t ?? entryTime)-1000;
  const until = Math.max(close,entryTime+2000);
  const profit = row.returned_cents-STAKE_CENTS;
  const color = profit<0 ? "#fb6374" : "#49ddaa";
  const chart = plot(from,until,0,1,ticks.map(p=>({time:p.t,value:p.price})),color);
  const ending = row.state === "win" ? 1 : row.state === "loss" ? 0 : row.exit_odds ? 1/row.exit_odds : null;
  const endLabel = row.state === "win" ? "WIN" : row.state === "loss" ? "LOSS" : "SOLD";
  const guide = `<line x1="${chart.x(entryTime)}" x2="${chart.x(entryTime)}" y1="155" y2="390" stroke="#73cfff" stroke-dasharray="5 6"/>`;
  return shell(row.fixture,`${row.market} → ${row.pick} · Entrada ${phase}`,color,
    chart.body+guide+chart.dot(entryTime,entryPrice,"#73cfff")+
    (ending===null ? "" : chart.dot(close,ending,color))+
    label(76,143,ticks.length>=2 ? "Preço observado na Polymarket · chance implícita" : "Histórico parcial · marcadores da entrada e do encerramento",15,"#a9aec9")+
    label(20,162,"100%",12,"#a9aec9")+label(36,395,"0%",12,"#a9aec9")+
    card(32,`ENTRADA ${time(entryTime)}`,`odd ${row.odds.toFixed(2)}`,"#73cfff")+
    card(289,"STAKE",dollars(STAKE_CENTS))+card(546,`${endLabel} ${time(close)}`,dollars(profit),color)+card(803,"CAIXA APÓS",dollars(cashCents)));
}

type Daily = ReturnType<ReturnType<typeof openTelegramBank>["daily"]>;
export function dailyChart(day: string, data: Daily) {
  const values = data.points.map(p => p.cents);
  const low = Math.min(...values)-500, high = Math.max(...values)+500;
  const color = data.result<0 ? "#fb6374" : "#73cfff";
  const chart = plot(data.points[0]!.time,data.points.at(-1)!.time,low,high,data.points.map(p=>({time:p.time,value:p.cents})),color,true);
  return shell("Fechamento do dia",`${day} · Horário de Brasília · Saldo disponível`,color,chart.body+
    card(32,"CAIXA INICIAL",dollars(data.start))+card(289,"CAIXA FINAL",dollars(data.end))+
    card(546,"RESULTADO REALIZADO",dollars(data.result),color)+card(803,"ENCERRAMENTOS",`${data.won} W · ${data.lost} L · ${data.sold} S`));
}

export async function renderSevenXPng(svg: string) {
  const location = process.env.SEVENX_RESVG_PATH;
  if (!location) throw new Error("Renderizador não configurado");
  const { Resvg } = await import(location);
  return new Resvg(svg,{font:{loadSystemFonts:true,defaultFontFamily:"DejaVu Sans"}}).render().asPng() as Uint8Array;
}
