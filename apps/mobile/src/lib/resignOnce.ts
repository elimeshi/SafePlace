/**
 * Signed media URLs expire (SIGNED_URL_TTL_SECONDS), and <Image> never re-signs
 * on its own. On a load error, ask the server for a fresh URL once per original
 * uri: a fresh URL that fails too is not retried (no loops), and when the server
 * serves none (now filtered, or no longer visible) nothing is applied.
 */
export function resignOnce(
  tried: Set<string>,
  uri: string,
  resign: () => Promise<string | null>,
  apply: (fresh: string) => void
): void {
  if (tried.has(uri)) return;
  tried.add(uri);
  resign().then(
    (fresh) => {
      if (fresh) apply(fresh);
    },
    () => undefined
  );
}
