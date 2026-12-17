/** The device's language tags, the preferred one first. */
export function deviceLanguages(): string[] {
  return [Intl.DateTimeFormat().resolvedOptions().locale];
}
