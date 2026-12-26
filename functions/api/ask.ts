interface Env {
  /** Public URL of the separately deployed JARVIS Brain Worker, without a trailing slash. */
  JARVIS_BRAIN_URL: string;
  /** Server-side secret. Never expose this to browser code. */
  JARVIS_API_TOKEN: string;
}

interface PagesContext {
  request: Request;
  env: Env;
}

const jsonError = (message: string, status: number) =>
  new Response(JSON.stringify({ error: message }), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });

/** Read a request body with a hard byte limit, including chunked requests. */
async function readQuestion(request: Request): Promise<string | null> {
  if (!request.body) return null;
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > 16_384) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes).trim();
}

/**
 * Same-origin adapter for the existing dashboard's /api/ask request.
 * The browser never receives the Brain owner's bearer token.
 */
export const onRequestPost = async ({ request, env }: PagesContext): Promise<Response> => {
  const origin = request.headers.get("Origin");
  if (origin && origin !== new URL(request.url).origin) {
    return jsonError("Forbidden origin.", 403);
  }

  if (!env.JARVIS_BRAIN_URL || !env.JARVIS_API_TOKEN) {
    return jsonError("JARVIS Brain connection is not configured.", 503);
  }
  const sessionToken = request.headers.get("Cookie")?.match(/(?:^|;\\s*)__Host-jarvis_session=([A-Za-z0-9_-]{43})(?:;|$)/)?.[1];
  if (!sessionToken) return jsonError("Owner login required.", 401);

  const contentType = request.headers.get("Content-Type") ?? "";
  if (!contentType.toLowerCase().startsWith("text/plain")) {
    return jsonError("Expected a plain-text question.", 415);
  }

  const declaredLength = Number(request.headers.get("Content-Length") ?? 0);
  if (declaredLength > 16_384) return jsonError("Question is too large.", 413);

  let question: string | null;
  try {
    question = await readQuestion(request);
  } catch {
    return jsonError("Question must be valid UTF-8 text.", 400);
  }
  if (question === null) return jsonError("Question is too large or empty.", 413);
  if (!question || question.length > 8_000) {
    return jsonError("Question must contain 1–8000 characters.", 400);
  }

  const cookies = request.headers.get("Cookie") ?? "";
  const cookieValue = cookies.match(/(?:^|;\s*)jarvis_conversation=([a-zA-Z0-9_-]{8,80})(?:;|$)/)?.[1];
  const conversationId = cookieValue ?? crypto.randomUUID();

  let upstream: Response;
  try {
    const headers = new Headers({
      Authorization: `Bearer ${env.JARVIS_API_TOKEN}`,
      "Content-Type": "application/json",
      "X-Jarvis-Session": sessionToken,
    });
    // Cloudflare supplies this header at the edge; never accept a browser-provided value.
    const clientIp = request.headers.get("CF-Connecting-IP");
    if (clientIp) headers.set("X-Jarvis-Client-IP", clientIp);

    upstream = await fetch(env.JARVIS_BRAIN_URL.replace(/\/$/, "") + "/v1/chat", {
      method: "POST",
      headers,
      body: JSON.stringify({ message: question, conversationId }),
      signal: AbortSignal.timeout(50_000),
    });
  } catch {
    return jsonError("JARVIS Brain is unavailable.", 502);
  }

  if (!upstream.ok) {
    const status = upstream.status === 429 ? 429 : upstream.status === 503 ? 503 : 502;
    return jsonError(status === 429 ? "JARVIS is busy. Try again shortly." : "JARVIS Brain could not answer.", status);
  }

  let result: { reply?: unknown };
  try {
    result = await upstream.json() as { reply?: unknown };
  } catch {
    return jsonError("JARVIS Brain returned an invalid response.", 502);
  }

  if (typeof result.reply !== "string" || !result.reply.trim()) {
    return jsonError("JARVIS Brain returned an empty response.", 502);
  }

  const headers = new Headers({
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  if (!cookieValue) {
    headers.append(
      "Set-Cookie",
      `jarvis_conversation=${conversationId}; HttpOnly; Secure; SameSite=Lax; Path=/api/ask; Max-Age=2592000`,
    );
  }

  return new Response(result.reply, { status: 200, headers });
};
