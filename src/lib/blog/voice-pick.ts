// Pure, dependency-free (tested with `node --test`). Do not add imports here.

export interface VoiceLike {
  name: string
  lang: string
}

const FEMALE = /female|zira|samantha|serena|karen|susan|hazel|heera|neerja|veena|aria|jenny|sara|moira|tessa|fiona|kajal/i

const norm = (l: string) => l.replace(/_/g, '-').toLowerCase()

/**
 * Pick the best browser voice for an accent (e.g. 'en-GB'): a female-named voice of exactly that
 * locale when there is one (`exact: true`), else any voice of that locale (`exact: false`), else null.
 */
export function pickVoice<T extends VoiceLike>(voices: T[], lang: string): { voice: T | null; exact: boolean } {
  const same = voices.filter(v => norm(v.lang) === norm(lang))
  const female = same.find(v => FEMALE.test(v.name))
  if (female) return { voice: female, exact: true }
  if (same.length > 0) return { voice: same[0], exact: false }
  return { voice: null, exact: false }
}
