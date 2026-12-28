// Predictive Arc 2 — Originkit
// Vanilla port of the supplied React/WebGL component. The vertex/fragment
// shaders, uniform math, preset props and render loop are kept exactly as
// supplied; only the React shell (useRef/useEffect/JSX) is replaced by a
// plain canvas boot, and pointer tracking is attached to the chat container
// so hover still reaches the shader from above the glass UI.

(function () {
  "use strict";

  var MAX_DPR = 2;

  var VERT_SRC = `
attribute vec2 a_pos;
void main(){ gl_Position = vec4(a_pos, 0.0, 1.0); }
`;

  var FRAG_SRC = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

uniform vec2  uRes;
uniform float uTime, uDpr, uCell, uDot, uHover;
uniform vec2  uPtr;   // CSS px, y measured from the top
uniform float uA, uB, uC, uD; // the shape group, see the header
uniform vec3  uBg, uBase, uAccent, uHigh;

void main(){
  float cs = max(uCell, 2.0);
  vec2 ci = floor(gl_FragCoord.xy / cs);
  vec2 cc = (ci + 0.5) * cs;               // cell centre, device px

  // CSS pixels, y down, as the base
  float x = cc.x / uDpr;
  float y = (uRes.y - cc.y) / uDpr;
  float w = uRes.x / uDpr;
  float h = uRes.y / uDpr;
  float t = uTime;

  float i = 0.0;
  float R = w * uB;
  // Negative: a positive rotation of the sample moves the crest LEFT.
  float rot = -clamp((uPtr.x - w * 0.5) / w, -0.5, 0.5) * 0.9 * uHover;
  vec2 c = vec2(w * 0.5, h * (1.0 - uA) + R);
  vec2 q = vec2(x, y) - c;
  float cr = cos(rot);
  float sr = sin(rot);
  q = vec2(cr * q.x - sr * q.y, sr * q.x + cr * q.y);
  float r = length(q);
  float dist = r - R;                      // > 0 outside, i.e. above
  float normX = q.x / (w * 0.75);
  float th = (140.0 + (1.0 - min(abs(normX), 1.0)) * 80.0) * uC;
  float thS = dist > 0.0 ? th : th * 0.45;
  float ad = abs(dist);
  if (ad < thS && q.y < 0.0) {
    i = 1.0 - ad / thS;
    float waveX = sin(x * 0.015 + t);
    float waveR = cos(r * 0.02 - t * 1.6);
    i = i * 0.7 + waveX * waveR * 0.3 * i;
    i *= max(0.0, 1.0 - pow(min(abs(normX), 1.0), uD));
  }

  vec3 col = uBg;
  if (i > 0.02) {
    float side = uDot * i * uDpr;
    vec2 d = abs(gl_FragCoord.xy - cc);
    float cov = 1.0 - smoothstep(side * 0.5 - 1.0, side * 0.5 + 1.0, max(d.x, d.y));

    vec3 ink = mix(uBase, uAccent, clamp(pow(i, 1.1), 0.0, 1.0));
    ink = mix(ink, uHigh, smoothstep(0.72, 1.0, i));
    col = mix(uBg, ink, cov * clamp(i * 1.6, 0.0, 1.0));
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

  function compile(gl, type, src) {
    var sh = gl.createShader(type);
    if (!sh) return null;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.error("PredictiveArcHorizon shader:", gl.getShaderInfoLog(sh));
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  function parseColor(input, fb) {
    if (!input) return fb;
    var str = String(input).trim();
    if (str.charAt(0) === "#") {
      var hex = str.slice(1);
      if (hex.length === 3 || hex.length === 4) {
        hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
      }
      if (hex.length >= 6) {
        var r = parseInt(hex.slice(0, 2), 16);
        var g = parseInt(hex.slice(2, 4), 16);
        var b = parseInt(hex.slice(4, 6), 16);
        if (!isNaN(r) && !isNaN(g) && !isNaN(b)) return [r / 255, g / 255, b / 255];
      }
      return fb;
    }
    var m = str.match(/[\d.]+/g);
    if (m && m.length >= 3) {
      return [
        Math.min(255, parseFloat(m[0])) / 255,
        Math.min(255, parseFloat(m[1])) / 255,
        Math.min(255, parseFloat(m[2])) / 255,
      ];
    }
    return fb;
  }

  function num(v, fb) {
    return typeof v === "number" && isFinite(v) ? v : fb;
  }

  function clampN(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  var HORIZON_DEFAULTS = { rise: 45, radius: 90, thickness: 100, falloff: 250 };

  // __originkitPresetProps — exactly as supplied.
  // (background / accentColor / highlight are not overridden by the preset,
  //  so they fall back to the component defaults below.)
  var __originkitPresetProps = {
    "baseColor": "#191ACB",
    "density": 105,
    "dotSize": 114,
    "speed": 70,
    "hover": 26,
    "horizon": {
      "rise": 24,
      "radius": 300,
      "thickness": 128,
      "falloff": 191
    }
  };

  function initPredictiveArc(canvas, container) {
    if (!canvas) return;

    var props = __originkitPresetProps;

    var background = props.background !== undefined ? props.background : "#02040A";
    var baseColor = props.baseColor !== undefined ? props.baseColor : "#0B2A5E";
    var accentColor = props.accentColor !== undefined ? props.accentColor : "#3FA9FF";
    var highlight = props.highlight !== undefined ? props.highlight : "#E8F6FF";
    var density = props.density !== undefined ? props.density : 40;
    var dotSize = props.dotSize !== undefined ? props.dotSize : 100;
    var speed = props.speed !== undefined ? props.speed : 50;
    var hover = props.hover !== undefined ? props.hover : 100;
    var horizon = props.horizon !== undefined ? props.horizon : {"rise":45,"radius":90,"falloff":250,"thickness":100};

    var grp = Object.assign({}, HORIZON_DEFAULTS, horizon || {});

    var ptrRef = { tx: 0.5, ty: 0.5, x: 0.5, y: 0.5 };
    var sizeRef = { w: 0, h: 0 };

    var v = {
      bg: background,
      base: baseColor,
      accent: accentColor,
      high: highlight,
      density: Math.round(clampN(num(density, 160), 40, 320)),
      dotSize: clampN(num(dotSize, 100), 20, 400) / 100,
      speed: clampN(num(speed, 50), 0, 100) / 50,
      hover: clampN(num(hover, 100), 0, 200) / 100,
      rise: clampN(num(grp.rise, 45), 0, 100) / 100,
      radius: clampN(num(grp.radius, 90), 20, 300) / 100,
      thickness: clampN(num(grp.thickness, 100), 20, 400) / 100,
      falloff: clampN(num(grp.falloff, 250), 50, 600) / 100,
    };

    // Animated horizon: riseCurrent eases toward riseTarget every frame.
    // clearToChatbox() sinks the arc down behind the composer (chat area
    // clears); restore() brings it back to the preset rise.
    var riseCurrent = v.rise;
    var riseTarget = v.rise;
    window.PredictiveArc = {
      clearToChatbox: function () { riseTarget = -0.12; },
      restore: function () { riseTarget = v.rise; },
      setRiseTarget: function (x) { if (typeof x === 'number' && isFinite(x)) riseTarget = x; },
      getRise: function () { return riseCurrent; }
    };

    var gl = canvas.getContext("webgl", { alpha: false, antialias: false, depth: false });
    if (!gl) {
      console.error("PredictiveArcHorizon: WebGL unavailable");
      return;
    }

    var vs = compile(gl, gl.VERTEX_SHADER, VERT_SRC);
    var fs = compile(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) return;
    var prog = gl.createProgram();
    if (!prog) return;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error("PredictiveArcHorizon link:", gl.getProgramInfoLog(prog));
      return;
    }
    gl.useProgram(prog);

    var buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    var aPos = gl.getAttribLocation(prog, "a_pos");
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    var locs = {};
    function u(name) {
      if (!(name in locs)) locs[name] = gl.getUniformLocation(prog, name);
      return locs[name];
    }

    var raf = 0;
    var last = performance.now();
    var clock = 0;
    var PTR_RATE = 6.0; // 1/s, how fast the lean follows

    function render(now) {
      var dt = Math.min(0.05, (now - last) / 1000);
      last = now;

      // the source advances 0.015 per frame at speed 1; expressed per second
      clock = (clock + dt * 0.9 * v.speed) % 6283;

      // Ease the horizon toward its target (down to the chatbox on send).
      riseCurrent += (riseTarget - riseCurrent) * (1 - Math.exp(-dt * 2.0));
      if (Math.abs(riseTarget - riseCurrent) < 0.0005) riseCurrent = riseTarget;

      var ptr = ptrRef;
      var k = 1 - Math.exp(-dt * PTR_RATE);
      ptr.x += (ptr.tx - ptr.x) * k;
      ptr.y += (ptr.ty - ptr.y) * k;

      var dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      var cw = sizeRef.w || canvas.clientWidth || 1200;
      var ch = sizeRef.h || canvas.clientHeight || 800;
      var bw = Math.max(1, Math.round(cw * dpr));
      var bh = Math.max(1, Math.round(ch * dpr));
      if (canvas.width !== bw || canvas.height !== bh) {
        canvas.width = bw;
        canvas.height = bh;
      }
      gl.viewport(0, 0, bw, bh);

      // Density is cells down the SHORT edge, so the grain stays put when the
      // frame changes aspect instead of stretching with the width.
      var pitchCss = Math.min(bw, bh) / dpr / v.density;

      gl.uniform2f(u("uRes"), bw, bh);
      gl.uniform1f(u("uTime"), clock);
      gl.uniform1f(u("uDpr"), dpr);
      gl.uniform1f(u("uCell"), Math.max(2, pitchCss * dpr));
      gl.uniform1f(u("uDot"), pitchCss * 1.2 * v.dotSize);
      gl.uniform1f(u("uA"), riseCurrent); // Rise (animated)
      gl.uniform1f(u("uB"), v.radius); // Radius
      gl.uniform1f(u("uC"), v.thickness); // Thickness
      gl.uniform1f(u("uD"), v.falloff); // Falloff
      gl.uniform1f(u("uHover"), v.hover);
      gl.uniform2f(u("uPtr"), ptr.x * (bw / dpr), ptr.y * (bh / dpr));
      var cg = parseColor(v.bg, [0.012, 0.012, 0.012]);
      var cb = parseColor(v.base, [0.169, 0.055, 0.369]);
      var ca = parseColor(v.accent, [0.627, 0.314, 1.0]);
      var chh = parseColor(v.high, [1, 1, 1]);
      gl.uniform3f(u("uBg"), cg[0], cg[1], cg[2]);
      gl.uniform3f(u("uBase"), cb[0], cb[1], cb[2]);
      gl.uniform3f(u("uAccent"), ca[0], ca[1], ca[2]);
      gl.uniform3f(u("uHigh"), chh[0], chh[1], chh[2]);

      gl.drawArrays(gl.TRIANGLES, 0, 3);
      raf = requestAnimationFrame(render);
    }

    // The rect RATIO is zoom-invariant — offset and size scale together.
    // Tracking is attached to the chat container (not only the canvas) so the
    // hover rotation still responds while the pointer is over the glass UI.
    var trackTarget = container || canvas;
    function track(e) {
      var r = canvas.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return;
      ptrRef.tx = clampN((e.clientX - r.left) / r.width, 0, 1);
      ptrRef.ty = clampN((e.clientY - r.top) / r.height, 0, 1);
    }
    function onLeave() {
      ptrRef.tx = 0.5;
      ptrRef.ty = 0.5;
    }
    trackTarget.addEventListener("pointermove", track);
    trackTarget.addEventListener("pointerenter", track);
    trackTarget.addEventListener("pointerleave", onLeave);

    raf = requestAnimationFrame(render);
  }

  function boot() {
    var canvas = document.getElementById("arcCanvas");
    var container = document.getElementById("chatArea");
    initPredictiveArc(canvas, container);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
