# Jarvis 2.0

A voice-run control room for the browser. Say or type something, and the glowing core turns into what Jarvis is talking about:
revenue becomes a city, visitors a globe, servers become racks. It finds a failed deploy, asks you, and rolls it back.

Built with React, TypeScript, Three.js and GSAP.

## Run it

```bash
npm install
npm run dev
```

## Controls

- **Space**, or a click on the core: wake Jarvis
- **Type, or press the microphone:** `update`, `revenue`, `visitors`, `servers`, `stand down`
- **Esc:** fold everything away
- Type `break it` before a rollback to see one that stops half way

The microphone uses the browser's speech recognition (Chrome, Edge, Safari).

## Make it yours

| What | Where |
| --- | --- |
| Colours: six looks, or add your own | `look` in `src/main.tsx`, `src/jarvis/looks.ts` |
| Numbers, services, cities, agenda, rollback steps | `src/jarvis/data.ts` |
| What Jarvis says, and when | `src/jarvis/assistant.ts` |
| The voice: sound files and the time of each word | `src/jarvis/assets/`, `src/jarvis/lines.ts` |
| Shapes of the core | `src/jarvis/core/shapes.ts` |
| Position of the panels | `src/jarvis/layout.ts` |

## Add your AI: LLM, text to speech, speech to text

It runs without any key: Jarvis then knows its own commands, reads other replies with the browser's voice and listens with the
browser's speech recognition. Each service can be switched on separately:

| Service | What it does | Switch | Settings |
| --- | --- | --- | --- |
| LLM | answers any question | `VITE_LLM=on` | `LLM_URL`, `LLM_KEY`, `LLM_MODEL` |
| Text to speech | speaks those answers | `VITE_TTS=on` | `TTS_URL`, `TTS_KEY`, `TTS_MODEL`, `TTS_VOICE` |
| Speech to text | understands the microphone | `VITE_STT=on` | `STT_URL`, `STT_KEY`, `STT_MODEL` |

1. Copy the settings file and fill it in:

   ```bash
   cp .env.example .env
   ```

2. Start the server and the page, in two terminals:

   ```bash
   npm run server
   npm run dev
   ```

Any provider with an OpenAI-style API works, also a model on your own computer: put its address in `..._URL`. For a provider with a
different API, change the matching route in `server.mjs`. Restart both after changing `.env`.

- **Keys stay on the server.** Only put them in `.env`, which git ignores, and never in a name that starts with `VITE_`: those end up in the page.
- **Before you put it online,** host `server.mjs` with a login and a rate limit. As it is, it only answers on your own computer.
- Jarvis's character is the `PROMPT` in `server.mjs`.
- The words `update`, `revenue`, `visitors` and `servers` start the built-in reports; everything else goes to the LLM. Change that in `hear` in
  `src/jarvis/assistant.ts`.
- The built-in lines ("Good morning, boss") are sound files and keep their voice. Replace them in `src/jarvis/assets/` and `lines.ts`.

## Connect your own backend

All figures are sample data, and nothing is really rolled back until you connect it:

```tsx
<Jarvis
  look="emerald-grid"
  {...services}
  onRollback={async () => (await fetch('/your/rollback', { method: 'POST' })).ok}
/>
```

`onRollback` does the real work. Return `false` and Jarvis stops and offers to try again. The figures are in `src/jarvis/data.ts`.

Fonts: Geist and Martian Mono, SIL Open Font License 1.1.

---

Want a Jarvis built for your own use case? DM [@starloom.in](https://instagram.com/starloom.in). Leave a ⭐ if you like it!

## Private owner login for the standalone Brain

The Pages dashboard uses an isolated owner-login layer. It does not modify the React dashboard source.

- Passwords are verified with HMAC-SHA256 using a separate 256-bit Worker-only pepper and a random per-owner salt. This deliberately avoids expensive PBKDF2 work that can exceed the Workers Free 10 ms CPU budget.
- Successful login creates a random 256-bit session. Only its SHA-256 hash is stored in D1.
- The browser receives an `HttpOnly; Secure; SameSite=Strict; __Host-` cookie. JavaScript cannot read the session.
- Sessions expire after 30 minutes idle or 12 hours absolute. Logout revokes the server-side session.
- Login is limited to 5 attempts per IP per 15-minute window.
- The Worker still requires the private Pages-to-Worker bearer secret as well as a valid owner session.
- This is a single-owner password gate, not MFA or a full identity provider. The separate pepper means compromise of only one of the two Worker secrets is not enough to verify guesses offline; if both secrets are compromised, the verifier is fast to test offline. Therefore use a genuinely random 20+ character passphrase, protect both secrets, and rotate them if exposed.

### Owner setup (manual Cloudflare secrets; no payment card required)

1. In the `brain` folder run `npm run auth:hash` in a local terminal. Enter a strong passphrase of at least 14 characters. The script masks the input and prints two values: `JARVIS_AUTH_PEPPER` and `JARVIS_OWNER_PASSWORD_HASH`. Set both as encrypted Worker secrets. Do not paste the password into chat or commit either secret.
2. In Cloudflare, open the `jarvis-brain-api` Worker settings and add both encrypted secrets `JARVIS_AUTH_PEPPER` and `JARVIS_OWNER_PASSWORD_HASH` using the generated values.
3. Set the Worker secret `JARVIS_API_TOKEN` to a fresh, strong random secret.
4. In the Pages project `jarvis-react-public-preview`, set encrypted secrets `JARVIS_API_TOKEN` (the same value) and `JARVIS_BRAIN_URL` (the deployed Brain Worker URL).
5. Apply the new D1 migration `0002_auth_sessions.sql` to the Brain database before enabling the new login flow.
6. Deploy the Worker and Pages Function code only after reviewing the PR and approving deployment. Then visit `/login` on the dashboard.

The code changes and tests in this branch are not live until the PR is merged and deployments/migration are separately approved. Do not expose the dashboard Brain endpoint before this setup is complete.
