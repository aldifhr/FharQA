/**
 * Minimal OpenAI-compatible chat client used by the QA planner and assistant.
 * Some gateways answer with Server-Sent Events even when `stream` was not
 * requested, so both SSE and plain JSON responses are accepted here.
 */

export interface ChatConfig {
  apiKey: string | null;
  baseUrl: string;
  model: string;
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export class LlmError extends Error {
  /** True when the provider did not answer before the request deadline. */
  readonly timeout: boolean;

  constructor(message: string, options?: { timeout?: boolean }) {
    super(message);
    this.name = "LlmError";
    this.timeout = options?.timeout ?? false;
  }
}

type ChatChoice = {
  message?: {
    content?: unknown;
    reasoning?: unknown;
    reasoning_content?: unknown;
    refusal?: unknown;
  };
  delta?: { content?: unknown };
  text?: unknown;
  finish_reason?: unknown;
};

function firstChoice(payload: unknown): ChatChoice | null {
  if (!payload || typeof payload !== "object") return null;
  const choices = (payload as { choices?: unknown[] }).choices;
  if (!Array.isArray(choices) || choices.length === 0) return null;
  const first = choices[0];
  if (!first || typeof first !== "object") return null;
  return first as ChatChoice;
}

function readChoiceContent(payload: unknown): string {
  const first = firstChoice(payload);
  if (!first) return "";
  const direct = first.message?.content ?? first.delta?.content ?? first.text;
  if (typeof direct === "string") return direct;
  if (Array.isArray(direct)) {
    return direct
      .map((part) =>
        part && typeof part === "object" && "text" in part
          ? String((part as { text?: unknown }).text ?? "")
          : "",
      )
      .join("");
  }
  return "";
}

function parseSse(body: string): string {
  let content = "";
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line.startsWith("data:")) continue;
    const data = line.slice(5).trim();
    if (!data || data === "[DONE]") continue;
    try {
      const event = JSON.parse(data) as unknown;
      content += readChoiceContent(event);
    } catch {
      // Ignore keep-alive or provider-specific frames.
    }
  }
  return content;
}

function parsePlain(body: string): string {
  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    const start = body.indexOf("{");
    const end = body.lastIndexOf("}");
    if (start < 0 || end <= start) return "";
    try {
      payload = JSON.parse(body.slice(start, end + 1));
    } catch {
      return "";
    }
  }
  return readChoiceContent(payload);
}

function extractContent(body: string, contentType: string | null): string {
  const looksLikeSse =
    (contentType ?? "").includes("text/event-stream") ||
    body.trimStart().startsWith("data:");
  // Gateways sometimes claim JSON while streaming, or the reverse, so try both.
  const parsers = looksLikeSse ? [parseSse, parsePlain] : [parsePlain, parseSse];
  for (const parse of parsers) {
    const content = parse(body);
    if (content.trim()) return content;
  }
  return "";
}

/**
 * Reasoning models count their thinking against `max_tokens`, so a budget that
 * is too small returns `content: ""` with `finish_reason: "length"`. Explain
 * that instead of failing with an opaque "empty reply".
 */
function emptyReplyNotes(body: string): string[] {
  const notes: string[] = [];
  let payload: unknown = null;
  try {
    payload = JSON.parse(body);
  } catch {
    // Non-JSON bodies are covered by the raw snippet below.
  }
  const choice = firstChoice(payload);
  const finish = typeof choice?.finish_reason === "string" ? choice.finish_reason : "";
  if (finish) notes.push(`finish_reason=${finish}`);
  if (finish === "length") {
    notes.push(
      "the model used the whole token budget before writing an answer; reasoning models count their thinking against max_tokens, so raise maxTokens or use a non-reasoning model",
    );
  }
  if (finish === "content_filter") notes.push("the provider filtered the response");
  const message = choice?.message;
  const reasoning = message?.reasoning_content ?? message?.reasoning;
  if (typeof reasoning === "string" && reasoning.trim()) {
    notes.push(
      `the model returned ${reasoning.trim().length} characters of reasoning but no answer`,
    );
  }
  if (typeof message?.refusal === "string" && message.refusal.trim()) {
    notes.push(`the model refused: ${message.refusal.trim().slice(0, 160)}`);
  }
  const providerError = (payload as { error?: { message?: unknown } } | null)?.error
    ?.message;
  if (typeof providerError === "string" && providerError.trim()) {
    notes.push(`provider error: ${providerError.trim().slice(0, 240)}`);
  }
  const snippet = body.trim().slice(0, 240);
  if (snippet) notes.push(`raw response: ${snippet}`);
  return notes;
}

