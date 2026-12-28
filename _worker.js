// EasyStudy — Cloudflare Pages advanced-mode worker (_worker.js)
//
// This file must stay at the project root. Cloudflare drag-and-drop (Direct
// Upload) deploys a root _worker.js alongside the static assets, and every
// request passes through this worker first: calls to /api/gemini are proxied
// to Google's Gemini API; everything else is served from static assets.
//
// LIVE AI SETUP (one time, in the Cloudflare dashboard — never in code):
//   Pages project (easystudy) -> Settings -> Variables and Secrets -> Add
//   Name:  GEMINI_API_KEY
//   Type:  Secret (Encrypt)     <- paste your Google AI Studio key here only
//   Environments: Production (and Preview if you want previews to work)
//   Then redeploy (Deployments -> latest -> Retry, or upload the zip again).
// Optional plain-text variable: GEMINI_MODEL (defaults to gemini-3.8-flash).
//
// SECURITY: the key is read from env at runtime and is never sent to the
// browser. The endpoint itself is public to anyone who can reach the site,
// so keep an eye on your Google AI Studio quota/usage.

const DEFAULT_MODEL = 'gemini-3.8-flash';
const MAX_BODY_CHARS = 18000000; // ~18 MB of JSON (inline uploads included)

function getApiKey(env) {
  return env.GEMINI_API_KEY || env.GOOGLE_AI_API_KEY || env.GOOGLE_GENERATIVE_AI_API_KEY || '';
}

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
  };
}

function jsonResponse(obj, status) {
  return new Response(JSON.stringify(obj), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json', ...corsHeaders() },
  });
}

function originAllowed(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return true; // non-browser clients (curl, health checks)
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch (e) {
    return false;
  }
}

function pickModel(env, requested) {
  const valid = (m) => typeof m === 'string' && /^gemini-[a-z0-9][a-z0-9.\-]*$/i.test(m);
  if (valid(env.GEMINI_MODEL)) return env.GEMINI_MODEL;
  if (valid(requested)) return requested;
  return DEFAULT_MODEL;
}

async function handleGemini(request, env) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders() });
  }

  const key = getApiKey(env);
  const defaultModel = pickModel(env, null);

  // Health check used by the frontend to show "connected" vs "demo mode".
  // Reveals only whether a key is configured — never the key itself.
  if (request.method === 'GET') {
    return jsonResponse({ ok: true, configured: Boolean(key), model: defaultModel }, 200);
  }
  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed. Use GET (health) or POST (generate).' }, 405);
  }
  if (!originAllowed(request)) {
    return jsonResponse({ error: 'Forbidden origin' }, 403);
  }
  if (!key) {
    return jsonResponse({
      error: 'GEMINI_API_KEY is not configured. In Cloudflare: Pages project -> Settings -> ' +
        'Variables and Secrets -> Add secret GEMINI_API_KEY, then redeploy.',
    }, 500);
  }

  let payload;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_CHARS) {
      return jsonResponse({ error: 'Request too large' }, 413);
    }
    payload = JSON.parse(raw);
  } catch (e) {
    return jsonResponse({ error: 'Invalid JSON request' }, 400);
  }

  const contents = payload && payload.contents;
  if (!Array.isArray(contents) || !contents.length || contents.length > 40 ||
      !contents.every((c) => c && Array.isArray(c.parts) && c.parts.length)) {
    return jsonResponse({ error: 'Invalid contents: expected 1-40 turns, each with parts' }, 400);
  }

  // Whitelist a few generation settings; ignore everything else from the client.
  const generationConfig = {};
  if (payload.generationConfig && typeof payload.generationConfig === 'object') {
    const gc = payload.generationConfig;
    if (typeof gc.temperature === 'number') {
      generationConfig.temperature = Math.min(2, Math.max(0, gc.temperature));
    }
    if (typeof gc.maxOutputTokens === 'number') {
      generationConfig.maxOutputTokens = Math.min(8192, Math.max(1, Math.round(gc.maxOutputTokens)));
    }
    // Thinking level only (never thinkingBudget — sending both is rejected).
    if (gc.thinkingConfig && typeof gc.thinkingConfig === 'object') {
      const lvl = typeof gc.thinkingConfig.thinkingLevel === 'string'
        ? gc.thinkingConfig.thinkingLevel.toUpperCase() : '';
      if (['MINIMAL', 'LOW', 'MEDIUM', 'HIGH', 'XHIGH'].includes(lvl)) {
        generationConfig.thinkingConfig = { thinkingLevel: lvl };
      }
    }
  }
  if (payload.json === true) generationConfig.responseMimeType = 'application/json';

  const upstreamBody = { contents, generationConfig };
  if (typeof payload.system === 'string' && payload.system.trim()) {
    upstreamBody.systemInstruction = { parts: [{ text: payload.system.slice(0, 8000) }] };
  }

  const model = pickModel(env, payload.model);
  const streaming = payload.stream === true;
  const upstreamSuffix = streaming ? ':streamGenerateContent?alt=sse' : ':generateContent';
  let upstream;
  try {
    upstream = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/' +
        encodeURIComponent(model) + upstreamSuffix,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': key,
        },
        body: JSON.stringify(upstreamBody),
      }
    );
  } catch (e) {
    return jsonResponse({ error: 'Could not reach the Gemini API' }, 502);
  }

  // Streaming: pass the SSE body straight through so the browser can render
  // tokens as they arrive instead of waiting for the complete reply.
  if (streaming && upstream.ok && upstream.body) {
    return new Response(upstream.body, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'X-Accel-Buffering': 'no',
        ...corsHeaders(),
      },
    });
  }

  const text = await upstream.text();
  return new Response(text, {
    status: upstream.status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders() },
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;
    if (path === '/api/gemini') {
      return handleGemini(request, env);
    }
    // Advanced-mode Pages: forward everything else to the static assets.
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response('Asset binding not available', { status: 500 });
  },
};
