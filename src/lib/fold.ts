/** Longer than this, a text starts folded: about four lines on a phone. */
const FOLD_CHARS = 200;
/** A text of more lines than this starts folded, however short each line. */
const FOLD_LINES = 4;

/** Whether a text is long enough to start folded, showing only its first lines. */
export const needsFold = (text: string): boolean =>
  text.length > FOLD_CHARS || text.split("\n").length > FOLD_LINES;
