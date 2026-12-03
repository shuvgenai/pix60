import path from 'node:path'

/** True only when `target` is strictly below `base` (not base itself, not a sibling sharing a prefix, no ../). */
export function isInside(base: string, target: string): boolean {
  const rel = path.relative(path.resolve(base), path.resolve(target))
  return rel !== '' && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel)
}

/** A single safe path segment (job id etc.): letters, digits, dot, dash, underscore; never "." / "..". */
export function isSafeId(id: string): boolean {
  return /^[A-Za-z0-9._-]{1,128}$/.test(id) && id !== '.' && id !== '..'
}
