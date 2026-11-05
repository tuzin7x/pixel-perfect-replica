import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
const mutation = vi.hoisted(() => ({ mutate: vi.fn(), isPending: false }));
vi.mock("@/lib/use-social", () => ({
  useUploadAvatar: () => mutation,
  useProfileCard: vi.fn(),
  avatarUrl: (path: string | null) => (path ? `https://example.test/${path}` : null),
}));
vi.mock("@/lib/use-arena-status", () => ({ useArenaStatus: vi.fn() }));
vi.mock("@/lib/use-my-arena-picks", () => ({ useMyArenaPicks: vi.fn() }));
import { ProfilePhotoEditor } from "./profile-photo-editor";
import { UserAvatar } from "./user-avatar";
import { RANKS } from "@/lib/arena/rules";
const props = { avatarId: "mira", avatarPath: "existing.png", rank: RANKS[0]!, ready: true };
afterEach(() => {
  cleanup();
  mutation.isPending = false;
  mutation.mutate.mockClear();
});
describe("profile/ranks photo editor", () => {
  it("shows the uploaded portrait and sends native file selections through the shared upload", () => {
    render(<ProfilePhotoEditor {...props} />);
    expect(screen.getByRole("presentation")).toHaveAttribute(
      "src",
      "https://example.test/existing.png",
    );
    const file = new File(["image"], "mobile.jpg", { type: "image/jpeg" });
    const input = screen.getByLabelText("Escolher foto do computador ou celular");
    expect(input).toHaveAttribute("accept", "image/png,image/jpeg,image/webp");
    fireEvent.change(input, { target: { files: [file] } });
    expect(mutation.mutate).toHaveBeenCalledWith(file);
    fireEvent.click(screen.getByRole("button", { name: "Remover foto do perfil" }));
    expect(mutation.mutate).toHaveBeenLastCalledWith(null);
  });
  it("prevents uploads without a created profile or when the backend is unavailable", () => {
    const { rerender } = render(<ProfilePhotoEditor {...props} disabled />);
    expect(screen.getByRole("button", { name: "Trocar foto" })).toBeDisabled();
    expect(screen.getByText("Crie seu perfil para enviar uma foto.")).toBeInTheDocument();
    rerender(<ProfilePhotoEditor {...props} ready={false} />);
    expect(screen.getByRole("button", { name: "Trocar foto" })).toBeDisabled();
    expect(screen.getByText("O envio de foto está indisponível no momento.")).toBeInTheDocument();
  });
  it("disables upload and removal together while a photo mutation is active", () => {
    mutation.isPending = true;
    render(<ProfilePhotoEditor {...props} />);
    expect(screen.getByLabelText("Escolher foto do computador ou celular")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Remover foto do perfil" })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("Aguarde a atualização da foto.");
  });
  it("uses the preset if an image fails and recovers when a different photo is supplied", () => {
    const { rerender, container } = render(
      <UserAvatar avatarId="mira" avatarPath="broken.png" rank={null} />,
    );
    fireEvent.error(container.querySelector("img")!);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("svg")).not.toBeNull();
    rerender(<UserAvatar avatarId="mira" avatarPath="new.png" rank={null} />);
    expect(container.querySelector("img")).toHaveAttribute("src", "https://example.test/new.png");
  });
});
