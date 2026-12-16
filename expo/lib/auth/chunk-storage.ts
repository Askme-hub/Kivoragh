/** A small transactional adapter for OS encrypted key/value storage.
 * SecureStore may reject large payloads on older phones, so session JSON is split into short pieces.
 * No token, password or session is written to AsyncStorage or browser storage.
 */
export interface Vault {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}
type Slot = "a" | "b";
type Manifest = { slot: Slot; count: number };
const LIMIT = 128;
const CHUNK = 450; // <= 1800 UTF-8 bytes per chunk, including astral characters

function countOf(value: string | null): number | null {
  if (value === null || !/^\d{1,3}$/.test(value)) return null;
  const n = Number(value);
  return n > 0 && n <= LIMIT ? n : null;
}
function parseMeta(raw: string | null): Manifest | null {
  if (raw === null) return null;
  const data = JSON.parse(raw) as Partial<Manifest>;
  if ((data.slot !== "a" && data.slot !== "b") || !Number.isInteger(data.count) || (data.count ?? 0) < 1 || (data.count ?? 0) > LIMIT) throw new Error("Secure session metadata is invalid");
  return { slot: data.slot, count: data.count! };
}
export function createChunkStorage(vault: Vault): Vault {
  let tail: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = tail.then(fn, fn);
    tail = next.catch(() => {});
    return next;
  };
  const indexKey = (key: string, slot: Slot) => `${key}.${slot}.size`;
  const pieceKey = (key: string, slot: Slot, n: number) => `${key}.${slot}.${n}`;
  const manifestKey = (key: string) => `${key}.active`;
  async function erase(key: string, slot: Slot) {
    const size = countOf(await vault.getItem(indexKey(key, slot)));
    for (let i = 0; i < (size ?? 0); i++) await vault.removeItem(pieceKey(key, slot, i));
    await vault.removeItem(indexKey(key, slot));
  }
  return {
    getItem: (key) => serial(async () => {
      const meta = parseMeta(await vault.getItem(manifestKey(key)));
      if (!meta) return null;
      const pieces: string[] = [];
      for (let i = 0; i < meta.count; i++) {
        const part = await vault.getItem(pieceKey(key, meta.slot, i));
        if (part === null) throw new Error("Secure session is incomplete");
        pieces.push(part);
      }
      return pieces.join("");
    }),
    setItem: (key, value) => serial(async () => {
      const chars = Array.from(value);
      const pieces: string[] = [];
      for (let i = 0; i < chars.length; i += CHUNK) pieces.push(chars.slice(i, i + CHUNK).join(""));
      if (!pieces.length) pieces.push("");
      if (pieces.length > LIMIT) throw new Error("Secure session is too large");
      const previous = parseMeta(await vault.getItem(manifestKey(key)));
      const slot: Slot = previous?.slot === "a" ? "b" : "a";
      await erase(key, slot);
      await vault.setItem(indexKey(key, slot), String(pieces.length));
      try {
        for (let i = 0; i < pieces.length; i++) await vault.setItem(pieceKey(key, slot, i), pieces[i]);
        // Publish only after the new encrypted generation is complete.
        await vault.setItem(manifestKey(key), JSON.stringify({ slot, count: pieces.length }));
      } catch (error) {
        await erase(key, slot).catch(() => {});
        throw error;
      }
      if (previous) await erase(key, previous.slot).catch(() => {});
    }),
    removeItem: (key) => serial(async () => {
      // No previous session can be reconstructed after the manifest is deleted.
      await vault.removeItem(manifestKey(key));
      await erase(key, "a");
      await erase(key, "b");
    }),
  };
}
