/**
 * Random number generation abstraction.
 *
 * The engine is authoritative over outcomes (§12.9). Production uses a
 * crypto-backed RNG; tests inject a seeded RNG for determinism so that the same
 * inputs always produce the same outputs (Phase 1 acceptance).
 */

export interface Rng {
  /** Returns a float in [0, 1). */
  next(): number;
  /** Returns an integer in [min, max] inclusive. */
  int(min: number, max: number): number;
}

/** Deterministic RNG based on mulberry32. Seedable and reproducible. */
export class SeededRng implements Rng {
  private state: number;

  constructor(seed: number) {
    // Ensure a non-zero 32-bit state.
    this.state = (seed >>> 0) || 0x9e3779b9;
  }

  next(): number {
    this.state = (this.state + 0x6d2b79f5) | 0;
    let t = this.state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  int(min: number, max: number): number {
    if (max < min) {
      throw new Error(`SeededRng.int: max (${max}) < min (${min})`);
    }
    const span = max - min + 1;
    return min + Math.floor(this.next() * span);
  }
}

/** Crypto-backed RNG for production use. */
export class CryptoRng implements Rng {
  next(): number {
    const buf = new Uint32Array(1);
    globalThis.crypto.getRandomValues(buf);
    return buf[0]! / 4294967296;
  }

  int(min: number, max: number): number {
    if (max < min) {
      throw new Error(`CryptoRng.int: max (${max}) < min (${min})`);
    }
    const span = max - min + 1;
    return min + Math.floor(this.next() * span);
  }
}
