# JARVIS Brain API

A standalone AI backend. It does not use n8n and does not modify the React dashboard internals.

## Included in this first backend slice

- Authenticated owner-only API using a server-side bearer token.
- OpenAI Responses API provider adapter (default model: `gpt-6-luna`).
- D1-backed conversation history.
- D1-backed long-term memory (create/list/delete).
- Saved memories are supplied as context to chat.
- Basic per-IP request throttling and input size limits.
- Daily scheduled cleanup of stale rate-limit rows.
- Strict configured-origin CORS.

## Required Cloudflare setup

1. Create a D1 database named `jarvis-brain-db`.
2. Copy its database ID into `wrangler.toml`.
3. Apply `migrations/0001_init.sql` with `npm run db:remote`.
4. Set secrets:
   - `JARVIS_API_TOKEN`: generate a long random secret; keep it private.
   - `OPENAI_API_KEY`: provider key.
5. Confirm `OPENAI_MODEL` is enabled for your OpenAI API project and review current API pricing.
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

All `/v1/*` routes require `Authorization: Bearer <JARVIS_API_TOKEN>`. Chat requests are sent to the OpenAI Responses API; the model is configured in `wrangler.toml`.

## Current limitations

This is the first independent brain service, not a finished autonomous agent. It has no tools, Gmail/WhatsApp access, voice provider, device control, or semantic/vector memory search yet. Do not expose it publicly until secrets, D1, deployment, and end-to-end authentication tests are complete.

## Required owner-only access gate before public deployment

The dashboard's Pages `/api/ask` adapter is not a login system. Same-origin checks and hidden server secrets do not make a public page owner-only. Before enabling AI chat or deploying this adapter, protect the Pages hostname with a Cloudflare Access self-hosted application and an allow policy limited to the owner's identity. Access is not currently enabled on the Cloudflare account, so this prerequisite is still outstanding. The Pages Function must also validate the `Cf-Access-Jwt-Assertion` against the Access team's JWKS, issuer, and application audience; do not treat the presence of the header alone as proof. Configure this before production use. Public chat must not be exposed while saved owner memories are injected into prompts.

## Connect the existing Cloudflare Pages dashboard

The repository includes `functions/api/ask.ts`, a same-origin Cloudflare Pages Function that adapts the dashboard's existing `POST /api/ask` call to `POST /v1/chat` on JARVIS Brain. It keeps the owner bearer token on the server and uses an HttpOnly conversation cookie so follow-up questions retain their conversation.

Configure these values in the **Cloudflare Pages project** for the dashboard (Production and Preview environments as needed):

- Build-time variable: `VITE_LLM=on`.
- Pages Function runtime variable: `JARVIS_BRAIN_URL=https://<your-deployed-brain-worker>.workers.dev`.
- Pages Function secret: `JARVIS_API_TOKEN` (the same owner token configured as a secret on the Brain Worker).

Configure these **Worker secrets** on the Brain Worker:

- `JARVIS_API_TOKEN`: a long random owner-only secret.
- `OPENAI_API_KEY`: the provider API key.

Do not put either secret in a `VITE_*` variable, browser storage, source code, or Git. The Pages Function is only a secure proxy; it does not make the Brain live until the Worker is deployed and its secrets are configured.

Before enabling the Pages build variable, deploy the Brain Worker and test `GET /health` plus an authenticated `POST /v1/chat`. Then deploy the Pages project and test a real dashboard conversation. Keep the existing React component files unchanged.
