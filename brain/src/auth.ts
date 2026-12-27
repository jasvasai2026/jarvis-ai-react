export interface AuthEnv {
  DB: D1Database;
  JARVIS_OWNER_PASSWORD_HASH?: string;
  JARVIS_AUTH_PEPPER?: string;
}

const SESSION_LIFETIME_MS = 12 * 60 * 60 * 1000;
const SESSION_IDLE_MS = 30 * 60 * 1000;

function fromBase64(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}

function toHex(value: ArrayBuffer): string {
  return Array.from(new Uint8Array(value), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a[i] ^ b[i];
  return mismatch === 0;
}

/**
 * Fast keyed verifier for the Cloudflare Workers Free 10 ms CPU budget.
 * The pepper must be a separate encrypted Worker secret, never stored in D1
 * or committed. Use a high-entropy passphrase (at least 20 characters).
 */
export async function verifyOwnerPassword(
  password: string,
  encoded: string | undefined,
  pepperBase64: string | undefined,
): Promise<boolean> {
  if (!encoded || !pepperBase64 || password.length < 20 || password.length > 1024) return false;
  const parts = encoded.split("$");
  if (parts.length !== 3 || parts[0] !== "hmac-sha256") return false;
  try {
    const salt = fromBase64(parts[1]);
    const expected = fromBase64(parts[2]);
    const pepper = fromBase64(pepperBase64);
    if (salt.length !== 16 || expected.length !== 32 || pepper.length !== 32) return false;
    const pepperBuffer = new ArrayBuffer(pepper.length);
    new Uint8Array(pepperBuffer).set(pepper);
    const key = await crypto.subtle.importKey("raw", pepperBuffer, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const passwordBytes = new TextEncoder().encode(password);
    const messageBuffer = new ArrayBuffer(salt.length + passwordBytes.length);
    const message = new Uint8Array(messageBuffer);
    message.set(salt);
    message.set(passwordBytes, salt.length);
    const actual = new Uint8Array(await crypto.subtle.sign("HMAC", key, messageBuffer));
    return equalBytes(actual, expected);
  } catch {
    return false;
  }
}

async function hashSessionToken(token: string): Promise<string> {
  return toHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
}

function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export async function createOwnerSession(env: AuthEnv): Promise<{ token: string; expiresAt: number }> {
  const token = newToken();
  const now = Date.now();
  const expiresAt = now + SESSION_LIFETIME_MS;
  const tokenHash = await hashSessionToken(token);
  await env.DB.prepare(
    "INSERT INTO auth_sessions (token_hash, created_at, last_seen_at, expires_at, revoked_at) VALUES (?, ?, ?, ?, NULL)",
  ).bind(tokenHash, now, now, expiresAt).run();
  return { token, expiresAt };
}

export async function verifyOwnerSession(env: AuthEnv, token: string | null): Promise<boolean> {
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return false;
  const tokenHash = await hashSessionToken(token);
  const now = Date.now();
  const row = await env.DB.prepare(
    "SELECT last_seen_at, expires_at, revoked_at FROM auth_sessions WHERE token_hash = ?",
  ).bind(tokenHash).first<{ last_seen_at: number; expires_at: number; revoked_at: number | null }>();
  if (!row || row.revoked_at !== null || row.expires_at <= now || row.last_seen_at <= now - SESSION_IDLE_MS) {
    if (row) await env.DB.prepare("DELETE FROM auth_sessions WHERE token_hash = ?").bind(tokenHash).run();
    return false;
  }
  await env.DB.prepare("UPDATE auth_sessions SET last_seen_at = ? WHERE token_hash = ?").bind(now, tokenHash).run();
  return true;
}

export async function revokeOwnerSession(env: AuthEnv, token: string | null): Promise<void> {
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return;
  const tokenHash = await hashSessionToken(token);
  await env.DB.prepare("UPDATE auth_sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL")
    .bind(Date.now(), tokenHash).run();
}
