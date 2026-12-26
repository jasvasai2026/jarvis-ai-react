# JARVIS Brain API

A standalone AI backend. It does not use n8n and does not modify the React dashboard internals.

## Included in this first backend slice

- Owner-only API requiring both a server-side Pages-to-Worker bearer token and a live owner session.
- Configurable Gemini `generateContent` provider (default) with a Gemini fallback model on temporary 503 responses.
- Optional OpenAI Responses API provider adapter (`AI_PROVIDER=openai`).
- D1-backed conversation history.
- D1-backed long-term memory (create/list/delete).
- Saved memories are supplied as context to chat.
- Basic per-IP request throttling and input size limits.
- Daily scheduled cleanup of stale rate-limit rows.
- Strict configured-origin CORS.

## Required Cloudflare setup

1. Create a D1 database named `jarvis-brain-db`.
2. Copy its database ID into `wrangler.toml`.
3. Apply all migrations with `npm run db:remote` (including `0002_auth_sessions.sql`).
4. Generate owner credentials locally with `npm run auth:hash`. Use a genuinely random passphrase of at least 20 characters. The command prints `JARVIS_AUTH_PEPPER` and `JARVIS_OWNER_PASSWORD_HASH`.
5. Set encrypted Worker secrets:
   - `JARVIS_API_TOKEN`: generate a long random server-to-server secret; keep it private.
   - `GEMINI_API_KEY`: Google AI Studio API key when `AI_PROVIDER=gemini`; alternatively use `OPENAI_API_KEY` when `AI_PROVIDER=openai`.
   - `JARVIS_AUTH_PEPPER`: generated 256-bit pepper.
   - `JARVIS_OWNER_PASSWORD_HASH`: generated salted HMAC verifier.
5. Confirm the selected model is enabled for the provider project and review its current API pricing.
6. Deploy with `npm run deploy`.

Never put provider keys or the owner token in browser code, Git, or a `VITE_*` variable.

## Testing

- `npm test` runs the mocked route tests and local D1 integration tests.
- The integration tests use Wrangler's local Worker/D1 test harness; they do not connect to the production database.

## API

- `GET /health` — service health and whether the model key is configured.
- `POST /v1/chat` — JSON: `{"message":"Hello","conversationId":"optional-stable-id"}`
- `GET /v1/memories` — list saved memories.
- `POST /v1/memories` — JSON: `{"category":"preference","content":"..." }`
- `DELETE /v1/memories/:id` — delete a saved memory.

All owner data routes require `Authorization: Bearer <JARVIS_API_TOKEN>` plus a valid `X-Jarvis-Session`. `POST /v1/auth/login` verifies the owner password and issues a random session; `POST /v1/auth/verify` checks it; `POST /v1/auth/logout` revokes it. Chat requests use the provider selected by `AI_PROVIDER`. Gemini uses `GEMINI_MODEL` and optional `GEMINI_FALLBACK_MODEL`; OpenAI uses `OPENAI_MODEL` and `OPENAI_BASE_URL`. Provider keys remain encrypted Worker secrets.

## Current limitations

This is the first independent brain service, not a finished autonomous agent. It has no tools, Gmail/WhatsApp access, voice provider, device control, or semantic/vector memory search yet. Do not expose it publicly until secrets, D1, deployment, and end-to-end authentication tests are complete.

## Owner login gate before public deployment

Cloudflare Access is not required for this card-free setup. The Pages project adds a separate login page and middleware. Anonymous dashboard document requests are redirected to `/login`; API requests are rejected. The Pages Function validates the opaque session against the Brain Worker before serving protected dashboard routes. The Worker stores only SHA-256 session-token hashes in D1, enforces a 30-minute idle timeout and 12-hour absolute lifetime, and revokes sessions on logout. The browser cookie is `HttpOnly; Secure; SameSite=Strict` with the `__Host-` prefix.

Cloudflare Workers Free has a 10 ms CPU budget, so the owner password verifier uses HMAC-SHA256 with a separate 256-bit Worker secret (pepper) and random salt rather than an expensive password KDF. This is a deliberate Free-plan trade-off, not equivalent to a memory-hard password hash. Use a genuinely random passphrase of at least 20 characters. If both Worker secrets are exposed, the verifier can be tested offline. Login is limited to five attempts per IP per 15-minute window. This is a single-owner password gate, not MFA.

Do not expose the Brain endpoint until the new D1 migration is applied, all secrets are configured, the Worker and Pages code are deployed, and owner login plus anonymous-denial tests pass. No production deployment or migration is performed by this PR.

## Connect the existing Cloudflare Pages dashboard

The repository includes `functions/api/ask.ts`, a same-origin Cloudflare Pages Function that adapts the dashboard's existing `POST /api/ask` call to `POST /v1/chat` on JARVIS Brain. It keeps the owner bearer token on the server and uses an HttpOnly conversation cookie so follow-up questions retain their conversation.

Configure these values in the **Cloudflare Pages project** for the dashboard (Production and Preview environments as needed):

- Build-time variable: `VITE_LLM=on`.
- Pages Function runtime variable: `JARVIS_BRAIN_URL=https://<your-deployed-brain-worker>.workers.dev`.
- Pages Function secret: `JARVIS_API_TOKEN` (the same server-to-server token configured on the Brain Worker).

Configure these **Worker secrets** on the Brain Worker:

- `JARVIS_API_TOKEN`: a long random server-to-server secret.
- `GEMINI_API_KEY`: required when `AI_PROVIDER=gemini`; or `OPENAI_API_KEY` when `AI_PROVIDER=openai`.
- `JARVIS_AUTH_PEPPER`: generated 256-bit pepper.
- `JARVIS_OWNER_PASSWORD_HASH`: generated salted HMAC verifier.

Do not put either secret in a `VITE_*` variable, browser storage, source code, or Git. The Pages Function is only a secure proxy; it does not make the Brain live until the Worker is deployed and its secrets are configured.

The default configuration selects Gemini to match the existing MAYA/JARVIS AI provider. The Gemini API key cannot be copied out of the existing Worker by Cloudflare; it must be set as a new encrypted secret on this Brain Worker. Never paste it into chat or Git.

Before enabling the Pages build variable, deploy the Brain Worker and test `GET /health` plus an authenticated `POST /v1/chat`. Then deploy the Pages project and test a real dashboard conversation. Keep the existing React component files unchanged.
