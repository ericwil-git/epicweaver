import { useState } from "react";
import type { DiceSource } from "@epicweaver/shared-types";

export interface DicePanelProps {
  onRoll: (faces: number, value: number | undefined, source: DiceSource) => void;
}

/**
 * Dice UI (§20.2). Roll a digital d20 (server is authoritative) or enter a
 * physical die value the engine validates.
 */
export function DicePanel({ onRoll }: DicePanelProps) {
  const [physical, setPhysical] = useState("");
  const [lastDigital, setLastDigital] = useState<number | null>(null);

  function rollDigital() {
    // Local preview only; the server re-rolls authoritatively for digital.
    const preview = 1 + Math.floor(Math.random() * 20);
    setLastDigital(preview);
    onRoll(20, undefined, "digital");
  }

  function submitPhysical() {
    const value = Number.parseInt(physical, 10);
    if (!Number.isFinite(value) || value < 1 || value > 20) return;
    onRoll(20, value, "physical");
    setPhysical("");
  }

  return (
    <section className="dice">
      <h3>Dice</h3>
      <div className="dice-row">
        <button type="button" onClick={rollDigital}>
          🎲 Roll d20
        </button>
        {lastDigital !== null && <span className="dice-preview">~{lastDigital}</span>}
      </div>
      <div className="dice-row">
        <input
          inputMode="numeric"
          value={physical}
          onChange={(e) => setPhysical(e.target.value.replace(/\D/g, ""))}
          placeholder="Physical d20"
          maxLength={2}
        />
        <button
          type="button"
          onClick={submitPhysical}
          disabled={!physical || Number.parseInt(physical, 10) > 20}
        >
          Enter
        </button>
      </div>
    </section>
  );
}
