import { describe, it, expect } from "vitest";
import { generateRoomCode } from "./room-code.js";

describe("generateRoomCode", () => {
  it("produces codes of the requested length", () => {
    expect(generateRoomCode()).toHaveLength(6);
    expect(generateRoomCode(4)).toHaveLength(4);
  });

  it("avoids visually ambiguous characters", () => {
    for (let i = 0; i < 200; i += 1) {
      const code = generateRoomCode();
      expect(code).toMatch(/^[A-HJ-NP-Z2-9]+$/);
      expect(code).not.toMatch(/[01ILO]/);
    }
  });

  it("is reasonably unique across many draws", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 1000; i += 1) seen.add(generateRoomCode());
    // Collisions should be extremely rare with 31^6 space.
    expect(seen.size).toBeGreaterThan(995);
  });
});
