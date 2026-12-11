import { Recorder } from "./recorder";

/**
 * The microphone for one short conversation. It stays open between answers
 * and hands back what was recorded.
 */
export class Mic {
  private recorder: Recorder;
  private pieces: Blob[] = [];

  constructor(options: { whisper?: boolean } = {}) {
    this.recorder = new Recorder(options);
  }

  /** Asks for the microphone. Call from a tap. */
  open(): Promise<void> {
    return this.recorder.open();
  }

  /** Starts recording. `onPiece` receives each finished piece, to store it right away. */
  async start(onPiece?: (audio: Blob) => void): Promise<void> {
    // After the app was in the background, the microphone has to be opened again.
    await this.recorder.open();
    this.pieces = [];
    this.recorder.start((audio) => {
      this.pieces.push(audio);
      onPiece?.(audio);
    });
  }

  /** Stops recording and returns the pieces. */
  async stop(): Promise<Blob[]> {
    await this.recorder.stop();
    return this.pieces;
  }

  readonly level = (): number => this.recorder.level();

  close(): Promise<void> {
    return this.recorder.close();
  }
}
