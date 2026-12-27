/** A pack as the list shows it. `supersededBy` is the successor's slug, not
 *  its id, because the list only ever displays it. */
export interface PackSummary {
  slug: string;
  name: string;
  version: string;
  /** The edition's language; every row from before 029 is `en`. */
  locale: string;
  importedAt: string;
  supersededBy: string | null;
  /** As the pack declares them; most homebrew has neither. */
  license: string | null;
  attribution: string | null;
  /** Written by the player in the app, so it can be edited here. */
  isOwn: boolean;
}
