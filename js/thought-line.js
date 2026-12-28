// ThoughtLine — vanilla port of the supplied React/Motion component.
//
// Reproduces the original behaviour without React, Motion or Hugeicons:
//  - sparkle glyph breathing (opacity trough 0.55 <-> 1, 1.6s ease-in-out)
//  - shimmer sweep across the working label (1.8s)
//  - decisecond timer pill (0.0s, 0.1s, ... 1m 2.3s) updating every 100ms
//  - settle: 350ms blur crossfade from "Thinking..." to "Thought for <time>",
//    glyph fading to 55%, timer gliding to its new alignment
//  - optional collapsible steps trace (tick = done, pulsing dot = current)
//  - prefers-reduced-motion: no breathing, no shimmer
//
// Usage:
//   var tl = ThoughtLine.create(container, {
//     label: 'Thinking...',            // working label
//     doneLabel: 'Thought for',        // shown after settling (timer appended)
//     glyph: 'sparkle',                // 'sparkle' | 'dot' | 'none' | custom SVG string
//     steps: [],                       // optional [{text}] or [string]
//     collapsible: true, collapseOnSettle: true,
//     color: '#d7e5ff', glyphColor: '#7cc4ff', fontSize: 15,
//     breathPeriod: 1.6, breathDepth: 0.45, shimmerDuration: 1.8,
//     settleDuration: 350, settleBlur: 2, showTimer: true,
//     onSettle: function (seconds) {}
//   });
//   tl.setWorking(false);  // settle animation
//   tl.setSteps(['a', 'b']);
//   tl.destroy();          // stop timer + remove element

