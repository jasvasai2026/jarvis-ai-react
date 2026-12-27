import assert from "node:assert/strict";
import test from "node:test";
import { onRequestPost } from "../../functions/api/ask.ts";

const env = {
  JARVIS_BRAIN_URL: "https://brain.example/",
  JARVIS_API_TOKEN: "server-only-owner-secret",
};

function context(body: string, options: { origin?: string; contentType?: string; cookie?: string; clientIp?: string; env?: typeof env } = {}) {
  const headers = new Headers({
    "Content-Type": options.contentType ?? "text/plain;charset=UTF-8",
  });
  if (options.origin !== undefined) headers.set("Origin", options.origin);
  headers.set("Cookie", options.cookie ?? `__Host-jarvis_session=${"A".repeat(43)}`);
  if (options.clientIp) headers.set("CF-Connecting-IP", options.clientIp);
  return {
    request: new Request("https://dashboard.example/api/ask", {
      method: "POST",
      headers,
      body,
    }),
    env: options.env ?? env,
  };
}

test("same-origin adapter sends the owner token only server-to-server and returns plain text", async () => {
  const originalFetch = globalThis.fetch;
  let sent: { url: string; authorization: string | null; clientIp: string | null; body: { message: string; conversationId: string } } | undefined;
  globalThis.fetch = async (input, init) => {
    sent = {
      url: String(input),
      authorization: new Headers(init?.headers).get("Authorization"),
      clientIp: new Headers(init?.headers).get("X-Jarvis-Client-IP"),
      body: JSON.parse(String(init?.body)),
    };
    return new Response(JSON.stringify({ reply: "Hello, Sir." }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };

  try {
    const response = await onRequestPost(context("Salam", { origin: "https://dashboard.example", clientIp: "203.0.113.44" }));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Content-Type"), "text/plain; charset=utf-8");
    assert.equal(await response.text(), "Hello, Sir.");
    assert.equal(sent?.url, "https://brain.example/v1/chat");
    assert.equal(sent?.authorization, "Bearer server-only-owner-secret");
    assert.equal(sent?.clientIp, "203.0.113.44");
    assert.equal(sent?.body.message, "Salam");
    assert.match(sent?.body.conversationId ?? "", /^[a-f0-9-]{36}$/i);
    assert.match(response.headers.get("Set-Cookie") ?? "", /HttpOnly; Secure; SameSite=Lax/);
    assert.ok(!response.headers.get("Set-Cookie")?.includes("server-only-owner-secret"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("adapter reuses the HttpOnly conversation cookie", async () => {
  const originalFetch = globalThis.fetch;
  let conversationId = "";
  globalThis.fetch = async (_input, init) => {
    conversationId = JSON.parse(String(init?.body)).conversationId;
    return new Response(JSON.stringify({ reply: "Continuing." }), { status: 200 });
  };
  try {
    const response = await onRequestPost(context("Next", {
      origin: "https://dashboard.example",
      cookie: `__Host-jarvis_session=${"A".repeat(43)}; other=value; jarvis_conversation=conversation_123`,
    }));
    assert.equal(response.status, 200);
    assert.equal(conversationId, "conversation_123");
    assert.equal(response.headers.get("Set-Cookie"), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("adapter rejects cross-origin requests and non-plain-text bodies", async () => {
  const crossOrigin = await onRequestPost(context("Hi", { origin: "https://attacker.example" }));
  assert.equal(crossOrigin.status, 403);

  const wrongType = await onRequestPost(context("Hi", { contentType: "application/json" }));
  assert.equal(wrongType.status, 415);
});

test("adapter rejects oversized questions and missing server secrets", async () => {
  const oversized = await onRequestPost(context("x".repeat(17_000)));
  assert.equal(oversized.status, 413);

  const missingSecrets = await onRequestPost(context("Hi", {
    env: { JARVIS_BRAIN_URL: "", JARVIS_API_TOKEN: "" },
  }));
  assert.equal(missingSecrets.status, 503);
});

test("adapter hides upstream errors and maps rate limiting", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("private upstream detail", { status: 429 });
  try {
    const response = await onRequestPost(context("Hi"));
    assert.equal(response.status, 429);
    assert.deepEqual(await response.json(), { error: "JARVIS is busy. Try again shortly." });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
