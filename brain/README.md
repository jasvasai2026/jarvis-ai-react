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
