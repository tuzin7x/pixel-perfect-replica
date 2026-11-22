import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { promises as fs } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  validateStoredWalletAddress,
  addStoredWallet,
  removeStoredWallet,
  listStoredWallets,
  hasStoredWallet,
  updateWalletLabel,
  type StoredWallet,
} from "./wallet-storage";

let testWorkspace: string;
let testStorageDir: string;
let testStoragePath: string;

// Funções helper para manipular o estado de teste
async function cleanupTestStorage(): Promise<void> {
  await fs.rm(testStorageDir, { recursive: true, force: true });
}

async function ensureTestStorageDir(): Promise<void> {
  await fs.mkdir(testStorageDir, { recursive: true });
}

// Setup e teardown
beforeEach(async () => {
  testWorkspace = await fs.mkdtemp(join(tmpdir(), "7x-wallet-storage-"));
  testStorageDir = join(testWorkspace, ".dev", "wallets");
  testStoragePath = join(testStorageDir, "wallet-storage.json");
  vi.spyOn(process, "cwd").mockReturnValue(testWorkspace);
});

afterEach(async () => {
  vi.mocked(process.cwd).mockRestore();
  await fs.rm(testWorkspace, { recursive: true, force: true });
});

describe("validateStoredWalletAddress", () => {
  it("accepts valid Ethereum address", () => {
    expect(validateStoredWalletAddress("0x1234567890123456789012345678901234567890")).toBe(true);
    expect(validateStoredWalletAddress("0xabcdefABCDEF1234567890123456789012345678")).toBe(true);
    expect(validateStoredWalletAddress("0x0000000000000000000000000000000000000000")).toBe(true);
  });

  it("rejects invalid addresses", () => {
    expect(validateStoredWalletAddress("")).toBe(false);
    expect(validateStoredWalletAddress("0x123")).toBe(false);
    expect(validateStoredWalletAddress("1234567890123456789012345678901234567890")).toBe(false);
    expect(validateStoredWalletAddress("0xGHIJKLMNOPQRSTUVWXYZ12345678901234567890")).toBe(false);
    expect(validateStoredWalletAddress("0x123456789012345678901234567890123456789")).toBe(false); // 39 chars
    expect(validateStoredWalletAddress("0x12345678901234567890123456789012345678901")).toBe(false); // 41 chars
  });
});

describe("addStoredWallet", () => {
  it("adds a valid wallet with manual source", async () => {
    const wallet = await addStoredWallet("0x1234567890123456789012345678901234567890", {
      label: "Test Wallet",
      source: "manual",
    });

    expect(wallet).not.toBeNull();
    expect(wallet?.address).toBe("0x1234567890123456789012345678901234567890");
    expect(wallet?.label).toBe("Test Wallet");
    expect(wallet?.source).toBe("manual");
    expect(wallet?.createdAt).toBeDefined();
    expect(wallet?.updatedAt).toBeDefined();
  });

  it("adds a valid wallet with automatic source", async () => {
    const wallet = await addStoredWallet("0xabcdefabcdefabcdefabcdefabcdefabcdefabcd", {
      source: "automatic",
    });

    expect(wallet).not.toBeNull();
    expect(wallet?.source).toBe("automatic");
    expect(wallet?.label).toBeUndefined();
  });

  it("adds wallet with default manual source", async () => {
    const wallet = await addStoredWallet("0x1111111111111111111111111111111111111111");

    expect(wallet).not.toBeNull();
    expect(wallet?.source).toBe("manual");
  });

  it("normalizes address to lowercase", async () => {
    const wallet = await addStoredWallet("0xABCDEF1234567890123456789012345678901234");

    expect(wallet).not.toBeNull();
    expect(wallet?.address).toBe("0xabcdef1234567890123456789012345678901234");
  });

  it("rejects invalid address", async () => {
    await expect(
      addStoredWallet("invalid-address"),
    ).rejects.toThrow("Endereço Ethereum inválido");
  });

  it("prevents duplicate addresses (same case)", async () => {
    await addStoredWallet("0x1234567890123456789012345678901234567890");
    const duplicate = await addStoredWallet("0x1234567890123456789012345678901234567890");

    expect(duplicate).toBeNull();
  });

  it("prevents duplicate addresses (different case)", async () => {
    await addStoredWallet("0x1234567890123456789012345678901234567890");
    const duplicate = await addStoredWallet("0x1234567890123456789012345678901234567890".toUpperCase());

    expect(duplicate).toBeNull();
  });

  it("creates storage directory if it does not exist", async () => {
    await cleanupTestStorage();
    const wallet = await addStoredWallet("0x1234567890123456789012345678901234567890");

    expect(wallet).not.toBeNull();
    // Verifica que o diretório foi criado
    const dirExists = await fs
      .access(testStorageDir)
      .then(() => true)
      .catch(() => false);
    expect(dirExists).toBe(true);
  });
});

