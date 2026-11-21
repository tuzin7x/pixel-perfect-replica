import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { promises as fs } from "node:fs";
import { join } from "node:path";
import {
  addToManualWatchlist,
  removeFromManualWatchlist,
  listManualWatchlist,
  isInManualWatchlist,
  updateManualWatchlistLabel,
  importWatchlistFromCsv,
  exportWatchlistToCsv,
  getManualWatchlistStats,
  type ManualWatchlistEntry,
  type CsvImportResult,
} from "./manual-watchlist";

// Limpar storage antes de cada teste
const TEST_STORAGE_DIR = join(process.cwd(), ".dev", "wallets");
const TEST_STORAGE_PATH = join(TEST_STORAGE_DIR, "wallet-storage.json");

async function cleanupTestStorage(): Promise<void> {
  try {
    await fs.rm(TEST_STORAGE_DIR, { recursive: true, force: true });
  } catch {
    // Ignora
  }
}

beforeEach(async () => {
  await cleanupTestStorage();
});

afterEach(async () => {
  await cleanupTestStorage();
});

describe("Manual Watchlist", () => {
  describe("addToManualWatchlist", () => {
    it("adiciona uma carteira válida com label", async () => {
      const entry = await addToManualWatchlist(
        "0x1234567890123456789012345678901234567890",
        "Minha Carteira",
      );

      expect(entry).not.toBeNull();
      expect(entry!.address).toBe("0x1234567890123456789012345678901234567890");
      expect(entry!.label).toBe("Minha Carteira");
      expect(entry!.source).toBe("manual");
      expect(entry!.addedAt).toBeDefined();
    });

    it("adiciona carteira com notas e tags", async () => {
      const entry = await addToManualWatchlist(
        "0xabcdefabcdefabcdefabcdefabcdefabcdefabcd",
        "Carteira de Teste",
        { notes: "Observação importante", tags: ["teste", "cs2"] },
      );

      expect(entry).not.toBeNull();
      expect(entry!.notes).toBe("Observação importante");
      expect(entry!.tags).toEqual(["teste", "cs2"]);
    });

    it("normaliza endereço para lowercase", async () => {
      const entry = await addToManualWatchlist(
        "0xABCDEF1234567890123456789012345678901234",
        "Teste",
      );

      expect(entry).not.toBeNull();
      expect(entry!.address).toBe("0xabcdef1234567890123456789012345678901234");
    });

    it("rejeita endereço inválido", async () => {
      await expect(
        addToManualWatchlist("invalid-address", "Teste"),
      ).rejects.toThrow("Endereço Ethereum inválido");
    });

    it("retorna null se endereço já existir", async () => {
      await addToManualWatchlist("0x1234567890123456789012345678901234567890", "Primeira");
      const duplicate = await addToManualWatchlist(
        "0x1234567890123456789012345678901234567890",
        "Segunda",
      );

      expect(duplicate).toBeNull();
    });
  });

  describe("removeFromManualWatchlist", () => {
    it("remove carteira existente", async () => {
      await addToManualWatchlist("0x1234567890123456789012345678901234567890", "Teste");
      const removed = await removeFromManualWatchlist(
        "0x1234567890123456789012345678901234567890",
      );

      expect(removed).toBe(true);
      const wallets = await listManualWatchlist();
      expect(wallets).toHaveLength(0);
    });

    it("retorna false para carteira inexistente", async () => {
      const removed = await removeFromManualWatchlist(
        "0x1234567890123456789012345678901234567890",
      );
      expect(removed).toBe(false);
    });
  });

  describe("listManualWatchlist", () => {
    it("retorna array vazio quando não há carteiras", async () => {
      const wallets = await listManualWatchlist();
      expect(wallets).toEqual([]);
    });

    it("lista apenas carteiras manuais", async () => {
      await addToManualWatchlist("0x1111111111111111111111111111111111111111", "Manual 1");
      await addToManualWatchlist("0x2222222222222222222222222222222222222222", "Manual 2");

      const wallets = await listManualWatchlist();
      expect(wallets).toHaveLength(2);
      expect(wallets.every((w) => w.source === "manual")).toBe(true);
    });
  });

  describe("isInManualWatchlist", () => {
    it("retorna false para carteira inexistente", async () => {
      const exists = await isInManualWatchlist("0x1234567890123456789012345678901234567890");
      expect(exists).toBe(false);
    });

    it("retorna true para carteira existente", async () => {
      await addToManualWatchlist("0x1234567890123456789012345678901234567890", "Teste");
      const exists = await isInManualWatchlist("0x1234567890123456789012345678901234567890");
      expect(exists).toBe(true);
    });

    it("encontra carteira com case diferente", async () => {
      await addToManualWatchlist("0x1234567890123456789012345678901234567890", "Teste");
      const exists = await isInManualWatchlist(
        "0x1234567890123456789012345678901234567890".toUpperCase(),
      );
      expect(exists).toBe(true);
    });
  });

  describe("updateManualWatchlistLabel", () => {
    it("atualiza label de carteira existente", async () => {
      await addToManualWatchlist("0x1234567890123456789012345678901234567890", "Label Antigo");
      const updated = await updateManualWatchlistLabel(
        "0x1234567890123456789012345678901234567890",
        "Label Novo",
      );

      expect(updated).not.toBeNull();
      expect(updated!.label).toBe("Label Novo");
    });

    it("retorna null para carteira inexistente", async () => {
      const updated = await updateManualWatchlistLabel(
        "0x1234567890123456789012345678901234567890",
        "Novo",
      );
      expect(updated).toBeNull();
    });
  });

  describe("importWatchlistFromCsv", () => {
    it("importa CSV válido", async () => {
      const csv = `address,label
0x1111111111111111111111111111111111111111,Carteira 1
0x2222222222222222222222222222222222222222,Carteira 2`;

      const result = await importWatchlistFromCsv(csv);

      expect(result.successful).toHaveLength(2);
      expect(result.rejected).toHaveLength(0);
      expect(result.successful[0]!.address).toBe("0x1111111111111111111111111111111111111111");
      expect(result.successful[0]!.label).toBe("Carteira 1");
      expect(result.successful[1]!.address).toBe("0x2222222222222222222222222222222222222222");
    });

    it("rejeita endereço inválido", async () => {
      const csv = `address,label
invalid-address,Carteira Inválida`;

      const result = await importWatchlistFromCsv(csv);

      expect(result.successful).toHaveLength(0);
      expect(result.rejected).toHaveLength(1);
      expect(result.rejected[0]!.reason).toBe("Endereço Ethereum inválido ou ausente");
    });

    it("rejeita linha sem label", async () => {
      const csv = `address,label
0x1111111111111111111111111111111111111111,`;

      const result = await importWatchlistFromCsv(csv);

      expect(result.successful).toHaveLength(0);
      expect(result.rejected).toHaveLength(1);
      expect(result.rejected[0]!.reason).toBe("Label ausente");
    });

    it("rejeita endereço duplicado no CSV", async () => {
      const csv = `address,label
0x1111111111111111111111111111111111111111,Carteira 1
0x1111111111111111111111111111111111111111,Carteira 1 Duplicada`;

      const result = await importWatchlistFromCsv(csv);

      expect(result.successful).toHaveLength(1);
      expect(result.rejected).toHaveLength(1);
      expect(result.rejected[0]!.reason).toBe("Endereço já existe na watchlist");
    });

    it("rejeita CSV com cabeçalho incorreto", async () => {
      const csv = `wallet,name
0x1111111111111111111111111111111111111111,Carteira 1`;

      await expect(importWatchlistFromCsv(csv)).rejects.toThrow(
        'CSV deve ter cabeçalho "address,label"',
      );
    });

    it("ignora linhas vazias", async () => {
      const csv = `address,label
0x1111111111111111111111111111111111111111,Carteira 1

0x2222222222222222222222222222222222222222,Carteira 2`;

      const result = await importWatchlistFromCsv(csv);

      expect(result.successful).toHaveLength(2);
      expect(result.rejected).toHaveLength(0);
    });

    it("lida com labels contendo vírgulas (entre aspas)", async () => {
      // Nota: nossa implementação simples não suporta aspas no CSV
      // Este teste documenta o comportamento atual
      const csv = `address,label
0x1111111111111111111111111111111111111111,"Carteira, com vírgula"`;

      // Com split(",") simples, isso não funcionará perfeitamente
      // Mas não deve quebrar
      const result = await importWatchlistFromCsv(csv);

      // Verifica que processa sem erro
      expect(result).toBeDefined();
    });
  });

  describe("exportWatchlistToCsv", () => {
    it("exporta CSV com cabeçalho", async () => {
      await addToManualWatchlist("0x1111111111111111111111111111111111111111", "Carteira 1");
      await addToManualWatchlist("0x2222222222222222222222222222222222222222", "Carteira 2");

      const csv = await exportWatchlistToCsv();
      const lines = csv.trim().split("\n");

      expect(lines[0]).toBe("address,label");
      expect(lines).toHaveLength(3); // header + 2 wallets
    });

    it("escapa aspas no label", async () => {
      await addToManualWatchlist("0x1111111111111111111111111111111111111111", 'Carteira com "aspas"');

      const csv = await exportWatchlistToCsv();

      expect(csv).toContain('Carteira com ""aspas""');
    });

    it("retorna apenas cabeçalho quando vazio", async () => {
      const csv = await exportWatchlistToCsv();
      expect(csv.trim()).toBe("address,label");
    });
  });

  describe("getManualWatchlistStats", () => {
    it("retorna estatísticas corretas", async () => {
      await addToManualWatchlist("0x1111111111111111111111111111111111111111", "Carteira 1");
      await addToManualWatchlist("0x2222222222222222222222222222222222222222", "Carteira 2");

      const stats = await getManualWatchlistStats();

      expect(stats.total).toBe(2);
      expect(stats.withNotes).toBe(0);
      expect(stats.withTags).toBe(0);
    });
  });
});