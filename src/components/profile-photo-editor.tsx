import { useId, useRef } from "react";
import { Camera, ImagePlus, LoaderCircle, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/user-avatar";
import { useUploadAvatar } from "@/lib/use-social";
import type { RankDef } from "@/lib/arena/rules";

/** Same authenticated upload as the profile menu; no second storage pathway. */
export function ProfilePhotoEditor({
  avatarId,
  avatarPath,
  rank,
  ready,
  disabled = false,
}: {
  avatarId: string;
  avatarPath: string | null;
  rank: RankDef | null;
  ready: boolean;
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null),
    helpId = useId();
  const upload = useUploadAvatar();
  const blocked = disabled || !ready || upload.isPending;
  return (
    <div className="flex shrink-0 flex-col items-center gap-4">
      <div className="relative p-1">
        <UserAvatar size={112} avatarId={avatarId} avatarPath={avatarPath} rank={rank} />
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={blocked}
          aria-label={avatarPath ? "Trocar foto de perfil" : "Enviar foto de perfil"}
          aria-describedby={helpId}
          className="absolute -bottom-1 -right-1 flex size-10 items-center justify-center rounded-full border-[3px] border-card bg-primary text-primary-foreground shadow-lg transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card disabled:cursor-not-allowed disabled:opacity-50"
        >
          {upload.isPending ? (
            <LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
          ) : (
            <Camera className="size-4" aria-hidden="true" />
          )}
        </button>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="sr-only"
        disabled={blocked}
        aria-label="Escolher foto do computador ou celular"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file && !blocked) upload.mutate(file);
          e.target.value = "";
        }}
      />
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          disabled={blocked}
          onClick={() => input.current?.click()}
        >
          <ImagePlus className="size-3.5" aria-hidden="true" />
          {upload.isPending ? "Atualizando…" : avatarPath ? "Trocar foto" : "Enviar foto"}
        </Button>
        {avatarPath && (
          <button
            type="button"
            disabled={blocked}
            onClick={() => upload.mutate(null)}
            aria-label="Remover foto do perfil"
            className="flex size-8 items-center justify-center rounded-md text-muted-foreground transition hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            title="Usar avatar do sistema"
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
      <p
        id={helpId}
        className="max-w-48 text-center text-[11px] leading-4 text-muted-foreground"
        role={upload.isPending ? "status" : undefined}
      >
        {upload.isPending
          ? "Aguarde a atualização da foto."
          : disabled
            ? "Crie seu perfil para enviar uma foto."
            : !ready
              ? "O envio de foto está indisponível no momento."
              : "Do computador ou celular. PNG, JPG ou WEBP, até 2 MB."}
      </p>
    </div>
  );
}
