import { beforeEach, describe, expect, it, vi } from "vitest";

/** Answers the fake Claude gives, in order; an Error is thrown instead. */
const answers: unknown[] = [];
const requests: { model: string; fallbacks?: unknown }[] = [];
/** The limit each request was sent with, in the same order. */
const limits: ({ signal?: AbortSignal } | undefined)[] = [];
const usage: { model: string }[] = [];

vi.mock("@anthropic-ai/sdk", () => {
  class AnthropicError extends Error {}
  class APIError extends AnthropicError {}
  class Anthropic {
    static AnthropicError = AnthropicError;
    static APIError = APIError;
    beta = {
      messages: {
        parse: vi.fn(async (params: { model: string; fallbacks?: unknown }, options?: { signal?: AbortSignal }) => {
          requests.push(params);
          limits.push(options);
          const answer = answers.shift();
          if (answer instanceof Error) throw answer;
          return answer;
        }),
      },
    };
  }
  return { default: Anthropic };
});
vi.mock("@anthropic-ai/sdk/helpers/beta/zod", () => ({ betaZodOutputFormat: () => ({ type: "json_schema" }) }));
vi.mock("@/lib/server/usage", () => ({ recordUsage: (entry: { model: string }) => usage.push(entry) }));

type Ai = typeof import("@/lib/server/ai");
let ai: Ai;
let Anthropic: { AnthropicError: new (message: string) => Error; APIError: new (message: string) => Error };

const reply = (stop_reason: string, parsed_output: unknown, model = "claude-sonnet-5-6") => ({
  model,
  stop_reason,
  usage: { input_tokens: 10, output_tokens: 5 },
  parsed_output,
});
const ask = () => ai.nextQuestion({ transcript: "Ich war am Meer.", followUps: [], nightNote: "" });

beforeEach(async () => {
  answers.length = 0;
  requests.length = 0;
  limits.length = 0;
  usage.length = 0;
  vi.stubEnv("ANTHROPIC_API_KEY", "test");
  vi.stubEnv("CLAUDE_FOLLOW_UP_MODEL", "claude-sonnet-5-6");
  vi.stubEnv("CLAUDE_ENTRY_MODEL", "claude-opus-5-6");
  vi.resetModules();
  ai = await import("@/lib/server/ai");
  Anthropic = (await import("@anthropic-ai/sdk")).default as unknown as typeof Anthropic;
});

describe("structured answers from Claude", () => {
  it("asks the follow-up questions with Sonnet 5.6 and a fallback for refusals", async () => {
    answers.push(reply("end_turn", { fertig: false, frage: "Wie war das Wasser?" }));
    expect(await ask()).toBe("Wie war das Wasser?");
    expect(requests[0]).toMatchObject({ model: "claude-sonnet-5-6", fallbacks: "default" });
  });

  it("tries once more when the answer did not match the schema, and notes both", async () => {
    answers.push(reply("schema_enforcement_failed", null), reply("end_turn", { fertig: false, frage: "Wer war da?" }));
    expect(await ask()).toBe("Wer war da?");
    expect(requests).toHaveLength(2);
    expect(usage).toHaveLength(2);
  });

  it("gives up after the second answer that does not match", async () => {
    answers.push(reply("schema_enforcement_failed", null), reply("schema_enforcement_failed", null));
    expect(await ask()).toBeNull();
    expect(requests).toHaveLength(2);
  });

  it("treats JSON that cannot be read like an answer that did not match", async () => {
    answers.push(new Anthropic.AnthropicError("Failed to parse structured output"));
    answers.push(new Anthropic.AnthropicError("Failed to parse structured output"));
    expect(await ask()).toBeNull();
    expect(requests).toHaveLength(2);
  });

  it("does not hide errors of the API itself", async () => {
    answers.push(new Anthropic.APIError("overloaded"));
    await expect(ask()).rejects.toThrow("overloaded");
    expect(requests).toHaveLength(1);
  });

  it("uses nothing from a refusal", async () => {
    answers.push(reply("refusal", { fertig: false, frage: "halb" }));
    expect(await ask()).toBeNull();
    expect(requests).toHaveLength(1);
  });

  it("writes the weekly review with Opus 5.6", async () => {
    answers.push(
      reply("end_turn", { zusammenfassung: "Z", nachtuebung: "N", frage: "F" }, "claude-opus-5-6"),
    );
    const opening = await ai.weekOpening({
      dreams: [],
      previousCount: 0,
      newSigns: [],
      recurringSigns: [],
      nights: [],
    } as unknown as Parameters<Ai["weekOpening"]>[0]);
    expect(opening).toEqual({ summary: "Z", exercise: "N", question: "F" });
    expect(requests[0].model).toBe("claude-opus-5-6");
    expect(usage[0].model).toBe("claude-opus-5-6");
  });

  it("gives writing more time than a question, and still less than its route has", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    answers.push(reply("end_turn", { zusammenfassung: "Z", nachtuebung: "N", frage: "F" }, "claude-opus-5-6"));
    await ai.weekOpening({
      dreams: [],
      previousCount: 0,
      newSigns: [],
      recurringSigns: [],
      nights: [],
    } as unknown as Parameters<Ai["weekOpening"]>[0]);
    expect(timeout).toHaveBeenCalledWith(100_000);
    expect(limits[0]?.signal).toBe(timeout.mock.results[0].value);
    timeout.mockRestore();
  });

  it("uses one limit for both tries", async () => {
    answers.push(reply("schema_enforcement_failed", null), reply("end_turn", { fertig: false, frage: "Wer war da?" }));
    await ask();
    expect(limits[0]?.signal).toBeDefined();
    expect(limits[1]?.signal).toBe(limits[0]?.signal);
  });

  it("never waits for an answer without a limit: a route is cut off after a fixed time", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    answers.push(reply("end_turn", { fertig: false, frage: "Wie war das Wasser?" }));
    await ask();
    // A question must come quickly: the browser gives up after 45 seconds.
    expect(timeout).toHaveBeenCalledWith(30_000);
    expect(limits[0]?.signal).toBe(timeout.mock.results[0].value);
    timeout.mockRestore();
  });
});