function extractJson(raw: string): unknown {
  const trimmed = raw.trim();
  const cleaned = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const attempts = [cleaned];
  const objectStart = cleaned.indexOf("{");
  const objectEnd = cleaned.lastIndexOf("}");
  if (objectStart >= 0 && objectEnd > objectStart) {
    attempts.push(cleaned.slice(objectStart, objectEnd + 1));
  }
  const arrayStart = cleaned.indexOf("[");
  const arrayEnd = cleaned.lastIndexOf("]");
  if (arrayStart >= 0 && arrayEnd > arrayStart) {
    attempts.push(cleaned.slice(arrayStart, arrayEnd + 1));
  }
  for (const attempt of attempts) {
    try {
      return JSON.parse(attempt);
    } catch {
      // Try the next candidate.
    }
  }
  throw new LlmError("The model did not return parseable JSON.");
}

export interface ChatRequest {
  config: ChatConfig;
  messages: ChatMessage[];
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
}

async function postChat(
  request: ChatRequest,
  maxTokens: number,
): Promise<{ body: string; contentType: string | null }> {
  const { config } = request;
  const controller = new AbortController();
  const deadlineMs = Math.min(request.timeoutMs ?? 45_000, 240_000);
  const timeout = setTimeout(() => controller.abort(), deadlineMs);
  let response: Response;
  try {
    response = await fetch(`${config.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey ?? ""}`,
      },
      body: JSON.stringify({
        model: config.model,
        temperature: request.temperature ?? 0.2,
        max_tokens: maxTokens,
        stream: false,
        messages: request.messages,
      }),
      signal: controller.signal,
    });
  } catch (error) {
    clearTimeout(timeout);
    const timedOut = controller.signal.aborted;
    const reason = timedOut
      ? `The AI provider timed out after ${Math.round(deadlineMs / 1000)}s (model ${config.model}).`
      : error instanceof Error
        ? error.message
        : String(error);
    throw new LlmError(`AI provider request failed: ${reason}`, {
      timeout: timedOut,
    });
  }
  clearTimeout(timeout);

  const body = await response.text();
  if (!response.ok) {
    throw new LlmError(
      `AI provider returned ${response.status}${body ? `: ${body.slice(0, 320)}` : ""}`,
    );
  }
  return { body, contentType: response.headers.get("content-type") };
}

const MAX_RETRY_TOKENS = 8_192;

/**
 * Retry one timeout. A gateway can stall past a single deadline while it is
 * still healthy, and the retry is bounded by the caller's timeout budget.
 */
async function postChatWithRetry(
  request: ChatRequest,
  maxTokens: number,
): Promise<{ body: string; contentType: string | null }> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await postChat(request, maxTokens);
    } catch (error) {
      if (attempt === 0 && error instanceof LlmError && error.timeout) continue;
      throw error;
    }
  }
}

export async function chatText(request: ChatRequest): Promise<string> {
  const { config } = request;
  if (!config.apiKey) {
    throw new LlmError(
      "No AI provider key is configured. Add one in Settings or set AI_API_KEY on the Convex deployment.",
    );
  }
  const requested = request.maxTokens ?? 900;
  const retryBudget = Math.min(Math.max(requested * 3, 4_096), MAX_RETRY_TOKENS);
  const budgets = retryBudget > requested ? [requested, retryBudget] : [requested];
  let notes: string[] = [];
  let usedBudget = requested;
  for (const budget of budgets) {
    usedBudget = budget;
    const { body, contentType } = await postChatWithRetry(request, budget);
    const content = extractContent(body, contentType);
    if (content.trim()) return content.trim();
    notes = emptyReplyNotes(body);
    // Retry with a larger budget only when the provider cut the reply short.
    if (!notes.includes("finish_reason=length")) break;
  }
  throw new LlmError(
    `The AI provider returned an empty reply (max_tokens=${usedBudget}).${notes.length ? ` ${notes.join("; ")}` : ""}`,
  );
}

export async function chatJson(request: ChatRequest): Promise<unknown> {
  const content = await chatText(request);
  return extractJson(content);
}
