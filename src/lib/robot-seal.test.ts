import { constants, createPublicKey, generateKeyPairSync, privateDecrypt } from "node:crypto";
import { describe, expect, it } from "vitest";
import { normalizeKey, sealForRobot } from "./robot-seal";

describe("seal for the Stockholm robot", () => {
  it("the robot (Node, RSA-OAEP SHA-256) opens what the browser sealed; nothing readable travels", async () => {
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 3072 });
    const spki = Buffer.from(createPublicKey(privateKey).export({ type: "spki", format: "der" })).toString("base64");
    const pk = "0x" + "ab".repeat(32);
    const sealed = await sealForRobot(spki, { privateKey: pk, funder: "0x" + "CD".repeat(20), signatureType: 1 });
    expect(sealed).not.toContain("abab");
    expect(sealed.length).toBeGreaterThanOrEqual(300);
    const opened = JSON.parse(privateDecrypt({ key: privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, Buffer.from(sealed, "base64")).toString("utf8"));
    expect(opened).toEqual({ k: pk, f: "0x" + "cd".repeat(20), s: 1 });
  });
  it("accepts a 64-hex key with or without 0x and refuses anything else", () => {
    expect(normalizeKey(" " + "AB".repeat(32) + " ")).toBe("0x" + "ab".repeat(32));
    expect(normalizeKey("0x123")).toBeNull();
  });
});