describe("which model does the work", () => {
  it("is whatever the setting names, with no name of its own in the code", async () => {
    vi.stubEnv("CLAUDE_FOLLOW_UP_MODEL", "claude-neu-1");
    answers.push(reply("end_turn", { fertig: false, frage: "Wie war das Wasser?" }, "claude-neu-1"));
    await ask();
    expect(requests[0].model).toBe("claude-neu-1");
  });

  it("is never guessed: without the setting the call fails and names it", async () => {
    vi.stubEnv("CLAUDE_FOLLOW_UP_MODEL", "");
    await expect(ask()).rejects.toThrow("Einstellung CLAUDE_FOLLOW_UP_MODEL fehlt");
    expect(requests).toHaveLength(0);
  });

  it("fails the same way for writing and for listening", async () => {
    vi.stubEnv("CLAUDE_ENTRY_MODEL", " ");
    vi.stubEnv("GEMINI_TRANSCRIBE_MODEL", "");
    const facts = { dreams: [], previousCount: 0, newSigns: [], recurringSigns: [], nights: [] };
    await expect(ai.weekOpening(facts as unknown as Parameters<Ai["weekOpening"]>[0])).rejects.toThrow(
      "Einstellung CLAUDE_ENTRY_MODEL fehlt",
    );
    await expect(ai.transcribe(Buffer.from("x"), "audio/mp4")).rejects.toThrow("Einstellung GEMINI_TRANSCRIBE_MODEL fehlt");
  });
});

describe("the words of a recording", () => {
  it("takes an empty answer for silence when the model ended of its own accord", () => {
    expect(ai.spokenText({ text: "", candidates: [{ finishReason: "STOP" }] })).toBe("");
    expect(ai.spokenText({ candidates: [{}] })).toBe("");
  });

  it("does not take it for silence when the model gave no answer at all", () => {
    expect(() => ai.spokenText({})).toThrow("nicht gelesen");
    expect(() => ai.spokenText({ candidates: [] })).toThrow("nicht gelesen");
  });

  it("returns what was said", () => {
    expect(ai.spokenText({ text: " Ich war am Meer. ", candidates: [{ finishReason: "STOP" }] })).toBe("Ich war am Meer.");
  });

  it("does not take a blocked recording for silence, or it would be thrown away", () => {
    expect(() => ai.spokenText({ promptFeedback: { blockReason: "PROHIBITED_CONTENT" } })).toThrow("nicht gelesen");
    expect(() => ai.spokenText({ text: "", candidates: [{ finishReason: "SAFETY" }] })).toThrow("nicht gelesen");
    expect(() => ai.spokenText({ candidates: [{ finishReason: "MAX_TOKENS" }] })).toThrow("nicht gelesen");
  });

  it("keeps the words that came before an answer was cut off", () => {
    expect(ai.spokenText({ text: "Ich war am", candidates: [{ finishReason: "MAX_TOKENS" }] })).toBe("Ich war am");
  });
});
