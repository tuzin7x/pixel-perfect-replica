import { ExternalLink } from "lucide-react";

/** "Ver na Polymarket" (owner 2026-11-24): opens the official event page of this game in a new tab. */
export function PolymarketLink({ url, className = "" }: { url: string | null | undefined; className?: string }) {
  if (!url || !/^https:\/\/polymarket\.com\/event\/[\w-]{3,200}/.test(url)) return null;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer"
      className={"inline-flex items-center gap-1.5 rounded-lg border border-[#2e5cff]/60 bg-[#2e5cff]/10 px-3 text-xs font-bold text-[#8fa8ff] hover:bg-[#2e5cff]/20 " + className}>
      <ExternalLink className="size-3.5" aria-hidden="true" /> Ver na Polymarket
    </a>
  );
}