window.ThoughtLine = (function () {
  var EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';
  var GLYPH_DONE = 0.55;

  function fmt(ds) {
    return ds < 600 ? (ds / 10).toFixed(1) + 's' : Math.floor(ds / 600) + 'm ' + ((ds % 600) / 10).toFixed(1) + 's';
  }
  function spoken(ds) {
    return ds < 600
      ? (ds / 10).toFixed(1) + ' seconds'
      : Math.floor(ds / 600) + ' minutes ' + ((ds % 600) / 10).toFixed(1) + ' seconds';
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  var ICONS = {
    sparkle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.9 15.5a2 2 0 0 0-1.4-1.4L2.4 12.5a.5.5 0 0 1 0-1L8.5 9.9A2 2 0 0 0 9.9 8.5l1.6-6.1a.5.5 0 0 1 1 0L14.1 8.5a2 2 0 0 0 1.4 1.4l6.1 1.6a.5.5 0 0 1 0 1l-6.1 1.6a2 2 0 0 0-1.4 1.4l-1.6 6.1a.5.5 0 0 1-1 0z"/><path d="M20 3v4"/><path d="M22 5h-4"/><path d="M4 17v2"/><path d="M5 18H3"/></svg>',
    chevron: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="width:1em;height:1em;display:block"><path d="m6 9 6 6 6-6"/></svg>',
    tick: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="width:1em;height:1em;display:block"><path d="M4 12.5l5 5L20 6.5"/></svg>'
  };

  function create(container, opts) {
    if (!container) return null;
    opts = opts || {};
    var label = opts.label != null ? opts.label : 'Thinking…';
    var showTimer = opts.showTimer !== false;
    var doneLabel = opts.doneLabel || (showTimer ? 'Thought for' : 'Done thinking');
    var glyph = opts.glyph != null ? opts.glyph : 'sparkle';
    var steps = (opts.steps || []).map(function (s) { return typeof s === 'string' ? s : (s && s.text) || ''; });
    var collapsible = opts.collapsible !== false;
    var collapseOnSettle = opts.collapseOnSettle !== false;
    var color = opts.color || 'currentColor';
    var glyphColor = opts.glyphColor || color;
    var fontSize = opts.fontSize || 16;
    var settleDuration = opts.settleDuration || 350;
    var settleBlur = opts.settleBlur != null ? opts.settleBlur : 2;
    var shimmerDuration = opts.shimmerDuration || 1.8;
    var breathPeriod = opts.breathPeriod || 1.6;
    var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var sheen = opts.shimmer !== false && !reduced;

    var working = true;
    var open = steps.length > 0;
    var ds = 0;
    var startedAt = performance.now();
    var timerId = null;
    var destroyed = false;

    var root = document.createElement('div');
    root.className = 'thought-line';
    root.style.cssText =
      '--tl-font:' + fontSize + 'px;' +
      '--tl-color:' + color + ';' +
      '--tl-glyph:' + glyphColor + ';' +
      '--tl-settle:' + settleDuration + 'ms;' +
      '--tl-blur:' + settleBlur + 'px;' +
      '--tl-shimmer:' + shimmerDuration + 's;' +
      '--tl-breath:' + (reduced ? breathPeriod * 1.5 : breathPeriod) + 's;';

    var glyphHtml = '';
    if (glyph !== 'none') {
      var glyphInner = glyph === 'sparkle' ? ICONS.sparkle : glyph === 'dot' ? '<span class="thought-line__dot"></span>' : String(glyph);
      glyphHtml = '<span class="thought-line__glyph" aria-hidden="true">' + glyphInner + '</span>';
    }

    var headTag = collapsible ? 'button' : 'div';
    root.innerHTML =
      '<' + headTag + ' type="button" class="thought-line__head">' +
        glyphHtml +
        '<span class="thought-line__label" aria-hidden="true">' +
          '<span class="thought-line__text thought-line__text--work"><span class="thought-line__breath"' + (sheen ? ' data-shimmer' : '') + '>' + esc(label) + '</span></span>' +
          '<span class="thought-line__text thought-line__text--done">' + esc(doneLabel) + '</span>' +
        '</span>' +
        (showTimer ? '<span class="thought-line__timer" aria-hidden="true">0.0s</span>' : '') +
        (collapsible ? '<span class="thought-line__chevron" aria-hidden="true">' + ICONS.chevron + '</span>' : '') +
        '<span class="thought-line__sr" role="status">' + esc(label) + '</span>' +
      '</' + headTag + '>' +
      '<div class="thought-line__trace" aria-hidden="true"><div class="thought-line__fold"><div class="thought-line__steps"></div></div></div>';

    container.appendChild(root);

    var headEl = root.querySelector('.thought-line__head');
    var workEl = root.querySelector('.thought-line__text--work');
    var doneEl = root.querySelector('.thought-line__text--done');
    var timerEl = root.querySelector('.thought-line__timer');
    var stackEl = root.querySelector('.thought-line__label');
    var chevronEl = root.querySelector('.thought-line__chevron');
    var traceEl = root.querySelector('.thought-line__trace');
    var stepsEl = root.querySelector('.thought-line__steps');
    var srEl = root.querySelector('.thought-line__sr');

    function paint(nextDs) {
      ds = nextDs;
      if (timerEl) timerEl.textContent = fmt(ds);
    }

    function renderSteps() {
      stepsEl.innerHTML = steps.map(function (text, i) {
        var done = !working || i < steps.length - 1;
        return '<div class="thought-line__step"' + (done ? ' data-done' : '') + '>' +
          '<span class="thought-line__mark" aria-hidden="true">' +
            (done ? ICONS.tick : '<i class="thought-line__pulse"></i>') +
          '</span>' +
          '<span class="thought-line__step-text">' + esc(text) + '</span>' +
        '</div>';
      }).join('');
    }

    // Glide the timer/chevron sideways by the label-width difference when the
    // working/done labels swap, exactly like the original layout effect.
    function place(glide) {
      var active = working ? workEl : doneEl;
      if (!active || !stackEl) return;
      var shift = active.offsetWidth - stackEl.offsetWidth;
      if (chevronEl) {
        if (!glide) chevronEl.style.transition = 'none';
        chevronEl.style.translate = shift + 'px';
        if (!glide) { void chevronEl.offsetWidth; chevronEl.style.transition = ''; }
      }
      if (!timerEl) return;
      if (!glide) timerEl.style.transition = 'none';
      timerEl.style.transform = 'translateX(' + shift + 'px)';
      if (!glide) { void timerEl.offsetWidth; timerEl.style.transition = ''; }
    }

    function applyState(glide) {
      var hasTrace = steps.length > 0;
      if (working) root.setAttribute('data-working', ''); else root.removeAttribute('data-working');
      if (working) workEl.setAttribute('data-active', ''); else workEl.removeAttribute('data-active');
      if (!working) doneEl.setAttribute('data-active', ''); else doneEl.removeAttribute('data-active');
      if (timerEl) { if (!working) timerEl.setAttribute('data-done', ''); else timerEl.removeAttribute('data-done'); }
      if (chevronEl) { if (hasTrace) chevronEl.setAttribute('data-on', ''); else chevronEl.removeAttribute('data-on'); }
      if (open && hasTrace) root.setAttribute('data-open', ''); else root.removeAttribute('data-open');
      if (open) traceEl.setAttribute('data-open', ''); else traceEl.removeAttribute('data-open');
      traceEl.setAttribute('aria-hidden', open ? 'false' : 'true');
      if (collapsible) {
        if (hasTrace) {
          headEl.setAttribute('data-toggle', '');
          headEl.setAttribute('aria-expanded', open ? 'true' : 'false');
          headEl.tabIndex = 0;
        } else {
          headEl.removeAttribute('data-toggle');
          headEl.removeAttribute('aria-expanded');
          headEl.tabIndex = -1;
        }
      }
      place(glide);
    }

    function startTimer() {
      stopTimer();
      startedAt = performance.now();
      paint(0);
      timerId = setInterval(function () {
        paint(Math.floor((performance.now() - startedAt) / 100));
      }, 100);
    }
    function stopTimer() {
      if (timerId) { clearInterval(timerId); timerId = null; }
    }

    function onHeadClick() {
      if (!(collapsible && steps.length > 0)) return;
      open = !open;
      applyState(true);
    }
    headEl.addEventListener('click', onHeadClick);
    function onResize() { place(false); }
    window.addEventListener('resize', onResize);

    renderSteps();
    applyState(false);
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(function () { place(false); });
    }
    startTimer();

    return {
      el: root,
      setWorking: function (next) {
        next = Boolean(next);
        if (next === working) return;
        working = next;
        if (working) {
          open = true;
          srEl.textContent = label;
          applyState(true);
          startTimer();
        } else {
          stopTimer();
          paint(Math.floor((performance.now() - startedAt) / 100));
          if (collapsible && collapseOnSettle) open = false;
          srEl.textContent = showTimer ? doneLabel + ' ' + spoken(ds) : doneLabel;
          renderSteps();
          applyState(true);
          if (opts.onSettle) { try { opts.onSettle(ds / 10); } catch (e) {} }
        }
      },
      setSteps: function (nextSteps) {
        steps = (nextSteps || []).map(function (s) { return typeof s === 'string' ? s : (s && s.text) || ''; });
        if (steps.length) open = true;
        renderSteps();
        applyState(false);
      },
      getElapsed: function () { return ds / 10; },
      destroy: function () {
        if (destroyed) return;
        destroyed = true;
        stopTimer();
        window.removeEventListener('resize', onResize);
        headEl.removeEventListener('click', onHeadClick);
        if (root.parentNode) root.parentNode.removeChild(root);
      }
    };
  }

  // Kept for parity with the original exported symbols.
  return { create: create, fmt: fmt, EASE_OUT: EASE_OUT, GLYPH_DONE: GLYPH_DONE };
})();
