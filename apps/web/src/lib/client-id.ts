/**
 * Stable per-device client identity.
 *
 * Persisted in localStorage so a device that refreshes or reconnects presents
 * the same id and the server reuses its participant instead of creating a
 * duplicate. Keyed per room + role so a player and a central display opened on
 * the same machine stay distinct.
 */

function randomId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `c_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

export function getClientId(key: string): string {
  const storageKey = `epicweaver:clientId:${key}`;
  try {
    const existing = localStorage.getItem(storageKey);
    if (existing) return existing;
    const id = randomId();
    localStorage.setItem(storageKey, id);
    return id;
  } catch {
    // localStorage unavailable (private mode): fall back to an ephemeral id.
    return randomId();
  }
}
