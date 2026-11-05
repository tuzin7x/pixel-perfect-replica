import type { ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  upload: vi.fn(),
  user: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("sonner", () => ({ toast: { success: mocks.success, error: mocks.error } }));
vi.mock("@/lib/social.functions", () => ({
  setMyAvatarPath: mocks.save,
  getMyProfileCard: vi.fn(),
  listMyNotifications: vi.fn(),
  markNotificationsRead: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { getUser: mocks.user }, storage: { from: () => ({ upload: mocks.upload }) } },
}));
import { PROFILE_CARD_KEY, useUploadAvatar } from "./use-social";
const uid = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
function setup() {
  mocks.save.mockResolvedValue({ ok: true });
  mocks.upload.mockResolvedValue({ error: null });
  mocks.user.mockResolvedValue({ data: { user: { id: uid } } });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  client.setQueryData(PROFILE_CARD_KEY, {
    nickname: "Jogador",
    avatarId: "mira",
    avatarPath: "old.jpg",
    photoReady: true,
  });
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return {
    ...renderHook(() => ({ page: useUploadAvatar(), menu: useUploadAvatar() }), { wrapper }),
    client,
    invalidate,
  };
}
afterEach(() => vi.clearAllMocks());
describe("shared profile photo mutations", () => {
  it("uses the existing own-user storage path and refreshes menu, ranking and community after saving", async () => {
    const { result, client, invalidate } = setup();
    const file = new File(["image"], "photo.png", { type: "image/png" });
    await act(async () => {
      await result.current.page.mutateAsync(file);
    });
    const path = mocks.upload.mock.calls[0]![0];
    expect(path).toMatch(new RegExp(`^${uid}/[a-f0-9-]+\\.png$`));
    expect(mocks.upload).toHaveBeenCalledWith(path, file, {
      contentType: "image/png",
      upsert: false,
      cacheControl: "3600",
    });
    expect(mocks.save).toHaveBeenCalledWith({ data: { path } });
    expect(client.getQueryState(PROFILE_CARD_KEY)?.isInvalidated).toBe(true);
    expect(invalidate.mock.calls.map(([arg]) => arg?.queryKey)).toEqual([
      ["profile_card_v1"],
      ["arena_lb_v1"],
      ["community_v1"],
    ]);
  });
  it("clears the saved path when returning to a preset, without uploading another object", async () => {
    const { result, client } = setup();
    await act(async () => {
      await result.current.page.mutateAsync(null);
    });
    expect(mocks.save).toHaveBeenCalledWith({ data: { path: null } });
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(client.getQueryState(PROFILE_CARD_KEY)?.isInvalidated).toBe(true);
  });
  it("blocks both editing surfaces while either upload is saving", async () => {
    const { result } = setup();
    let finish!: (value: unknown) => void;
    mocks.save.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    act(() => result.current.page.mutate(new File(["image"], "photo.jpg", { type: "image/jpeg" })));
    await waitFor(() => expect(mocks.save).toHaveBeenCalled());
    expect(result.current.page.isPending).toBe(true);
    expect(result.current.menu.isPending).toBe(true);
    await act(async () => {
      finish({ ok: true });
    });
    await waitFor(() => expect(result.current.menu.isPending).toBe(false));
  });
  it.each([
    new File(["svg"], "photo.svg", { type: "image/svg+xml" }),
    new File([new Uint8Array(2 * 1024 * 1024 + 1)], "big.jpg", { type: "image/jpeg" }),
  ])("rejects an unsupported or oversized file before accessing storage", async (file) => {
    const { result, client } = setup();
    await act(async () => {
      await expect(result.current.page.mutateAsync(file)).rejects.toThrow();
    });
    expect(mocks.user).not.toHaveBeenCalled();
    expect(mocks.upload).not.toHaveBeenCalled();
    expect(mocks.save).not.toHaveBeenCalled();
    expect(client.getQueryData(PROFILE_CARD_KEY)).toMatchObject({ avatarPath: "old.jpg" });
  });
  it("keeps the previous photo and reports an error if saving the uploaded path fails", async () => {
    const { result, client } = setup();
    mocks.save.mockRejectedValue(new Error("Perfil indisponível"));
    await act(async () => {
      await expect(
        result.current.page.mutateAsync(new File(["image"], "photo.webp", { type: "image/webp" })),
      ).rejects.toThrow("Perfil indisponível");
    });
    expect(client.getQueryData(PROFILE_CARD_KEY)).toMatchObject({ avatarPath: "old.jpg" });
    expect(mocks.success).not.toHaveBeenCalled();
    expect(mocks.error).toHaveBeenCalled();
  });
  it("cannot attach a previous account's photo to the next account's cached profile", async () => {
    const { result, client } = setup();
    let finish!: (value: unknown) => void;
    mocks.save.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    act(() => result.current.page.mutate(new File(["image"], "photo.jpg", { type: "image/jpeg" })));
    await waitFor(() => expect(mocks.save).toHaveBeenCalled());
    client.clear();
    client.setQueryData(PROFILE_CARD_KEY, {
      nickname: "OutraConta",
      avatarId: "alvo",
      avatarPath: "other-user.jpg",
      photoReady: true,
    });
    await act(async () => {
      finish({ ok: true });
    });
    await waitFor(() => expect(mocks.success).toHaveBeenCalled());
    expect(client.getQueryData(PROFILE_CARD_KEY)).toMatchObject({
      nickname: "OutraConta",
      avatarPath: "other-user.jpg",
    });
  });
});
