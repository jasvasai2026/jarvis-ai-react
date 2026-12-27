interface Env {
  JARVIS_BRAIN_URL: string;
  JARVIS_API_TOKEN: string;
}
interface Context { request: Request; env: Env; }

const response = (status: number, location: string, cookie?: string) => {
  const headers = new Headers({ Location: location, "Cache-Control": "no-store" });
  if (cookie) headers.append("Set-Cookie", cookie);
  return new Response(null, { status, headers });
};

export const onRequestPost = async ({ request, env }: Context): Promise<Response> => {
  const origin = request.headers.get("Origin");
  if (!origin || origin !== new URL(request.url).origin) return response(303, "/login?error=1");
  if (!env.JARVIS_BRAIN_URL || !env.JARVIS_API_TOKEN) return response(303, "/login?error=setup");
  const contentType = request.headers.get("Content-Type") ?? "";
  if (!contentType.toLowerCase().includes("application/x-www-form-urlencoded")) return response(303, "/login?error=1");
  const declared = Number(request.headers.get("Content-Length") ?? 0);
  if (declared > 4096) return response(303, "/login?error=1");
  let body = "";
  try { body = await request.text(); } catch { return response(303, "/login?error=1"); }
  if (new TextEncoder().encode(body).byteLength > 4096) return response(303, "/login?error=1");
  const password = new URLSearchParams(body).get("password") ?? "";
  if (password.length < 20 || password.length > 1024) return response(303, "/login?error=1");

  try {
    const headers = new Headers({
      Authorization: `Bearer ${env.JARVIS_API_TOKEN}`,
      "Content-Type": "application/json",
    });
    const ip = request.headers.get("CF-Connecting-IP");
    if (ip) headers.set("X-Jarvis-Client-IP", ip);
    const upstream = await fetch(env.JARVIS_BRAIN_URL.replace(/\/$/, "") + "/v1/auth/login", {
      method: "POST",
      headers,
      body: JSON.stringify({ password }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!upstream.ok) return response(303, "/login?error=1");
    const result = await upstream.json() as { token?: unknown };
    if (typeof result.token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(result.token)) {
      return response(303, "/login?error=1");
    }
    return response(303, "/", `__Host-jarvis_session=${result.token}; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200`);
  } catch {
    return response(303, "/login?error=setup");
  }
};
