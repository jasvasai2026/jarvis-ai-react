import assert from "node:assert/strict";
import { createHash, pbkdf2Sync } from "node:crypto";
import test, { after, before } from "node:test";
import { createTestHarness } from "wrangler";

// Wrangler's test harness uses a local D1 database. It never connects to the
// production database configured by the same wrangler.toml.
const SESSION_TOKEN = "A".repeat(43);
const SESSION_HASH = createHash("sha256").update(SESSION_TOKEN).digest("hex");
const TEST_PASSWORD = "Jarvis-Integration-Owner-Password-2026";
const TEST_SALT = Buffer.alloc(16, 7);
const TEST_PASSWORD_HASH = `pbkdf2-sha256$600000${TEST_SALT.toString("base64")}${pbkdf2Sync(TEST_PASSWORD, TEST_SALT, 600_000, 32, "sha256").toString("base64")}`;

const server = createTestHarness({
  workers: [
    {
      configPath: "./wrangler.toml",
      vars: {
        ALLOWED_ORIGIN: "https://jarvis.example",
      },
      secrets: {
        JARVIS_API_TOKEN: "integration-test-owner-token",
        OPENAI_API_KEY: "integration-test-provider-key",
        JARVIS_OWNER_PASSWORD_HASH: TEST_PASSWORD_HASH,
      },
    },
  ],
});

const worker = server.getWorker();
const SESSION_TOKEN = "A".repeat(43);
const SESSION_HASH = createHash("sha256").update(SESSION_TOKEN).digest("hex");
const TEST_PASSWORD = "Jarvis-Integration-Owner-Password-2026";
const TEST_SALT = Buffer.alloc(16, 7);
const TEST_PASSWORD_HASH = `pbkdf2-sha256$600000${TEST_SALT.toString("base64")}${pbkdf2Sync(TEST_PASSWORD, TEST_SALT, 600_000, 32, "sha256").toString("base64")}`;

function request(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    token?: string | null;
    ip?: string;
    trustedClientIp?: string;
    sessionToken?: string;
    origin?: string;
  } = {},
) {
  const headers = new Headers({
    "CF-Connecting-IP": options.ip ?? "203.0.113.20",
    Origin: options.origin ?? "https://jarvis.example",
  });
  if (options.token !== null) {
    headers.set("Authorization", `Bearer ${options.token ?? "integration-test-owner-token"}`);
  }
  if (options.token !== null) headers.set("X-Jarvis-Session", options.sessionToken ?? SESSION_TOKEN);
  if (options.trustedClientIp) headers.set("X-Jarvis-Client-IP", options.trustedClientIp);
  if (options.body !== undefined) headers.set("Content-Type", "application/json");

  return server.fetch(`https://jarvis-brain.test${path}`, {
    method: options.method ?? "GET",
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
}

before(async () => {
  await server.listen();
  await worker.applyD1Migrations("DB");
  const env = await worker.getEnv();
  const now = Date.now();
  await env.DB.prepare("INSERT INTO auth_sessions (token_hash, created_at, last_seen_at, expires_at, revoked_at) VALUES (?, ?, ?, ?, NULL)")
    .bind(SESSION_HASH, now, now, now + 60 * 60 * 1000).run();
});

after(async () => {
  await server.close();
});

test("real local D1 applies all JARVIS Brain schema migrations", async () => {
  const env = await worker.getEnv();
  const result = await env.DB.prepare(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (?, ?, ?, ?)",
  )
    .bind("chat_messages", "memories", "rate_limits", "auth_sessions")
    .all<{ name: string }>();

  assert.deepEqual(
    new Set((result.results ?? []).map((row) => row.name)),
    new Set(["chat_messages", "memories", "rate_limits", "auth_sessions"]),
  );
});

test("Worker health and owner authentication run against the real D1 binding", async () => {
  const health = await request("/health", { token: null });
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), {
    service: "jarvis-brain",
    status: "ok",
    aiConfigured: true,
  });
  assert.equal(health.headers.get("Access-Control-Allow-Origin"), "https://jarvis.example");

  const unauthorized = await request("/v1/memories", { token: null });
  assert.equal(unauthorized.status, 401);
});

test("owner password login issues a revocable D1-backed session", async () => {
  const login = await request("/v1/auth/login", {
    method: "POST",
    body: { password: TEST_PASSWORD },
    sessionToken: "",
  });
  assert.equal(login.status, 200);
  const issued = await login.json() as { token: string; expiresAt: number };
  assert.match(issued.token, /^[A-Za-z0-9_-]{43}$/);
  assert.ok(issued.expiresAt > Date.now());

  const verified = await request("/v1/auth/verify", { method: "POST", sessionToken: issued.token });
  assert.equal(verified.status, 200);
  assert.deepEqual(await verified.json(), { authenticated: true });

  const loggedOut = await request("/v1/auth/logout", { method: "POST", sessionToken: issued.token });
  assert.equal(loggedOut.status, 200);
  const rejected = await request("/v1/auth/verify", { method: "POST", sessionToken: issued.token });
  assert.equal(rejected.status, 401);
});

