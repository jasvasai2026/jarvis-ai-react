interface Context { request: Request; }
export const onRequestGet = async (_context: Context): Promise<Response> => {
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>JARVIS Logout</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#070b12;color:#e8f1ff;font:16px system-ui}main{padding:30px;border:1px solid #26364b;border-radius:16px;background:#101a28}button{padding:12px 22px;border:0;border-radius:8px;background:#79c9ff;font-weight:700}</style><main><h2>End JARVIS session?</h2><form method="post" action="/api/auth/logout"><button>Log out securely</button></form></main></html>`;
  return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'" } });
};
