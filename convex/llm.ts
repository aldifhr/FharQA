import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import { chatText, type ChatConfig } from "./lib/llmClient";

export const testAi = action({
  args: {},
  handler: async (ctx): Promise<{ model: string; reply: string }> => {
    const config = (await ctx.runQuery(
      internal.settings.agentConfig,
      {},
    )) as ChatConfig;
    if (!config.apiKey) {
      throw new Error(
        "API key is empty. Save a key here or set AI_API_KEY on the Convex deployment.",
      );
    }
    const reply = await chatText({
      config,
      messages: [{ role: "user", content: "Reply with exactly: ok" }],
      maxTokens: 1024,
      temperature: 0,
      timeoutMs: 60_000,
    });
    return { model: config.model, reply };
  },
});
