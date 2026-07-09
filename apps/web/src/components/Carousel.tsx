import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * A browsable, scroll-snapping carousel of large cards — the reusable selector
 * behind archetype and ancestry choice. Kept deliberately generic so it can grow
 * into the graphically rich end state (artwork, parallax, animated emblems)
 * without touching callers: swap what `renderCard` returns.
 *
 * Focus (which card is centered) is internal; selection (the committed choice)
 * is controlled by the parent via `selectedKey` / `onSelect`.
 */
export interface CarouselProps<T> {
  items: T[];
  keyOf: (item: T) => string;
  renderCard: (item: T, state: { selected: boolean; focused: boolean }) => ReactNode;
  selectedKey?: string;
  onSelect: (item: T) => void;
  /** Accessible label for the whole control. */
  label?: string;
}

export function Carousel<T>({
  items,
  keyOf,
  renderCard,
  selectedKey,
  onSelect,
  label,
}: CarouselProps<T>) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState(() => {
    const i = items.findIndex((it) => keyOf(it) === selectedKey);
    return i >= 0 ? i : 0;
  });

  // Keep focus in range if the item list changes.
  useEffect(() => {
    setFocus((f) => Math.min(Math.max(0, f), Math.max(0, items.length - 1)));
  }, [items.length]);

  // Center the focused card whenever it changes.
  useEffect(() => {
    const track = trackRef.current;
    const card = track?.children[focus] as HTMLElement | undefined;
    card?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [focus]);

  function move(delta: number) {
    setFocus((f) => Math.min(items.length - 1, Math.max(0, f + delta)));
  }

  return (
    <div className="carousel" role="group" aria-label={label}>
      <div className="carousel-viewport">
        <button
          type="button"
          className="carousel-arrow left"
          onClick={() => move(-1)}
          disabled={focus === 0}
          aria-label="Previous"
        >
          ‹
        </button>
        <div className="carousel-track" ref={trackRef}>
          {items.map((item, i) => {
            const selected = keyOf(item) === selectedKey;
            return (
              <button
                key={keyOf(item)}
                type="button"
                className={`carousel-card${selected ? " selected" : ""}${i === focus ? " focused" : ""}`}
                onClick={() => {
                  setFocus(i);
                  onSelect(item);
                }}
              >
                {renderCard(item, { selected, focused: i === focus })}
                {selected && <span className="carousel-check" aria-hidden>✓</span>}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          className="carousel-arrow right"
          onClick={() => move(1)}
          disabled={focus === items.length - 1}
          aria-label="Next"
        >
          ›
        </button>
      </div>
      <div className="carousel-dots">
        {items.map((item, i) => (
          <button
            key={keyOf(item)}
            type="button"
            className={`carousel-dot${i === focus ? " active" : ""}${keyOf(item) === selectedKey ? " chosen" : ""}`}
            onClick={() => setFocus(i)}
            aria-label={`Go to ${i + 1}`}
          />
        ))}
      </div>
    </div>
  );
}
