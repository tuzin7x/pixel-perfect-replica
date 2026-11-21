export function validateTerminalWallet(input: { address: string; alias?: string }) {
  if (
    !input ||
    typeof input.address !== "string" ||
    !/^0x[0-9a-f]{40}$/i.test(input.address.trim())
  )
    throw new Error("Informe um endereço de carteira válido (0x e 40 caracteres hexadecimais).");
  if (input.alias != null && (typeof input.alias !== "string" || input.alias.trim().length > 80))
    throw new Error("O apelido deve ter até 80 caracteres.");
  return { address: input.address.trim().toLowerCase(), alias: input.alias?.trim() || null };
}
