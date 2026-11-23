import { useEffect, useRef, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CirclePlay, ExternalLink, Link2, LoaderCircle, RefreshCw, Video } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { getOfficialMatchStreams } from "@/lib/streams.functions";
import { getTwitchParentDomains, parseOfficialStream } from "@/lib/streams";

/** Streaming UI only: keeps official source validation and iframe behavior. */

export function StreamPanel({ matchId, officialUrl }: { matchId: string; officialUrl?: string | null }) {
  const [draftUrl, setDraftUrl] = useState("");
  const streamProvidedRef = useRef<string | null>(null);
  const [activeUrl, setActiveUrl] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [validation, setValidation] = useState<string | null>(null);
  const playerContainerRef = useRef<HTMLDivElement>(null);
  const [playerWidth, setPlayerWidth] = useState<number | null>(null);

  useEffect(() => {
    const element = playerContainerRef.current;
    if (!element) return;
    const updateWidth = () => setPlayerWidth(element.getBoundingClientRect().width);
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const fetchStreams = useServerFn(getOfficialMatchStreams);
  const lookup = useMutation({
    mutationFn: () => fetchStreams({ data: { matchId } }),
    onSuccess: (data) => {
      if (data.streams.length === 0) toast.info(data.note ?? "Nenhuma transmissão encontrada.");
      else toast.success("Transmissão encontrada! Escolha um canal abaixo.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Twitch checks the full iframe ancestry. Lovable's editor can wrap Preview
  // in another iframe hosted on lovable.dev, even if the app itself is lovable.app.
  const twitchParents = typeof window !== "undefined"
    ? getTwitchParentDomains(
        window.location.hostname,
        Array.from((window.location as Location & { ancestorOrigins?: DOMStringList }).ancestorOrigins ?? []),
        window.self !== window.top ? document.referrer : null,
      )
    : [];
  const stream = activeUrl ? parseOfficialStream(activeUrl, twitchParents) : null;
  const tooNarrowForTwitch = stream?.platform === "Twitch" && playerWidth !== null && playerWidth < 400;
  useEffect(()=>{
    if(!officialUrl || streamProvidedRef.current===officialUrl) return;
    if(!parseOfficialStream(officialUrl,twitchParents)) return;
    streamProvidedRef.current=officialUrl;
    setActiveUrl(officialUrl);
    setIsPlaying(true);
  },[officialUrl]);

  const activate = (url: string) => {
    const valid = parseOfficialStream(url, twitchParents);
    if (!valid) {
      setValidation("Cole um link HTTPS válido do YouTube, Twitch ou Kick.");
      return;
    }
    setValidation(null);
    setActiveUrl(valid.watchUrl);
    setIsPlaying(true);
  };

  return (
    <Card className="overflow-hidden border-border/80">
      <div className="flex h-9 items-center justify-between gap-2 border-b bg-muted/10 px-3">
        <span className="flex items-center gap-2 text-xs font-semibold"><Video className="size-3.5 text-primary"/>Transmissão ao vivo</span>
        <span className="text-[10px] text-muted-foreground">Twitch · YouTube · Kick</span>
      </div>
      <div className="p-2">
      <div ref={playerContainerRef} className="overflow-hidden rounded-lg border bg-[#070b10]">
        {isPlaying && stream?.embedUrl && !tooNarrowForTwitch ? (
          <div className="aspect-video min-h-[300px] w-full bg-black">
            <iframe
              key={stream.embedUrl}
              title={"Transmissão " + stream.platform}
              src={stream.embedUrl}
              className="h-full w-full"
              allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
              allowFullScreen
              loading="lazy"
              referrerPolicy="strict-origin-when-cross-origin"
            />
          </div>
        ) : (
          <div className="flex aspect-video min-h-[235px] w-full flex-col items-center justify-center gap-2 px-6 text-center">
            <div className="flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary">
              <CirclePlay className="size-5" />
            </div>
            <p className="font-semibold">{stream ? "Assista pelo canal oficial" : "Nenhuma transmissão selecionada"}</p>
            <p className="max-w-xs text-xs leading-5 text-muted-foreground">
              {tooNarrowForTwitch
                ? "A Twitch exige um player com pelo menos 400 px de largura. Abra em uma tela maior ou use o link oficial."
                : stream && !stream.embedUrl
                ? "A Twitch exige um domínio HTTPS válido para incorporar. Você ainda pode assistir pelo link oficial."
                : "Busque a transmissão informada pela PandaScore ou cole o link do canal oficial."}
            </p>
          </div>
        )}
      </div>
      {stream && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <Badge variant="info">{stream.platform}</Badge>
          <div className="flex items-center gap-2">
            {isPlaying && <Button size="sm" variant="outline" onClick={() => setIsPlaying(false)}>Parar player</Button>}
            {!isPlaying && stream.embedUrl &&
              <Button size="sm" variant="outline" onClick={() => setIsPlaying(true)}>Reproduzir</Button>}
            <Button size="sm" variant="outline" asChild>
              <a href={stream.watchUrl} rel="noopener noreferrer" target="_blank">
                Abrir oficial <ExternalLink className="ml-1 size-3.5" />
              </a>
            </Button>
          </div>
        </div>
      )}
      <details className="mt-2 rounded-md border border-border/70">
        <summary className="min-h-11 sm:min-h-0 cursor-pointer px-3 py-2 text-[11px] text-muted-foreground hover:text-foreground">Escolher outra transmissão</summary>
        <div className="space-y-2 border-t p-2">
      <Button
        type="button"
        variant="outline"
        className="w-full"
        disabled={lookup.isPending}
        onClick={() => lookup.mutate()}
      >
        {lookup.isPending ? <LoaderCircle className="mr-2 size-4 animate-spin" /> : <RefreshCw className="mr-2 size-4" />}
        Buscar transmissão desta partida
      </Button>
      {lookup.data?.streams.length ? (
        <div className="mt-3 space-y-1.5">
          <p className="text-xs text-muted-foreground">Canais informados pela fonte:</p>
          {lookup.data.streams.map((s) => (
            <button
              key={s.url}
              type="button"
              className="flex w-full items-center justify-between rounded-md border px-3 py-2 text-left text-sm hover:border-primary/60 hover:bg-muted/30"
              onClick={() => activate(s.url)}
            >
              <span className="truncate">{s.platform}{s.language ? " · " + s.language : ""}</span>
              <CirclePlay className="size-4 text-primary" />
            </button>
          ))}
        </div>
      ) : lookup.data?.note && (
        <p className="mt-2 text-xs text-muted-foreground">{lookup.data.note}</p>
      )}
      <form
        className="mt-4 flex flex-col gap-2 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault();
          activate(draftUrl);
        }}
      >
        <Input
          type="url"
          value={draftUrl}
          onChange={(event) => setDraftUrl(event.target.value)}
          placeholder="Link oficial: Twitch, YouTube ou Kick"
          aria-label="Link da transmissão oficial"
          className="min-w-0 sm:flex-1"
        />
        <Button type="submit" size="sm" variant="secondary" disabled={!draftUrl.trim()}>
          <Link2 className="mr-1 size-3.5" /> Assistir
        </Button>
      </form>
      {validation && <p role="alert" className="mt-2 text-xs text-destructive">{validation}</p>}
        </div>
      </details>
      </div>
    </Card>
  );
}
