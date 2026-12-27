// EasyStudy — Gemini AI client (frontend)
//
// Talks to the same-origin proxy at /api/gemini (Cloudflare _worker.js).
// The Google API key never touches the browser: it lives only as the
// GEMINI_API_KEY secret in Cloudflare and is injected by the worker.
//
// Speed defaults:
//  - Chat uses DEFAULT_MODEL with LOW thinking and token streaming, so the
//    reply starts appearing almost immediately instead of all at once.
//  - JSON generation (flashcards/quiz/plan) uses FAST_MODEL, falling back
//    to DEFAULT_MODEL if that model is unavailable for this key.
//  - If you set GEMINI_MODEL in Cloudflare, the worker uses that model for
//    everything and these per-call choices are ignored there.
//
// To use a standalone worker instead of the Pages _worker.js, set
//   window.EASYSTUDY_AI_ENDPOINT = 'https://your-worker.workers.dev';
// in a small script tag BEFORE this file, or edit ENDPOINT below.

window.EasyStudyAI = (function () {
  var DEFAULT_MODEL = 'gemini-3.8-flash';
  var FAST_MODEL = 'gemini-3.5-flash-lite';
  var ENDPOINT = window.EASYSTUDY_AI_ENDPOINT || '/api/gemini';
  var configuredState = null; // null = unknown, true/false after ping or a call
  var workerModel = null;     // model the worker reports (env override, if any)

  function extractText(data, trim) {
    try {
      var parts = data.candidates[0].content.parts;
      var text = parts.map(function (p) { return p.text || ''; }).join('');
      // Streaming chunks must keep their leading/trailing spaces.
      return trim === false ? text : text.trim();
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
        workerModel = (info && info.model) || null;
        return info;
      })
      .catch(function (err) {
        configuredState = false;
        if (window.console) console.warn('EasyStudyAI ping failed:', err && err.message);
        return { configured: false };
      });
  }

  function buildBody(opts, stream) {
    var generationConfig = {};
    if (typeof opts.temperature === 'number') generationConfig.temperature = opts.temperature;
    if (typeof opts.maxOutputTokens === 'number') generationConfig.maxOutputTokens = opts.maxOutputTokens;
    // LOW thinking by default: far faster time-to-first-token than the
    // model default (MEDIUM) with plenty of quality for study content.
    // NOTE: never send thinkingBudget alongside thinkingLevel (API rejects it).
    var level = String(opts.thinkingLevel || 'LOW').toUpperCase();
    if (['MINIMAL', 'LOW', 'MEDIUM', 'HIGH', 'XHIGH'].indexOf(level) !== -1) {
      generationConfig.thinkingConfig = { thinkingLevel: level };
    }
    return {
      model: opts.model || DEFAULT_MODEL,
      system: opts.system || '',
      contents: opts.contents,
      generationConfig: generationConfig,
      json: opts.json === true,
      stream: stream === true,
    };
  }

  async function execute(opts, stream, onDelta) {
    opts = opts || {};
    var contents = opts.contents;
    if (!contents) {
      contents = [{ role: 'user', parts: [{ text: String(opts.prompt || '') }] }];
    }
    var res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildBody(Object.assign({}, opts, { contents: contents }), stream)),
      signal: opts.signal || undefined,
    });

    if (!res.ok) {
      var errData = null;
      try { errData = await res.json(); } catch (e) { /* non-JSON error page */ }
      var msg = (errData && errData.error && errData.error.message) || (errData && errData.error) ||
        ('AI request failed (' + res.status + ')');
      throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
    }

    // Streaming path: read SSE chunks and emit text as it arrives.
    if (stream && res.body && res.body.getReader) {
      var reader = res.body.getReader();
      var decoder = new TextDecoder();
      var buffer = '';
      var full = '';
      function handleLine(line) {
        line = line.trim();
        if (line.indexOf('data:') !== 0) return;
        var dataStr = line.slice(5).trim();
        if (!dataStr || dataStr === '[DONE]') return;
        try {
          var delta = extractText(JSON.parse(dataStr), false);
          if (delta) {
            full += delta;
            if (onDelta) onDelta(delta, full);
          }
        } catch (e) { /* ignore partial/heartbeat lines */ }
      }
      while (true) {
        var chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
        var idx;
        while ((idx = buffer.indexOf('\n')) >= 0) {
          handleLine(buffer.slice(0, idx));
          buffer = buffer.slice(idx + 1);
        }
      }
      if (buffer.trim()) handleLine(buffer);
      if (!full) throw new Error('Empty response from AI');
      configuredState = true;
      return full;
    }

    var data = null;
    try { data = await res.json(); } catch (e) { /* non-JSON error page */ }
    var text = extractText(data);
    if (!text) throw new Error('Empty response from AI');
    configuredState = true;
    if (onDelta) onDelta(text, text);
    return text;
  }

  // opts: { system, prompt, contents, json, temperature, maxOutputTokens, model, thinkingLevel, signal }
  function generate(opts) {
    return execute(opts, false, null);
  }

  function generateStream(opts, onDelta, signal) {
    return execute(Object.assign({}, opts, { signal: signal }), true, onDelta);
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
    opts = opts || {};
    // If the worker reports a model other than our default, a GEMINI_MODEL
    // env override is in play there — respect it and use that everywhere.
    var preferred = opts.model || (workerModel && workerModel !== DEFAULT_MODEL ? workerModel : FAST_MODEL);
    try {
      var text = await generate(Object.assign({}, opts, { json: true, model: preferred }));
      return parseJson(text);
    } catch (e) {
      var msg = (e && e.message) || '';
      var modelProblem = /not found|not supported|unsupported|no longer available|does not exist/i.test(msg);
      if (preferred === FAST_MODEL && modelProblem) {
        var fallbackText = await generate(Object.assign({}, opts, { json: true, model: DEFAULT_MODEL }));
        return parseJson(fallbackText);
      }
      throw e;
    }
  }

  return {
    ping: ping,
    generate: generate,
    generateStream: generateStream,
    generateJson: generateJson,
    endpoint: ENDPOINT,
    model: DEFAULT_MODEL,
    fastModel: FAST_MODEL,
    get configured() { return configuredState; },
  };
})();