describe("listStoredWallets", () => {
  it("returns empty array when no wallets exist", async () => {
    const wallets = await listStoredWallets();
    expect(wallets).toEqual([]);
  });

  it("returns all stored wallets", async () => {
    await addStoredWallet("0x1234567890123456789012345678901234567890", {
      label: "Wallet 1",
    });
    await addStoredWallet("0xabcdefabcdefabcdefabcdefabcdefabcdefabcd", {
      label: "Wallet 2",
    });

    const wallets = await listStoredWallets();
    expect(wallets).toHaveLength(2);
    expect(wallets.some((w) => w.address === "0x1234567890123456789012345678901234567890")).toBe(true);
    expect(wallets.some((w) => w.address === "0xabcdefabcdefabcdefabcdefabcdefabcdefabcd")).toBe(true);
  });
});

describe("hasStoredWallet", () => {
  it("returns false for non-existent wallet", async () => {
    const exists = await hasStoredWallet("0x1234567890123456789012345678901234567890");
    expect(exists).toBe(false);
  });

  it("returns true for existing wallet", async () => {
    await addStoredWallet("0x1234567890123456789012345678901234567890");
    const exists = await hasStoredWallet("0x1234567890123456789012345678901234567890");
    expect(exists).toBe(true);
  });

  it("finds wallet with different case", async () => {
    await addStoredWallet("0x1234567890123456789012345678901234567890");
    const exists = await hasStoredWallet("0x1234567890123456789012345678901234567890".toUpperCase());
    expect(exists).toBe(true);
  });
});

describe("removeStoredWallet", () => {
  it("returns false for non-existent wallet", async () => {
    const removed = await removeStoredWallet("0x1234567890123456789012345678901234567890");
    expect(removed).toBe(false);
  });

  it("removes existing wallet", async () => {
    await addStoredWallet("0x1234567890123456789012345678901234567890");
    const removed = await removeStoredWallet("0x1234567890123456789012345678901234567890");

    expect(removed).toBe(true);
    const wallets = await listStoredWallets();
    expect(wallets).toHaveLength(0);
  });

  it("removes wallet with different case", async () => {
    await addStoredWallet("0x1234567890123456789012345678901234567890");
    const removed = await removeStoredWallet("0x1234567890123456789012345678901234567890".toUpperCase());

    expect(removed).toBe(true);
    const wallets = await listStoredWallets();
    expect(wallets).toHaveLength(0);
  });

  it("preserves other wallets after removal", async () => {
    await addStoredWallet("0x1234567890123456789012345678901234567890");
    await addStoredWallet("0xabcdefabcdefabcdefabcdefabcdefabcdefabcd");

    const removed = await removeStoredWallet("0x1234567890123456789012345678901234567890");

    expect(removed).toBe(true);
    const wallets = await listStoredWallets();
    expect(wallets).toHaveLength(1);
    expect(wallets[0]!.address).toBe("0xabcdefabcdefabcdefabcdefabcdefabcdefabcd");
  });
});

