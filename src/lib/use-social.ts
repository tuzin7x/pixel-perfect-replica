import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { getMyProfileCard, listMyNotifications, markNotificationsRead, setMyAvatarPath } from "@/lib/social.functions";
import { AVATAR_MAX_BYTES, AVATAR_TYPES, avatarPathFor } from "@/lib/social/community";
import { unreadCount } from "@/lib/social/notifications";

export const PROFILE_CARD_KEY = ["profile_card_v1"] as const;
export const NOTIFICATIONS_KEY = ["notifications_v1"] as const;
export const AVATAR_UPLOAD_KEY = ["profile_photo_upload"] as const;

/** Identity changes must reach the menu, Arena ranking and community together. */
export function refreshProfileSurfaces(qc: ReturnType<typeof useQueryClient>) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: PROFILE_CARD_KEY }),
    qc.invalidateQueries({ queryKey: ["arena_lb_v1"] }),
    qc.invalidateQueries({ queryKey: ["community_v1"] }),
  ]);
}

/** Public URL of an uploaded profile photo (bucket "avatars" is public-read). */
export function avatarUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  return supabase.storage.from("avatars").getPublicUrl(path).data.publicUrl;
}

export function useProfileCard() {
  const fetch = useServerFn(getMyProfileCard);
  return useQuery({ queryKey: PROFILE_CARD_KEY, queryFn: () => fetch(), staleTime: 60_000, retry: 1 });
}

/** Upload a photo from the user's computer to "avatars/<uid>/..." and save its path. */
export function useUploadAvatar() {
  const save = useServerFn(setMyAvatarPath);
  const qc = useQueryClient();
  const activeUploads = useIsMutating({ mutationKey: AVATAR_UPLOAD_KEY });
  const mutation = useMutation({
    mutationKey: AVATAR_UPLOAD_KEY,
    mutationFn: async (file: File | null) => {
      if (file === null) {
        await save({ data: { path: null } });
        return null;
      }
      if (!(file.type in AVATAR_TYPES)) throw new Error("Use uma imagem PNG, JPG ou WEBP.");
      if (file.size > AVATAR_MAX_BYTES) throw new Error("A imagem precisa ter até 2 MB.");
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id;
      if (!uid) throw new Error("Entre na sua conta para trocar a foto.");
      const path = avatarPathFor(uid, file.type, crypto.randomUUID());
      if (!path) throw new Error("Arquivo inválido.");
      const up = await supabase.storage.from("avatars").upload(path, file, { contentType: file.type, upsert: false, cacheControl: "3600" });
      if (up.error) throw new Error("Não foi possível enviar a foto. A função pode ainda não estar ativa no servidor.");
      await save({ data: { path } });
      return path;
    },
    onSuccess: async (path) => {
      // Refetch with the current session; an older upload must never patch a
      // different account's profile after sign-out/account switching.
      await refreshProfileSurfaces(qc);
      toast.success(path ? "Foto de perfil atualizada." : "Voltou para o avatar padrão.");
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : "Não foi possível trocar a foto."),
  });
  return { ...mutation, isPending: mutation.isPending || activeUploads > 0 };
}

export function useNotifications() {
  const fetch = useServerFn(listMyNotifications);
  const q = useQuery({ queryKey: NOTIFICATIONS_KEY, queryFn: () => fetch(), staleTime: 60_000, refetchInterval: 120_000, retry: 1 }); // picks are recorded every ~4 min (DB incident 2026-11-09)
  return { ...q, unread: unreadCount(q.data?.items ?? []) };
}

export function useMarkNotificationsRead() {
  const mark = useServerFn(markNotificationsRead);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[] | "all") => mark({ data: { ids } }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: NOTIFICATIONS_KEY }),
  });
}