test("memory create, list and delete persist through local D1", async () => {
  const created = await request("/v1/memories", {
    method: "POST",
    body: { category: "integration", content: "D1 persistence check" },
  });
  assert.equal(created.status, 201);
  const saved = await created.json() as { id: string; saved: boolean };
  assert.equal(saved.saved, true);

  const listed = await request("/v1/memories");
  assert.equal(listed.status, 200);
  const listBody = await listed.json() as {
    memories: Array<{ id: string; category: string; content: string }>;
  };
  assert.ok(listBody.memories.some((item) =>
    item.id === saved.id &&
    item.category === "integration" &&
    item.content === "D1 persistence check"
  ));

  const env = await worker.getEnv();
  const stored = await env.DB.prepare("SELECT content FROM memories WHERE id = ?")
    .bind(saved.id)
    .first<{ content: string }>();
  assert.equal(stored?.content, "D1 persistence check");

  const deleted = await request(`/v1/memories/${saved.id}`, { method: "DELETE" });
  assert.equal(deleted.status, 200);
  const afterDelete = await env.DB.prepare("SELECT id FROM memories WHERE id = ?")
    .bind(saved.id)
    .first();
  assert.equal(afterDelete, null);
});

test("D1-backed per-IP rate limiting blocks the 31st request in a window", async () => {
  const ip = "203.0.113.31";
  for (let index = 0; index < 30; index += 1) {
    const response = await request("/v1/memories", { ip });
    assert.equal(response.status, 200, `request ${index + 1} should be allowed`);
  }

  const blocked = await request("/v1/memories", { ip });
  assert.equal(blocked.status, 429);

  const env = await worker.getEnv();
  const counter = await env.DB.prepare(
    "SELECT request_count FROM rate_limits WHERE ip = ?",
  )
    .bind(`owner:${ip}`)
    .first<{ request_count: number }>();
  assert.equal(counter?.request_count, 31);
});

test("D1-backed rate limiting blocks repeated invalid owner-token attempts", async () => {
  const ip = "203.0.113.32";
  for (let index = 0; index < 30; index += 1) {
    const response = await request("/v1/memories", { ip, token: null });
    assert.equal(response.status, 401, `invalid-token request ${index + 1} should be unauthorized`);
  }

  const blocked = await request("/v1/memories", { ip, token: null });
  assert.equal(blocked.status, 429);

  const env = await worker.getEnv();
  const counter = await env.DB.prepare(
    "SELECT request_count FROM rate_limits WHERE ip = ?",
  )
    .bind(`unauthorized:${ip}`)
    .first<{ request_count: number }>();
  assert.equal(counter?.request_count, 31);
});


test("authenticated forwarded visitor IPs receive separate rate-limit buckets", async () => {
  const firstIp = "203.0.113.51";
  const secondIp = "2001:db8::52";
  for (let index = 0; index < 30; index += 1) {
    const first = await request("/v1/memories", { trustedClientIp: firstIp });
    assert.equal(first.status, 200, `first visitor request ${index + 1} should be allowed`);
    if (index < 29) {
      const second = await request("/v1/memories", { trustedClientIp: secondIp });
      assert.equal(second.status, 200, `second visitor request ${index + 1} should be allowed`);
    }
  }

  const firstBlocked = await request("/v1/memories", { trustedClientIp: firstIp });
  const secondAllowed = await request("/v1/memories", { trustedClientIp: secondIp });
  assert.equal(firstBlocked.status, 429);
  assert.equal(secondAllowed.status, 200);

  const env = await worker.getEnv();
  const firstCounter = await env.DB.prepare("SELECT request_count FROM rate_limits WHERE ip = ?")
    .bind(`owner:${firstIp}`)
    .first<{ request_count: number }>();
  const secondCounter = await env.DB.prepare("SELECT request_count FROM rate_limits WHERE ip = ?")
    .bind(`owner:${secondIp}`)
    .first<{ request_count: number }>();
  assert.equal(firstCounter?.request_count, 31);
  assert.equal(secondCounter?.request_count, 30);
});
test("scheduled cleanup removes stale rate-limit rows and keeps recent rows", async () => {
  const env = await worker.getEnv();
  const now = Date.now();
  const staleIp = "203.0.113.40";
  const recentIp = "203.0.113.41";

  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO rate_limits (ip, window_start, request_count) VALUES (?, ?, ?)",
    ).bind(staleIp, now - 72 * 60 * 60 * 1000, 8),
    env.DB.prepare(
      "INSERT INTO rate_limits (ip, window_start, request_count) VALUES (?, ?, ?)",
    ).bind(recentIp, now, 2),
  ]);

  await worker.scheduled({
    cron: "17 3 * * *",
    scheduledTime: new Date(now),
  });

  const stale = await env.DB.prepare("SELECT ip FROM rate_limits WHERE ip = ?")
    .bind(staleIp)
    .first();
  const recent = await env.DB.prepare("SELECT ip FROM rate_limits WHERE ip = ?")
    .bind(recentIp)
    .first<{ ip: string }>();

  assert.equal(stale, null);
  assert.equal(recent?.ip, recentIp);
});