describe("updateWalletLabel", () => {
  it("returns null for non-existent wallet", async () => {
    const updated = await updateWalletLabel("0x1234567890123456789012345678901234567890", "New Label");
    expect(updated).toBeNull();
  });

  it("updates label of existing wallet", async () => {
    await addStoredWallet("0x1234567890123456789012345678901234567890", {
      label: "Old Label",
    });

    const updated = await updateWalletLabel("0x1234567890123456789012345678901234567890", "New Label");

    expect(updated).not.toBeNull();
    expect(updated?.label).toBe("New Label");
    expect(updated?.address).toBe("0x1234567890123456789012345678901234567890");
  });

  it("removes label when undefined", async () => {
    await addStoredWallet("0x1234567890123456789012345678901234567890", {
      label: "Old Label",
    });

    const updated = await updateWalletLabel("0x1234567890123456789012345678901234567890", undefined);

    expect(updated).not.toBeNull();
    expect(updated?.label).toBeUndefined();
  });

  it("updates timestamp on label change", async () => {
    await addStoredWallet("0x1234567890123456789012345678901234567890", {
      label: "Old Label",
    });

    const beforeUpdate = await listStoredWallets();
    const beforeUpdatedAt = beforeUpdate[0]!.updatedAt;

    // Espera um pouco para garantir que o timestamp muda
    await new Promise((resolve) => setTimeout(resolve, 10));

    await updateWalletLabel("0x1234567890123456789012345678901234567890", "New Label");

    const afterUpdate = await listStoredWallets();
    const afterUpdatedAt = afterUpdate[0]!.updatedAt;

    expect(afterUpdatedAt).not.toBe(beforeUpdatedAt);
  });
});

describe("corrupted file handling", () => {
  it("handles empty file gracefully", async () => {
    await ensureTestStorageDir();
    await fs.writeFile(testStoragePath, "", "utf-8");

    const wallets = await listStoredWallets();
    expect(wallets).toEqual([]);
  });

  it("handles invalid JSON gracefully", async () => {
    await ensureTestStorageDir();
    await fs.writeFile(testStoragePath, "not valid json {}", "utf-8");

    await expect(listStoredWallets()).rejects.toThrow("Falha ao carregar carteiras");
  });

  it("handles file with invalid structure", async () => {
    await ensureTestStorageDir();
    await fs.writeFile(testStoragePath, '{"version":1,"wallets":"not an array"}', "utf-8");

    await expect(listStoredWallets()).rejects.toThrow();
  });

  it("handles file with invalid wallet entries", async () => {
    await ensureTestStorageDir();
    const invalidFile = {
      version: 1,
      wallets: [
        {
          address: "0x1234567890123456789012345678901234567890",
          source: "manual",
          createdAt: "2026-01-01T00:00:00Z",
          updatedAt: "2026-01-01T00:00:00Z",
        },
        {
          address: "invalid",
          source: "manual",
          createdAt: "2026-01-01T00:00:00Z",
          updatedAt: "2026-01-01T00:00:00Z",
        },
      ],
    };
    await fs.writeFile(testStoragePath, JSON.stringify(invalidFile), "utf-8");

    // Deve carregar apenas as carteiras válidas
    const wallets = await listStoredWallets();
    expect(wallets).toHaveLength(1);
    expect(wallets[0]!.address).toBe("0x1234567890123456789012345678901234567890");
  });

  it("handles file with missing required fields", async () => {
    await ensureTestStorageDir();
    const invalidFile = {
      version: 1,
      wallets: [
        {
          address: "0x1234567890123456789012345678901234567890",
          // missing source, createdAt, updatedAt
        },
      ],
    };
    await fs.writeFile(testStoragePath, JSON.stringify(invalidFile), "utf-8");

    const wallets = await listStoredWallets();
    expect(wallets).toHaveLength(0);
  });
});

describe("atomic write", () => {
  it("creates temp file and renames on successful write", async () => {
    await addStoredWallet("0x1234567890123456789012345678901234567890");

    // Verifica que o arquivo final existe
    const fileExists = await fs
      .access(testStoragePath)
      .then(() => true)
      .catch(() => false);
    expect(fileExists).toBe(true);

    // Verifica que não sobraram arquivos temporários
    const dirContents = await fs.readdir(testStorageDir);
    const tempFiles = dirContents.filter((f) => f.startsWith(".wallet-storage.json.tmp"));
    expect(tempFiles).toHaveLength(0);
  });

  it("file content is valid JSON with correct structure", async () => {
    await addStoredWallet("0x1234567890123456789012345678901234567890", {
      label: "Test",
      source: "manual",
    });

    const content = await fs.readFile(testStoragePath, "utf-8");
    const data = JSON.parse(content);

    expect(data.version).toBe(1);
    expect(Array.isArray(data.wallets)).toBe(true);
    expect(data.wallets).toHaveLength(1);
    expect(data.wallets[0]!.address).toBe("0x1234567890123456789012345678901234567890");
    expect(data.wallets[0]!.label).toBe("Test");
    expect(data.wallets[0]!.source).toBe("manual");
  });
});
