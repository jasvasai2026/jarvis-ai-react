interface Env { JARVIS_BRAIN_URL: string; JARVIS_API_TOKEN: string; }
interface Context { request: Request; env: Env; next: () => Promise<Response>; }

export const onRequest = async ({ request, env, next }: Context): Promise<Response> => {
  const url = new URL(request.url);
  if (url.pathname === "/login" || url.pathname === "/api/auth/login" || url.pathname === "/api/auth/logout") return next();
  const wantsHtml = (request.headers.get("Accept") ?? "").includes("text/html");
  const isApi = url.pathname.startsWith("/api/");

  // Public, display-only dashboard preview. API routes remain behind owner authentication.
  if (url.pathname === "/" && url.searchParams.get("view") === "1" && wantsHtml) {
    const response = await next();
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "no-store");
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
  if (!wantsHtml && !isApi) return next();

  const token = request.headers.get("Cookie")?.match(/(?:^|;\s*)__Host-jarvis_session=([A-Za-z0-9_-]{43})(?:;|$)/)?.[1];
  let valid = false;
  if (token && env.JARVIS_BRAIN_URL && env.JARVIS_API_TOKEN) {
    try {
      const check = await fetch(env.JARVIS_BRAIN_URL.replace(/\/$/, "") + "/v1/auth/verify", {
        method: "POST",
        headers: { Authorization: `Bearer ${env.JARVIS_API_TOKEN}`, "X-Jarvis-Session": token },
        signal: AbortSignal.timeout(8_000),
      });
      valid = check.ok;
    } catch { valid = false; }
  }
  if (valid) {
    const response = await next();
    if (!wantsHtml) return response;
    // Never allow an authenticated dashboard document to be cached and replayed
    // to another browser without its own owner session.
    const headers = new Headers(response.headers);
    headers.set("Cache-Control", "private, no-store");
    headers.append("Vary", "Cookie");
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }
  if (isApi) return new Response(JSON.stringify({ error: "Owner login required." }), {
    status: 401, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
  return new Response(null, { status: 302, headers: { Location: "/login", "Cache-Control": "no-store" } });
};
