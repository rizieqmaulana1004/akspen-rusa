import { describe, expect, it } from "vitest";
import {
  botTokenEnvLine,
  maskBotToken,
  normalizeAkspenBotToken,
  validateBotTokenInput,
} from "./botToken";

describe("botToken", () => {
  it("normalisasi respons panel", () => {
    expect(
      normalizeAkspenBotToken({
        configured: true,
        source: "panel",
        token: "abc",
      }),
    ).toEqual({ configured: true, source: "panel", token: "abc" });
    expect(normalizeAkspenBotToken(null)).toBeNull();
    expect(normalizeAkspenBotToken({ configured: true })).toBeNull();
    expect(
      normalizeAkspenBotToken({ configured: false, source: "x", token: "" })
        ?.source,
    ).toBe("");
  });

  it("validasi token manual", () => {
    expect(validateBotTokenInput("token-bot-1234567890")).toBe("");
    expect(validateBotTokenInput("pendek")).not.toBe("");
    expect(validateBotTokenInput("ada spasi di token ini")).not.toBe("");
  });

  it("mask + baris env", () => {
    expect(maskBotToken("")).toBe("Belum ada token");
    expect(maskBotToken("abc")).toBe("•••");
    expect(botTokenEnvLine("abc")).toBe('$env:AKSPEN_BOT_TOKEN="abc"');
  });
});
