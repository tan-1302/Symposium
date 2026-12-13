export interface ClipboardLike {
  writeText(text: string): Promise<void>;
}

/** Copies original LaTeX; returns false when no clipboard is available. */
export async function copyLatex(
  latex: string,
  clipboard: ClipboardLike | undefined = typeof navigator !== "undefined"
    ? navigator.clipboard
    : undefined,
): Promise<boolean> {
  if (!clipboard) return false;
  try {
    await clipboard.writeText(latex);
    return true;
  } catch {
    return false;
  }
}
