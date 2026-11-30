/**
 * Step 2 of the double confirm (phase-5a decision 5, invariant #7): the
 * confirm button enables only when the user typed exactly `word`. Surrounding
 * whitespace is ignored (mobile keyboards append a space after a suggestion);
 * anything else — a partial word, an inner space, extra letters — is no match.
 */
export function isTypedConfirmMatch(input: string, word: string): boolean {
  return word.length > 0 && input.trim() === word;
}
