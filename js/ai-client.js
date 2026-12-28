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
  var sessionModel = null;    // set to FAST_MODEL once this session proves slow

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
    // Thinking by default: MINIMAL on flash-lite (its fastest mode), LOW on
    // the smart model — both far faster than the MEDIUM default.
    // NOTE: never send thinkingBudget alongside thinkingLevel (API rejects it).
    var effectiveModel = opts.model || sessionModel || DEFAULT_MODEL;
    var level = String(opts.thinkingLevel || (effectiveModel.indexOf('flash-lite') !== -1 ? 'MINIMAL' : 'LOW')).toUpperCase();
    if (['MINIMAL', 'LOW', 'MEDIUM', 'HIGH', 'XHIGH'].indexOf(level) !== -1) {
      generationConfig.thinkingConfig = { thinkingLevel: level };
    }
    return {
      model: effectiveModel,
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
    opts = opts || {};
    var controller = new AbortController();
    var removeAbortListener = null;
    if (signal) {
      var onAbort = function () { controller.abort(); };
      if (signal.aborted) controller.abort();
      else { signal.addEventListener('abort', onAbort, { once: true }); removeAbortListener = function () { signal.removeEventListener('abort', onAbort); }; }
    }
    var started = performance.now();
    var watchdogTimer = null;
    var watchdogFired = false;
    var gotFirst = false;

    function effectiveModel() { return opts.model || sessionModel || DEFAULT_MODEL; }
    function canRetryFast() {
      // Retrying only helps if the worker will actually use the fast model:
      // skip when the effective model is already flash-lite, or when a
      // GEMINI_MODEL env override is in play on the worker.
      if (effectiveModel().indexOf('flash-lite') !== -1) return false;
      if (workerModel && workerModel !== DEFAULT_MODEL) return false;
      return true;
    }
    function clearWatchdog() { if (watchdogTimer) { clearTimeout(watchdogTimer); watchdogTimer = null; } }
    function armWatchdog() {
      clearWatchdog();
      if (!canRetryFast()) return;
      watchdogTimer = setTimeout(function () { watchdogFired = true; controller.abort(); }, opts.idleTimeoutMs || 12000);
    }
    function wrappedDelta(delta, full) {
      if (!gotFirst) {
        gotFirst = true;
        if (performance.now() - started > 8000) sessionModel = FAST_MODEL;
      }
      armWatchdog(); // idle watchdog: reset on every chunk
      if (onDelta) onDelta(delta, full);
    }

    armWatchdog();
    return execute(Object.assign({}, opts, { signal: controller.signal }), true, wrappedDelta)
      .then(function (result) {
        if (performance.now() - started > 25000) sessionModel = FAST_MODEL;
        return result;
      })
      .catch(function (err) {
        var callerAborted = signal && signal.aborted;
        if (watchdogFired && !callerAborted) {
          sessionModel = FAST_MODEL;
          if (window.console) console.warn('[EasyStudyAI] no/stalled stream after 12s — retrying on ' + FAST_MODEL, err && err.message);
          return execute(Object.assign({}, opts, { model: FAST_MODEL, thinkingLevel: 'MINIMAL', signal: signal }), true, onDelta);
        }
        throw err;
      })
      .finally(function () {
        clearWatchdog();
        if (removeAbortListener) removeAbortListener();
      });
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
