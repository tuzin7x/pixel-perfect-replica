import { FlaskConical } from "lucide-react";
import { INTEGRITY_MODEL_VERSION, SIGNAL_WEIGHT, type IntegrityAnalysis, type SignalKey } from "@/lib/engine/match-integrity";
import { friendlyCard } from "./terminal-friendly";

/** Normal explanations to weigh against each signal (seção 13 Anomaly Lab: hipóteses alternativas). */
const ALTERNATIVE: Partial<Record<SignalKey, string>> = {
  volume_surge: "Partidas grandes atraem mais dinheiro perto do início; notícias e transmissões também.",
  one_sided: "Um favorito claro concentra compras naturalmente.",
  concentration: "Poucos apostadores grandes (\"baleias\") dominam mercados pequenos sem nenhuma informação especial.",
  underdog_money: "Apostadores de valor compram azarões quando acham o preço barato.",
  price_move: "Notícia pública (escalação, substituto, problema técnico) move o preço legitimamente.",
  late_timing: "Muita gente só aposta nos minutos finais, quando a escalação é confirmada.",
  fresh_wallets: "Carteiras novas também são pessoas começando a usar a Polymarket.",
  cross_market: "Quem aposta na série costuma repetir a leitura nos mapas.",
  map_divergence: "O veto de mapas favorece times diferentes em cada mapa.",
  wallet_alignment: "Grandes carteiras podem só seguir o mesmo consenso público.",
  reversals: "Traders encerram posições para realizar lucro ou cortar perda.",
  live_contrarian: "No ao vivo, apostas contra o placar podem ser só busca de preço barato.",
};

export function AnomalyLab({ a }: { a: IntegrityAnalysis }) {
  if (!a.lab) return null;
  const sum = a.signals.reduce((s, g) => s + g.contribution, 0);
  return (
    <section className={friendlyCard} aria-label="Laboratório do índice">
      <details>
        <summary className="flex cursor-pointer items-center gap-2 font-bold"><FlaskConical className="size-4" aria-hidden="true" /> Laboratório do índice: a conta completa</summary>
        <p className="mt-2 text-sm text-muted-foreground">Regra versionada <b>{INTEGRITY_MODEL_VERSION}</b> (pré-registrada). O índice parte de um valor baixo, soma a contribuição de cada sinal (peso × força) e um bônus quando 3 ou mais sinais centrais são fortes, e passa pela curva logística para ficar entre 0 e 100.</p>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[34rem] text-left text-sm">
            <thead className="text-xs text-muted-foreground"><tr><th className="py-1">Sinal</th><th>Peso</th><th>Força</th><th>Contribuição</th><th>Explicação normal a considerar</th></tr></thead>
            <tbody>
              <tr className="border-t border-border/60"><td className="py-1">Ponto de partida</td><td colSpan={2}>—</td><td>{a.lab.prior.toFixed(2)}</td><td className="text-xs text-muted-foreground">A maioria das partidas é normal.</td></tr>
              {a.signals.map((s) => (
                <tr key={s.key} className="border-t border-border/60 align-top">
                  <td className="py-1">{s.label}</td>
                  <td>{SIGNAL_WEIGHT[s.key].toFixed(1)}</td>
                  <td>{Math.round(s.strength * 100)}%</td>
                  <td className={s.contribution < 0 ? "text-emerald-300" : ""}>{s.contribution >= 0 ? "+" : ""}{s.contribution.toFixed(2)}</td>
                  <td className="text-xs text-muted-foreground">{ALTERNATIVE[s.key] ?? "Sinal que reduz a suspeita."}</td>
                </tr>
              ))}
              <tr className="border-t border-border/60"><td className="py-1">Bônus de combinação ({a.lab.strongCore} sinais centrais fortes)</td><td colSpan={2}>—</td><td>+{a.lab.synergy.toFixed(2)}</td><td /></tr>
              <tr className="border-t border-border font-semibold"><td className="py-1">Soma (escala logística)</td><td colSpan={2}>—</td><td>{a.lab.z.toFixed(2)}</td><td className="text-xs font-normal text-muted-foreground">{a.lab.prior.toFixed(2)} + {sum.toFixed(2)} + {a.lab.synergy.toFixed(2)}</td></tr>
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-sm">Índice = 100 / (1 + e<sup>−{a.lab.z.toFixed(2)}</sup>) = <b>{a.lab.rawScore.toFixed(1)}</b>{a.lab.cappedThin ? " → limitado a 19 porque o dinheiro observado é pouco" : ""} → <b>{a.score}/100</b>.</p>
        <p className="mt-2 text-xs text-muted-foreground">Falsos positivos conhecidos: favoritos muito claros, notícias de escalação, carteiras grandes isoladas e mercados com pouca liquidez. O índice mede o quanto o fluxo foge do normal; não é a probabilidade de manipulação e não prova nada sozinho.</p>
      </details>
    </section>
  );
}
