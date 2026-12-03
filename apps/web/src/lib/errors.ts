/**
 * Convex wraps action failures as "[Request ID: ...] Server Error ... Called by
 * client" and the LLM client appends the raw provider response. Both hide the
 * useful cause, so unwrap the envelope and the provider's JSON error before
 * showing it in the UI.
 */

function jsonString(value: string): string {
  try {
    return JSON.parse(`"${value}"`) as string;
  } catch {
    return value;
  }
}

const MESSAGE_FIELD = /"message"\s*:\s*"((?:[^"\\]|\\.)*)"/;

/** Pick the deepest `message` field, so nested provider errors stay readable. */
function providerMessage(detail: string): string | null {
  let text = detail;
  let message: string | null = null;
  for (let depth = 0; depth < 4; depth += 1) {
    const match = MESSAGE_FIELD.exec(text);
    if (!match) break;
    message = jsonString(match[1]).trim();
    text = message;
  }
  return message;
}

/** Turn an unknown thrown value into one short, human-readable line. */
export function describeError(cause: unknown): string {
  const raw = cause instanceof Error ? cause.message : String(cause ?? "");
  const detail = raw
    .replace(/^\[Request ID:[^\]]*\]\s*/i, "")
    .replace(/^Server Error\s*/i, "")
    .split("\n")
    .map((line) => line.trim())
    .filter(
      (line) =>
        line.length > 0 &&
        !line.startsWith("at ") &&
        !/^Called by client/i.test(line),
    )
    .join(" ")
    .trim();
  if (!detail) return "";

  const status = /^AI provider [^:]+:/.exec(detail)?.[0].replace(/:$/, "");
  const message = providerMessage(detail);
  if (message && message !== detail) {
    return (status ? `${status}: ${message}` : message).slice(0, 400);
  }
  return detail.slice(0, 400);
}
