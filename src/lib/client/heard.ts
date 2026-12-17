import { speechDetector, type Sensitivity } from "./quiet";

/**
 * Far more ready to hear something than the watch for silence: a murmur or a
 * breath counts. A piece is only ever left out when not even that was heard.
 */
const ANYTHING: Sensitivity = { least: 0.05, aboveRoom: 0.04, holdMs: 200 };

/** What the log knows about one piece while it is being recorded. */
export type OpenPiece = { heard: boolean };

/**
 * Remembers, for each piece of a recording, whether the microphone heard any
 * sound in it. Speech recognition, handed a piece of near silence, may write
 * sentences nobody said; such a piece is better not sent at all.
 *
 * Only a microphone that has heard speech before can be trusted with its
 * silence: one that hears nothing at all, or a level meter that is missing,
 * must never cost a word. So a piece only counts as silent once speech was
 * heard in an earlier piece or earlier in this one.
 */
export class HeardLog {
  private speech = speechDetector();
  private sound = speechDetector(ANYTHING);
  private open: OpenPiece = { heard: false };
  private proven = false;
  private pieces = new WeakMap<Blob, { heard: boolean; proven: boolean }>();

  /** A new piece begins. Pass what this returns to `file` once its audio is there. */
  begin(): OpenPiece {
    this.open = { heard: false };
    return this.open;
  }

  /** One loudness reading (0 to 1), every 100 ms while recording. */
  listen(loudness: number): void {
    if (this.speech(loudness)) this.proven = true;
    if (this.sound(loudness)) this.open.heard = true;
  }

  /** The audio of a finished piece. */
  file(piece: OpenPiece, audio: Blob): void {
    this.pieces.set(audio, { heard: piece.heard, proven: this.proven });
  }

  /** True only for a piece in which a microphone known to hear speech heard nothing at all. */
  silent(audio: Blob): boolean {
    const known = this.pieces.get(audio);
    return Boolean(known && known.proven && !known.heard);
  }
}
