/**
 * Normalização de dados vindos de provedores diferentes, para que a mesma
 * equipe/partida não seja duplicada entre fontes.
 */
import type { SeriesFormat } from "@/lib/engine/series";

/** Slug estável: minúsculas, sem acentos, só [a-z0-9-]. */
export function slugify(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const TEAM_SUFFIXES = /\b(esports?|gaming|team|clan|club)\b/g;

/** Chave de comparação de nomes de equipe ("Team Vitality" ≈ "Vitality"). */
export function teamMatchKey(name: string): string {
  const base = slugify(name).replace(/-/g, " ").replace(TEAM_SUFFIXES, " ");
  return base.replace(/\s+/g, " ").trim().replace(/ /g, "-");
}

/** Converte variações ("bo3", "Best of 3", 3) no formato oficial. Retorna null se desconhecido. */
export function normalizeFormat(raw: string | number | null | undefined): SeriesFormat | null {
  if (raw == null) return null;
  const s = String(raw).toLowerCase().replace(/\s+/g, "");
  const m = s.match(/^(?:bo|bestof)?([135])$/);
  if (!m) return null;
  return `BO${m[1]}` as SeriesFormat;
}

/**
 * Converte uma data de provedor para ISO UTC. Datas sem fuso são rejeitadas
 * (retorna null) para evitar interpretar horário local como UTC.
 */
export function toUtcIso(raw: string | number | Date | null | undefined): string | null {
  if (raw == null || raw === "") return null;
  if (typeof raw === "string" && !/(z|[+-]\d{2}:?\d{2})$/i.test(raw.trim()) && /\d{2}:\d{2}/.test(raw)) {
    return null;
  }
  const d = raw instanceof Date ? raw : new Date(typeof raw === "number" && raw < 1e12 ? raw * 1000 : raw);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
