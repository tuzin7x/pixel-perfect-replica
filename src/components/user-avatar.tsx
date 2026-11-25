import { useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Camera, LogOut, Settings, ShieldCheck, Trash2 } from "lucide-react";
import { FramedAvatar } from "@/components/arena-emblems";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { type AvatarId, type RankDef } from "@/lib/arena/rules";
import { avatarUrl, useProfileCard, useUploadAvatar } from "@/lib/use-social";
import { cn } from "@/lib/utils";

/** Photo (if uploaded) or preset icon, framed by the user's rank color. */
export function UserAvatar({
  size = 40,
  avatarId,
  avatarPath,
  rank,
  className,
}: {
  size?: number;
  avatarId: string;
  avatarPath: string | null;
  rank: RankDef | null;
  className?: string;
}) {
  const url = avatarUrl(avatarPath);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (!url || url === failedUrl)
    return <FramedAvatar avatarId={avatarId as AvatarId} rank={rank} size={size} />;
  const c = rank ? `var(--rank-${rank.id})` : "var(--border)";
  const t = rank?.tier ?? 0;
  return (
    <img
      src={url}
      alt=""
      width={size}
      height={size}
      onError={() => setFailedUrl(url)}
      className={cn("shrink-0 rounded-full object-cover", className)}
      style={{
        width: size,
        height: size,
        boxShadow: [
          `0 0 0 2px ${c}`,
          t >= 7 ? `0 0 0 4px var(--background), 0 0 0 5.5px ${c}` : "",
          t >= 9 ? `0 0 18px color-mix(in oklab, ${c} 55%, transparent)` : "",
        ]
          .filter(Boolean)
          .join(", "),
      }}
    />
  );
}

/** Identity, photo and account controls for the private header. */
export function ProfileMenu({
  email,
  isAdmin,
  isOwner = false,
  canAdministrate = isOwner,
  onSignOut,
}: {
  email: string | null;
  isAdmin: boolean;
  isOwner?: boolean;
  canAdministrate?: boolean;
  onSignOut: () => void;
}) {
  const card = useProfileCard().data;
  const upload = useUploadAvatar();
  const file = useRef<HTMLInputElement>(null);
  const nick = card?.nickname ?? (email ? email.split("@")[0]! : "Conta");

  return (
    <Popover>
      <PopoverTrigger className="flex min-h-11 items-center gap-2.5 rounded-full p-1 pr-2 outline-none hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring">
        <span className="sr-only">Abrir perfil de {nick}</span>
        <UserAvatar
          size={38}
          avatarId={card?.avatarId ?? "mira"}
          avatarPath={card?.avatarPath ?? null}
          rank={null}
        />
        <span className="hidden max-w-[11rem] truncate text-sm font-bold md:inline">{nick}</span>
        {isAdmin && (
          <span className="ml-2 hidden rounded border px-1.5 py-0.5 text-[10px] font-semibold sm:inline">{isOwner ? "Owner" : canAdministrate ? "Admin" : "Mod"}</span>
        )}
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-[min(340px,calc(100vw-1rem))] overflow-hidden border-primary/30 p-0"
      >
        <div className="flex items-center gap-4 bg-surface p-5">
          <span className="relative">
            <UserAvatar
              size={60}
              avatarId={card?.avatarId ?? "mira"}
              avatarPath={card?.avatarPath ?? null}
              rank={null}
            />
            <button
              type="button"
              onClick={() => file.current?.click()}
              disabled={upload.isPending || !card?.nickname || !card.photoReady}
              aria-label="Trocar foto de perfil"
              title={
                card?.photoReady === false
                  ? "Foto de perfil ainda não ativada no servidor"
                  : "Trocar foto de perfil"
              }
              className="absolute -bottom-1 -right-1 flex size-8 items-center justify-center rounded-full border-2 border-popover bg-primary text-primary-foreground disabled:opacity-50"
            >
              <Camera className="size-4" aria-hidden="true" />
            </button>
            <input
              ref={file}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              aria-label="Escolher foto do computador ou celular"
              onChange={(event) => {
                const photo = event.target.files?.[0];
                if (photo && !upload.isPending) upload.mutate(photo);
                event.target.value = "";
              }}
            />
          </span>
          <p className="flex min-w-0 items-center font-display text-lg font-extrabold">
            <span className="truncate">{nick}</span>
            {isAdmin && (
              <span className="ml-2 rounded border px-1.5 py-0.5 text-[10px] font-semibold">
                {isOwner ? "Owner" : canAdministrate ? "Admin" : "Mod"}
              </span>
            )}
          </p>
        </div>
        {card?.avatarPath && (
          <button
            type="button"
            disabled={upload.isPending}
            onClick={() => upload.mutate(null)}
            className="mx-5 my-2 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground disabled:opacity-50"
          >
            <Trash2 className="size-3" aria-hidden="true" /> Remover foto
          </button>
        )}
        <nav aria-label="Atalhos do perfil" className="border-t border-border/70 p-2 text-sm">
          <Link
            to="/configuracoes"
            className="flex h-10 items-center gap-3 rounded-md px-3 hover:bg-surface"
          >
            <Settings className="size-4 text-primary" /> Configurações
          </Link>
          {canAdministrate && (
            <Link
              to="/admin"
              className="flex h-10 items-center gap-3 rounded-md px-3 hover:bg-surface"
            >
              <ShieldCheck className="size-4 text-primary" /> Administração
            </Link>
          )}
          <button
            type="button"
            onClick={onSignOut}
            className="flex h-10 w-full items-center gap-3 rounded-md px-3 text-destructive hover:bg-surface"
          >
            <LogOut className="size-4" /> Sair
          </button>
        </nav>
      </PopoverContent>
    </Popover>
  );
}
