import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const env = vi.hoisted(() => ({
  ANTHROPIC_API_KEY: undefined as string | undefined,
  GEMINI_API_KEY: "test-gemini",
  GEMINI_MODEL: "configured-model",
}));
vi.mock("@/lib/env/server", () => ({ serverEnv: env }));
import {
  callConfiguredImageProvider,
  callConfiguredProvider,
} from "./providers";
const image = { mediaType: "image/png" as const, data: "synthetic-base64" };
afterEach(() => {
  vi.unstubAllGlobals();
  env.ANTHROPIC_API_KEY = undefined;
  env.GEMINI_MODEL = "configured-model";
});
describe("configured image provider", () => {
  it("bounds school-summary thinking only for the supported Gemini model", async () => {
    const mock = vi
      .fn()
      .mockImplementation(async () =>
        Response.json({
          candidates: [
            {
              finishReason: "STOP",
              content: { parts: [{ text: '{"items":[]}' }] },
            },
          ],
        }),
      );
    vi.stubGlobal("fetch", mock);
    env.GEMINI_MODEL = "gemini-2.5-flash";
    await callConfiguredProvider(
      "report",
      8192,
      undefined,
      { type: "object" },
      1024,
    );
    expect(
      JSON.parse(mock.mock.calls[0][1].body).generationConfig.thinkingConfig,
    ).toEqual({ thinkingBudget: 1024 });
    await callConfiguredImageProvider("Read table", image);
    expect(
      JSON.parse(mock.mock.calls[1][1].body).generationConfig.thinkingConfig,
    ).toBeUndefined();
    env.GEMINI_MODEL = "configured-model";
    await callConfiguredProvider(
      "report",
      8192,
      undefined,
      { type: "object" },
      1024,
    );
    expect(
      JSON.parse(mock.mock.calls[2][1].body).generationConfig.thinkingConfig,
    ).toBeUndefined();
  });
  it("sends inline image bytes to the existing Gemini provider", async () => {
    const mock = vi.fn().mockResolvedValue(
      Response.json({
        candidates: [
          {
            finishReason: "STOP",
            content: { parts: [{ text: '{"status":"readable"}' }] },
          },
        ],
      }),
    );
    vi.stubGlobal("fetch", mock);
    expect(await callConfiguredImageProvider("Read table", image)).toBe(
      '{"status":"readable"}',
    );
    const body = JSON.parse(mock.mock.calls[0][1].body);
    expect(body.contents[0].parts).toContainEqual({
      inlineData: { mimeType: "image/png", data: "synthetic-base64" },
    });
    expect(body.generationConfig.maxOutputTokens).toBe(8192);
    expect(body.generationConfig.responseMimeType).toBe("application/json");
    expect(body.generationConfig.responseJsonSchema.required).toContain(
      "facts",
    );
  });
  it("sends image blocks to Anthropic when it is the configured provider", async () => {
    env.ANTHROPIC_API_KEY = "test-anthropic";
    const mock = vi.fn().mockResolvedValue(
      Response.json({
        stop_reason: "end_turn",
        content: [{ type: "text", text: "result" }],
      }),
    );
    vi.stubGlobal("fetch", mock);
    expect(await callConfiguredImageProvider("Read table", image)).toBe(
      "result",
    );
    expect(
      JSON.parse(mock.mock.calls[0][1].body).messages[0].content[0],
    ).toEqual({
      type: "image",
      source: {
        type: "base64",
        media_type: "image/png",
        data: "synthetic-base64",
      },
    });
    expect(
      JSON.parse(mock.mock.calls[0][1].body).output_config.format.type,
    ).toBe("json_schema");
  });
  it("does not treat token-truncated image output as a successful extraction", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({
          candidates: [
            {
              finishReason: "MAX_TOKENS",
              content: { parts: [{ text: "incomplete" }] },
            },
          ],
        }),
      ),
    );
    expect(await callConfiguredImageProvider("Read table", image)).toBeNull();
  });
});
