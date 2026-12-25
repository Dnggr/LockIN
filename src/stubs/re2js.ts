/**
 * Stands in for the regular expression library that Firestore brings for its "pipeline" queries (see vite.config.ts).
 * LockIN has none, and the real one is an eighth of the code loaded at start.
 */
export const RE2JS = {
  compile(): never {
    throw new Error('Firestore pipeline queries need re2js: remove its alias in vite.config.ts')
  },
}
