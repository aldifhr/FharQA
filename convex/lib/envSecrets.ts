/**
 * Secret envelope for reusable test environment variables.
 *
 * Secret values are encrypted with AES-256-GCM before they are written to the
 * database. The key is derived from ENVIRONMENT_SECRET with the same fallbacks
 * used by the website-test credential store, so local development works
 * without extra configuration.
 *
 * Plaintext secret values only leave this module when the runner claims a job.
 * Queries expose masked rows instead.
 */

const FALLBACK_SECRET = "fharqa-local-environment-secret";

function encryptionSecret(): string {
  return (
    process.env.ENVIRONMENT_SECRET ??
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

export async function encryptEnvValue(value: string): Promise<string> {
  const key = await deriveKey();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(value),
  );
  return `v1.${bytesToBase64(iv)}.${bytesToBase64(new Uint8Array(ciphertext))}`;
}

export async function decryptEnvValue(
  payload: string | undefined,
): Promise<string | null> {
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
    return new TextDecoder().decode(plaintext);
  } catch {
    return null;
  }
}
