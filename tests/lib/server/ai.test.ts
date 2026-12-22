import { beforeEach, describe, expect, it, vi } from "vitest";

/** Answers the fake Claude gives, in order; an Error is thrown instead. */
const answers: unknown[] = [];
const requests: { model: string; fallbacks?: unknown }[] = [];
const usage: { model: string }[] = [];

vi.mock("@anthropic-ai/sdk", () => {
  class AnthropicError extends Error {}
  class APIError extends AnthropicError {}
  class Anthropic {
    static AnthropicError = AnthropicError;
    static APIError = APIError;
    beta = {
      messages: {
        parse: vi.fn(async (params: { model: string; fallbacks?: unknown }) => {
          requests.push(params);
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
  usage.length = 0;
  vi.stubEnv("ANTHROPIC_API_KEY", "test");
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
});
