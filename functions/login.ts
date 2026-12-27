interface Context { request: Request; }
export const onRequestGet = async ({ request }: Context): Promise<Response> => {
  const error = new URL(request.url).searchParams.get("error");
  const message = error === "setup"
    ? "Login service is not configured yet. The owner setup must be completed first."
    : error ? "Password was incorrect or login is temporarily unavailable." : "Private owner access";
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>JARVIS Owner Login</title><style>
  *{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#070b12;color:#e8f1ff;font:16px system-ui,sans-serif}
  main{width:min(92vw,420px);padding:32px;border:1px solid #26364b;border-radius:18px;background:#101a28;box-shadow:0 20px 80px #0008}
  h1{letter-spacing:.16em;font-size:22px;margin:0 0 8px}p{color:#9fb2c9;line-height:1.5}label{display:block;margin:24px 0 8px;color:#c9d8ea}
  input{width:100%;padding:14px;border-radius:9px;border:1px solid #38506b;background:#08111d;color:white;font:inherit}
  button{width:100%;margin-top:18px;padding:14px;border:0;border-radius:9px;background:#79c9ff;color:#07111b;font-weight:700;font-size:15px;cursor:pointer}
  .hint{font-size:13px;color:#f0b7a8;min-height:20px}</style><main><h1>JARVIS</h1><p>Owner authentication required. Sign in to open your private assistant.</p><form method="post" action="/api/auth/login"><label for="password">Owner password</label><input id="password" name="password" type="password" minlength="20" maxlength="1024" autocomplete="current-password" required autofocus><button type="submit">Unlock JARVIS</button></form><p class="hint">${message.replace(/[&<>"]/g, (c) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", "\"":"&quot;" }[c] ?? c))}</p></main></html>`;
  return new Response(html, { headers: {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  }});
};
