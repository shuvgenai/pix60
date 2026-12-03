/** Strip *word* asterisks — returns plain string for Instagram captions etc. */
export function stripMarkup(text: string): string {
  return text.replace(/\*([^*]+)\*/g, '$1')
}
