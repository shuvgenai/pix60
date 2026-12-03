// Pure, dependency-free (tested with `node --test`). Do not add imports here.

export const CLAP_CAP = 50

/** 999 -> "999", 1000 -> "1K", 15900 -> "15.9K". */
export function formatClaps(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K` : String(n)
}

/** One more clap for a visitor already at `current`, never past `cap`. */
export function applyClap(current: number, cap: number = CLAP_CAP): { count: number; added: boolean } {
  const cur = Number.isFinite(current) && current > 0 ? Math.floor(current) : 0
  if (cur >= cap) return { count: cap, added: false }
  return { count: cur + 1, added: true }
}
