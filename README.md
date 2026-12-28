# EasyStudy — Chat Interface (Foundation)

A clean, ChatGPT-style study workspace. Upload messy notes and turn them into flashcards, quizzes and study plans.

## Interface

- Sidebar: **Home** (chat), **Flashcards**, **Mock Test**, **Study Plan**
- Flashcards: flip cards, Again/Hard/Good/Easy spaced-repetition ratings, Biology/Physics/History decks
- Mock Test: topic picker, timed questions, instant explanations and score
- Study Plan: enter subject + exam date to generate a day-by-day plan with checkable tasks
- Chat area with welcome screen and suggestion prompts
- Composer with **upload button**, text box, voice placeholder and **send button**
- Professional icons only (inline SVG, Lucide-style) — no emoji
- Logo shown once only, centred in the chat area
- Predictive Arc (Originkit) WebGL shader background behind the chat — when a message is sent the arc sinks down behind the composer so the chat area clears, and it rises back on Home reset; suggestion cards and the composer are glass (backdrop blur)

## Run

```bash
cd studyforge
python3 -m http.server 8000
# open http://localhost:8000
```

## Structure

```
studyforge/
  index.html      # Layout: sidebar, chat, composer
  css/styles.css  # ChatGPT-style design system
  js/app.js       # Chat logic + MockAI (swap point for real API)
  js/predictive-arc.js  # Predictive Arc WebGL background (exact supplied shader/preset)
  js/features.js      # Flashcards (SRS), Mock Test (timed quiz), Study Plan views
  js/thought-line.js  # ThoughtLine thinking animation (vanilla port of the supplied component)
  js/ai-client.js     # Gemini client -> talks to /api/gemini (worker), never holds a key
  _worker.js          # Cloudflare Pages advanced-mode worker: proxies /api/gemini, reads the secret
```

## Try it

- Click a suggestion card, or type a topic (photosynthesis, Newton's laws, Modern India)
- With live AI configured (below): chat with Gemini, attach PDF/image/audio or .txt notes in chat, generate flashcards in **Flashcards**, generate questions in **Mock Test**, and generate a personalised **Study Plan** from a subject + exam date
- Without live AI (e.g. local `python3 -m http.server` preview), every feature automatically falls back to the built-in demo content
- Chat attachments: `.txt`/`.md` are read as text; PDF, image and audio files up to 10 MB are sent to Gemini; other types (PPTX/DOCX) should be exported to PDF or pasted as text

## Live AI (Google Gemini) — Cloudflare secret setup

Architecture: browser -> `POST /api/gemini` (same origin) -> `_worker.js` -> Google Gemini API.
The worker reads the key from the `GEMINI_API_KEY` secret at runtime and sends it upstream in a
header. **The key is never in the browser, the code, or this zip** — and never paste it into chat/Git.

Why `_worker.js`? Cloudflare drag-and-drop (Direct Upload) deploys a root `_worker.js` together
with your static assets, while a `functions/` folder needs Wrangler or Git integration.

1. Upload this zip to your Pages project as usual (the `_worker.js` at the zip root deploys with it).
2. In the Cloudflare dashboard: **Workers & Pages -> your project (easystudy) -> Settings ->
   Variables and Secrets -> Add**. Name: `GEMINI_API_KEY`, type **Secret** (Encrypt), value: paste
   your Google AI Studio key **here only**. Enable for **Production** (and Preview if you use it), then Save.
   Optional: add a plain variable `GEMINI_MODEL` to override the default model (`gemini-3.8-flash`).
3. Redeploy so the secret takes effect: **Deployments -> latest deployment -> Retry deployment**,
   or simply upload the zip again as a new deployment.
4. Verify: open `https://<your-project>.pages.dev/api/gemini` — you should see
   `{"ok":true,"configured":true,"model":"gemini-3.8-flash"}`. `"configured":false` means the
   secret is missing or the redeploy has not happened yet. The site footer switches from
   "Demo mode" to "EasyStudy AI is connected" automatically.

Notes:
- Speed: chat replies stream token-by-token (the worker passes through Gemini's
  `streamGenerateContent` SSE with proxy buffering disabled), so text starts appearing
  almost immediately. Thinking is **LOW** on the chat model (`gemini-3.8-flash`) and
  **MINIMAL** on `gemini-3.5-flash-lite`, which also handles Flashcards / Mock Test /
  Study Plan JSON (falling back to the chat model if unavailable for your key).
  A 12-second idle watchdog aborts a stalled chat stream and retries on flash-lite,
  after which the rest of the session keeps using the fast model. Chat replies are
  capped at 1000 output tokens and kept brief by the system prompt; attached text is
  capped at 25k characters and large images are downscaled to 1280px before sending.
  Setting `GEMINI_MODEL` overrides the model everywhere. The waiting state uses the
  ThoughtLine animation (breathing sparkle, shimmer label, live timer pill, blur-settle to "Thought for Xs").
- The `/api/gemini` endpoint is reachable by anyone who can visit your site, so watch your quota
  in Google AI Studio and rotate the key immediately if it ever leaks.
- Local preview (`python3 -m http.server`) has no worker, so the site runs in demo mode there —
  that is expected. The worker can be run locally with `wrangler pages dev` plus a git-ignored
  `.dev.vars` file containing `GEMINI_API_KEY=...`.

## Roadmap

- [ ] Accounts/login and per-user plan saving (backend database)
- [ ] PPTX/DOCX text extraction before sending to Gemini
- [ ] Streaming chat replies
- [ ] Payments (Razorpay / Stripe) + Free/Pro plans


## Chat study actions (flashcards / mock test / study plan from chat)

When you ask in chat — for example "make flashcards on Newton's laws", "create a mock test on photosynthesis", or "make a study plan for biology on 2030-01-15" — EasyStudy detects the intent, generates the flashcards / questions / plan from your message, the conversation, and any attached PDF/image/audio (or .txt notes), and shows a short confirmation reply.

Every AI reply now also carries three glass icon buttons: **Flashcards**, **Mock test**, and **Study plan**. Clicking one generates that material from the message context (if the AI hasn't already made it) and opens the corresponding sidebar screen — exactly like clicking the sidebar item. Clicking **Home** in the sidebar returns to your preserved chat, and the Predictive Arc background rises back behind the welcome screen.

Study plans are capped to a focused final 14 study days plus exam day, so far-off exam dates stay practical.
