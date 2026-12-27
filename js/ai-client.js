// EasyStudy — Gemini AI client (frontend)
//
// Talks to the same-origin proxy at /api/gemini (Cloudflare _worker.js).
// The Google API key never touches the browser: it lives only as the
// GEMINI_API_KEY secret in Cloudflare and is injected by the worker.
//
// To use a standalone worker instead of the Pages _worker.js, set
//   window.EASYSTUDY_AI_ENDPOINT = 'https://your-worker.workers.dev';
// in a small script tag BEFORE this file, or edit ENDPOINT below.
// Change the model by editing DEFAULT_MODEL (or set GEMINI_MODEL in Cloudflare).

window.EasyStudyAI = (function () {
  var DEFAULT_MODEL = 'gemini-3.8-flash';
  var ENDPOINT = window.EASYSTUDY_AI_ENDPOINT || '/api/gemini';
  var configuredState = null; // null = unknown, true/false after ping or a call

  function extractText(data) {
    try {
      var parts = data.candidates[0].content.parts;
      return parts.map(function (p) { return p.text || ''; }).join('').trim();
    } catch (e) {
      return '';
    }
  }

  function ping() {
    return fetch(ENDPOINT, { method: 'GET' })
      .then(function (res) {
        if (!res.ok) throw new Error('AI endpoint not available (' + res.status + ')');
        return res.json();
      })
      .then(function (info) {
        configuredState = Boolean(info && info.configured);
        return info;
      })
      .catch(function (err) {
        configuredState = false;
        if (window.console) console.warn('EasyStudyAI ping failed:', err && err.message);
        return { configured: false };
      });
  }

  // opts: { system, prompt, contents, json, temperature, maxOutputTokens, model }
  // Provide either `contents` (chat turns) or a single `prompt` string.
  async function generate(opts) {
    opts = opts || {};
    var contents = opts.contents;
    if (!contents) {
      contents = [{ role: 'user', parts: [{ text: String(opts.prompt || '') }] }];
    }
    var generationConfig = {};
    if (typeof opts.temperature === 'number') generationConfig.temperature = opts.temperature;
    if (typeof opts.maxOutputTokens === 'number') generationConfig.maxOutputTokens = opts.maxOutputTokens;

    var res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: opts.model || DEFAULT_MODEL,
        system: opts.system || '',
        contents: contents,
        generationConfig: generationConfig,
        json: opts.json === true,
      }),
    });

    var data = null;
    try { data = await res.json(); } catch (e) { /* non-JSON error page */ }

    if (!res.ok) {
      var msg = (data && data.error && data.error.message) || (data && data.error) ||
        ('AI request failed (' + res.status + ')');
      throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
    }

    var text = extractText(data);
    if (!text) throw new Error('Empty response from AI');
    configuredState = true;
    return text;
  }

  function parseJson(text) {
    var cleaned = String(text).replace(/```(?:json)?/gi, '').trim();
    try { return JSON.parse(cleaned); } catch (e) { /* fall through to substring extraction */ }
    var start = Math.min(
      cleaned.indexOf('[') === -1 ? Infinity : cleaned.indexOf('['),
      cleaned.indexOf('{') === -1 ? Infinity : cleaned.indexOf('{')
    );
    var end = Math.max(cleaned.lastIndexOf(']'), cleaned.lastIndexOf('}'));
    if (!isFinite(start) || end <= start) throw new Error('AI did not return valid JSON');
    return JSON.parse(cleaned.slice(start, end + 1));
  }

  async function generateJson(opts) {
    var text = await generate(Object.assign({}, opts, { json: true }));
    return parseJson(text);
  }

  return {
    ping: ping,
    generate: generate,
    generateJson: generateJson,
    endpoint: ENDPOINT,
    model: DEFAULT_MODEL,
    get configured() { return configuredState; },
  };
})();
