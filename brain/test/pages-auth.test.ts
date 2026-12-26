import assert from "node:assert/strict";
import test from "node:test";
import { onRequestPost as login } from "../../functions/api/auth/login.ts";
import { onRequestPost as logout } from "../../functions/api/auth/logout.ts";
import { onRequest as middleware } from "../../functions/_middleware.ts";

const env = { JARVIS_BRAIN_URL: "https://brain.example", JARVIS_API_TOKEN: "server-secret" };
const session = "A".repeat(43);

test("login forwards password server-to-server and sets a protected host cookie", async () => {
  const originalFetch = globalThis.fetch;
  let sent: { url: string; authorization: string | null; password: string } | undefined;
  globalThis.fetch = async (input, init) => {
    sent = {
      url: String(input),
      authorization: new Headers(init?.headers).get("Authorization"),
      password: JSON.parse(String(init?.body)).password,
    };
    return new Response(JSON.stringify({ token: session }), { status: 200 });
  };
  try {
    const request = new Request("https://dashboard.example/api/auth/login", {
      method: "POST",
      headers: {
        Origin: "https://dashboard.example",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "password=long-owner-passphrase-123",
    });
    const response = await login({ request, env });
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("Location"), "/");
    assert.match(response.headers.get("Set-Cookie") ?? "", /__Host-jarvis_session=.*Secure; HttpOnly; SameSite=Strict; Path=\//);
    assert.equal(sent?.url, "https://brain.example/v1/auth/login");
    assert.equal(sent?.authorization, "Bearer server-secret");
    assert.equal(sent?.password, "long-owner-passphrase-123");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("login rejects cross-origin requests before contacting the Brain", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("must not fetch"); };
  try {
    const request = new Request("https://dashboard.example/api/auth/login", {
      method: "POST",
      headers: { Origin: "https://attacker.example", "Content-Type": "application/x-www-form-urlencoded" },
      body: "password=long-owner-passphrase-123",
    });
    const response = await login({ request, env });
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("Location"), "/login?error=1");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("middleware redirects anonymous dashboard visits and rejects anonymous API calls", async () => {
  const page = await middleware({
    request: new Request("https://dashboard.example/", { headers: { Accept: "text/html" } }),
    env,
    next: async () => new Response("private dashboard"),
  });
  assert.equal(page.status, 302);
  assert.equal(page.headers.get("Location"), "/login");

  const api = await middleware({
    request: new Request("https://dashboard.example/api/ask", { method: "POST" }),
    env,
    next: async () => new Response("must not run"),
  });
  assert.equal(api.status, 401);
});

test("middleware validates the HttpOnly session against the Brain before serving dashboard", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    assert.equal(String(input), "https://brain.example/v1/auth/verify");
    assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer server-secret");
    assert.equal(new Headers(init?.headers).get("X-Jarvis-Session"), session);
    return new Response(JSON.stringify({ authenticated: true }), { status: 200 });
  };
  try {
    const response = await middleware({
      request: new Request("https://dashboard.example/", {
        headers: { Accept: "text/html", Cookie: `__Host-jarvis_session=${session}` },
      }),
      env,
      next: async () => new Response("private dashboard"),
    });
    assert.equal(await response.text(), "private dashboard");
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    assert.match(response.headers.get("Vary") ?? "", /Cookie/);
    assert.equal(response.headers.get("Cache-Control"), "private, no-store");
    assert.match(response.headers.get("Vary") ?? "", /Cookie/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("logout revokes the server session and clears the browser cookie", async () => {
  const originalFetch = globalThis.fetch;
  let revoked = false;
  globalThis.fetch = async (input, init) => {
    revoked = String(input).endsWith("/v1/auth/logout") &&
      new Headers(init?.headers).get("X-Jarvis-Session") === session;
    return new Response(null, { status: 200 });
  };
  try {
    const request = new Request("https://dashboard.example/api/auth/logout", {
      method: "POST",
      headers: { Origin: "https://dashboard.example", Cookie: `__Host-jarvis_session=${session}` },
    });
    const response = await logout({ request, env });
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("Location"), "/login");
    assert.match(response.headers.get("Set-Cookie") ?? "", /Max-Age=0/);
    assert.equal(revoked, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
