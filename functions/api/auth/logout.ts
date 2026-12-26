interface Env { JARVIS_BRAIN_URL: string; JARVIS_API_TOKEN: string; }
interface Context { request: Request; env: Env; }

export const onRequestPost = async ({ request, env }: Context): Promise<Response> => {
  const origin = request.headers.get("Origin");
  if (!origin || origin !== new URL(request.url).origin) return new Response("Forbidden", { status: 403 });
  const token = request.headers.get("Cookie")?.match(/(?:^|;\\s*)__Host-jarvis_session=([A-Za-z0-9_-]{43})(?:;|$)/)?.[1];
  if (token && env.JARVIS_BRAIN_URL && env.JARVIS_API_TOKEN) {
    try {
      await fetch(env.JARVIS_BRAIN_URL.replace(/\/$/, "") + "/v1/auth/logout", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.JARVIS_API_TOKEN}`,
          "X-Jarvis-Session": token,
        },
        signal: AbortSignal.timeout(10_000),
      });
    } catch { /* Cookie is still cleared locally; server expiry remains the backstop. */ }
  }
  return new Response(null, {
    status: 303,
    headers: {
      Location: "/login",
      "Cache-Control": "no-store",
      "Set-Cookie": "__Host-jarvis_session=; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=0",
    },
  });
};
