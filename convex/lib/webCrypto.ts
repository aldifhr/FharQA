/**
 * Credential envelope for website tests.
 *
 * Secrets are encrypted with AES-256-GCM before they are written to the
 * database. The secret key is derived from MANUAL_TEST_SECRET. In local
 * development the runner token is used as a fallback so the feature works out
 * of the box; production deployments must set MANUAL_TEST_SECRET.
 *
 * Plaintext credentials never leave this module except in the decrypted runner
 * job payload. Queries only expose masked usernames.
 */

const FALLBACK_SECRET = "fharqa-local-manual-test-secret";

export interface WebAuthSecret {
  username?: string;
  password?: string;
  basicUsername?: string;
  basicPassword?: string;
  headers?: Record<string, string>;
}

function encryptionSecret(): string {
  return (
    process.env.MANUAL_TEST_SECRET ??
    process.env.RUNNER_TOKEN ??
    FALLBACK_SECRET
  );
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

async function deriveKey(): Promise<CryptoKey> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(encryptionSecret()),
  );
  return await crypto.subtle.importKey(
    "raw",
    digest,
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function encryptSecret(secret: WebAuthSecret): Promise<string> {
  const key = await deriveKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(JSON.stringify(secret)),
  );
  return `v1.${bytesToBase64(iv)}.${bytesToBase64(new Uint8Array(ciphertext))}`;
}

export async function decryptSecret(
  payload: string | undefined,
): Promise<WebAuthSecret | null> {
  if (!payload) return null;
  const [version, iv, ciphertext] = payload.split(".");
  if (version !== "v1" || !iv || !ciphertext) return null;
  try {
    const key = await deriveKey();
    const plaintext = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: base64ToBytes(iv) as unknown as BufferSource,
      },
      key,
      base64ToBytes(ciphertext) as unknown as BufferSource,
    );
    return JSON.parse(new TextDecoder().decode(plaintext)) as WebAuthSecret;
  } catch {
    return null;
  }
}

export function maskUsername(value: string | undefined): string | undefined {
  if (!value) return undefined;
  if (value.length <= 2) return "••";
  if (value.includes("@")) {
    const [name, domain] = value.split("@");
    const head = name.slice(0, 1);
    return `${head}${"•".repeat(Math.max(2, name.length - 1))}@${domain}`;
  }
  return `${value.slice(0, 1)}${"•".repeat(Math.max(2, value.length - 1))}`;
}

/** Remove any secret-looking values from text before it is persisted or shown. */
export function redactSecrets(
  value: string,
  secret: WebAuthSecret | null | undefined,
): string {
  let output = value;
  const candidates = [
    secret?.password,
    secret?.basicPassword,
    secret?.username,
    secret?.basicUsername,
    ...Object.values(secret?.headers ?? {}),
  ];
  for (const candidate of candidates) {
    if (!candidate || candidate.length < 3) continue;
    output = output.split(candidate).join("[redacted]");
    if (candidate.includes(" ")) {
      for (const part of candidate.split(/\s+/)) {
        if (part.length >= 6) {
          output = output.split(part).join("[redacted]");
        }
      }
    }
  }
  return output;
}
