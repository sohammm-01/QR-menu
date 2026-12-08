/*
 * Animated topographic contour background (vanilla port of the
 * TopographyBackground React component). Draws maroon contour lines on the
 * sand ground with WebGL; the pointer raises a hill and a tap sends a ripple.
 * Pauses when the tab is hidden; draws a single still frame for
 * prefers-reduced-motion. If WebGL isn't available the plain sand shows.
 */
(function () {
  "use strict";

  var FEATURE = 280;
  var RANGE = 0.95;
  var HILL_RADIUS = 90;
  var RIPPLE_WIDTH = 60;
  var LEVELS = 16;
  var SPEED = 1;
  var PEAK = 1;
  var FRAME_MS = 33; // ~30fps: the motion is slow, so this saves battery on phones

  var PERMUTATION = (function () {
    var table = [];
    for (var i = 0; i < 256; i++) table.push(i);
    var seed = 1013;
    for (var k = 255; k > 0; k--) {
      seed = (seed * 16807) % 2147483647;
      var j = seed % (k + 1);
      var t = table[k];
      table[k] = table[j];
      table[j] = t;
    }
    return Uint8Array.from(table);
  })();

  var VERTEX =
    "attribute vec2 position;\n" +
    "void main() { gl_Position = vec4(position, 0.0, 1.0); }\n";

  var FRAGMENT = [
    "#extension GL_OES_standard_derivatives : enable",
    "precision highp float;",
    "uniform sampler2D permutation;",
    "uniform vec2 size;",
    "uniform float dpr;",
    "uniform float feature;",
    "uniform float z;",
    "uniform float stepSize;",
    "uniform float range;",
    "uniform float amount;",
    "uniform float lift;",
    "uniform float hillRadius;",
    "uniform vec2 hill;",
    "uniform vec4 ripples[4];",
    "uniform float reach;",
    "uniform float rippleWidth;",
    "uniform vec3 color;",
    "float perm(float i) {",
    "  return floor(texture2D(permutation, vec2((mod(i, 256.0) + 0.5) / 256.0, 0.5)).r * 255.0 + 0.5);",
    "}",
    "float fade(float t) { return t * t * t * (t * (t * 6.0 - 15.0) + 10.0); }",
    "float grad(float hash, float x, float y, float z) {",
    "  float h = mod(hash, 16.0);",
    "  float u = h < 8.0 ? x : y;",
    "  float v = h < 4.0 ? y : (h == 12.0 || h == 14.0 ? x : z);",
    "  return (mod(h, 2.0) == 0.0 ? u : -u) + (mod(floor(h / 2.0), 2.0) == 0.0 ? v : -v);",
    "}",
    "float noise(vec3 p) {",
    "  vec3 cell = mod(floor(p), 256.0);",
    "  vec3 f = p - floor(p);",
    "  float u = fade(f.x); float v = fade(f.y); float w = fade(f.z);",
    "  float A = perm(cell.x) + cell.y;",
    "  float AA = perm(A) + cell.z;",
    "  float AB = perm(A + 1.0) + cell.z;",
    "  float B = perm(cell.x + 1.0) + cell.y;",
    "  float BA = perm(B) + cell.z;",
    "  float BB = perm(B + 1.0) + cell.z;",
    "  return mix(",
    "    mix(mix(grad(perm(AA), f.x, f.y, f.z), grad(perm(BA), f.x - 1.0, f.y, f.z), u),",
    "        mix(grad(perm(AB), f.x, f.y - 1.0, f.z), grad(perm(BB), f.x - 1.0, f.y - 1.0, f.z), u), v),",
    "    mix(mix(grad(perm(AA + 1.0), f.x, f.y, f.z - 1.0), grad(perm(BA + 1.0), f.x - 1.0, f.y, f.z - 1.0), u),",
    "        mix(grad(perm(AB + 1.0), f.x, f.y - 1.0, f.z - 1.0), grad(perm(BB + 1.0), f.x - 1.0, f.y - 1.0, f.z - 1.0), u), v),",
    "    w);",
    "}",
    "void main() {",
    "  vec2 point = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) / dpr;",
    "  vec2 n = point / feature;",
    "  float value = noise(vec3(n, z)) * 1.1 + noise(vec3(n * 2.1, z * 1.7)) * 0.45;",
    "  if (lift > 0.0) value += lift * exp(-length(point - hill) / hillRadius);",
    "  for (int i = 0; i < 4; i++) {",
    "    vec4 ripple = ripples[i];",
    "    if (ripple.w > 0.5) {",
    "      float d = length(point - ripple.xy) - ripple.z * reach;",
    "      value += 0.9 * (1.0 - ripple.z) * cos(d / rippleWidth * 1.8) * exp(-(d * d) / (2.0 * rippleWidth * rippleWidth));",
    "    }",
    "  }",
    "  value *= amount;",
    "  float level = (value + range) / stepSize;",
    "  float nearest = floor(level + 0.5);",
    "  float slope = length(vec2(dFdx(level), dFdy(level)));",
    "  float pixels = abs(level - nearest) / max(slope, 1e-6);",
    "  bool major = mod(nearest, 5.0) == 0.0;",
    "  float width = (major ? 1.5 : 1.0) * dpr;",
    "  float alpha = slope > 1e-6 ? clamp(width * 0.5 + 0.5 - pixels, 0.0, 1.0) * (major ? 0.85 : 0.4) : 0.0;",
    "  gl_FragColor = vec4(color * alpha, alpha);",
    "}",
  ].join("\n");

  // CSS-style cubic-bezier easing.
  function bezier(x1, y1, x2, y2) {
    function at(a1, a2, t) {
      return ((1 - 3 * a2 + 3 * a1) * t + (3 * a2 - 6 * a1)) * t * t + 3 * a1 * t;
    }
    return function (x) {
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      var lo = 0, hi = 1, t = x;
      for (var i = 0; i < 24; i++) {
        t = (lo + hi) / 2;
        if (at(x1, x2, t) < x) lo = t;
        else hi = t;
      }
      return at(y1, y2, t);
    };
  }
  var riseEase = bezier(0.16, 1, 0.3, 1);
  var rippleEase = bezier(0.25, 0.4, 0.45, 1);

  function spring(stiffness, damping) {
    return { x: 0, v: 0, target: 0, k: stiffness, c: damping };
  }
  function stepSpring(s, dt) {
    // Sub-step for stability with stiff springs.
    var n = Math.ceil(dt / 0.008);
    var h = dt / n;
    for (var i = 0; i < n; i++) {
      s.v += (s.k * (s.target - s.x) - s.c * s.v) * h;
      s.x += s.v * h;
    }
  }
  function settled(s) {
    return Math.abs(s.target - s.x) < 0.001 && Math.abs(s.v) < 0.001;
  }

  function compile(gl, type, source) {
    var shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return gl.getShaderParameter(shader, gl.COMPILE_STATUS) ? shader : null;
  }

  function hexToRgb(value) {
    var m = /^#?([0-9a-f]{6})$/i.exec(value.trim());
    if (!m) return [0.45, 0.04, 0.055];
    var n = parseInt(m[1], 16);
    return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  function start() {
    var canvas = document.createElement("canvas");
    canvas.className = "topo";
    canvas.setAttribute("aria-hidden", "true");
    document.body.prepend(canvas);

    var gl = canvas.getContext("webgl", { premultipliedAlpha: true, antialias: false });
    if (!gl || !gl.getExtension("OES_standard_derivatives")) {
      canvas.remove();
      return;
    }
    var vs = compile(gl, gl.VERTEX_SHADER, VERTEX);
    var fs = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
    var program = gl.createProgram();
    if (!vs || !fs || !program) {
      canvas.remove();
      return;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      canvas.remove();
      return;
    }
    gl.useProgram(program);

    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    var position = gl.getAttribLocation(program, "position");
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, 256, 1, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, PERMUTATION);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    var u = {};
    ["permutation", "size", "dpr", "feature", "z", "stepSize", "range", "amount", "lift",
     "hillRadius", "hill", "ripples", "reach", "rippleWidth", "color"].forEach(function (name) {
      u[name] = gl.getUniformLocation(program, name);
    });
    gl.uniform1i(u.permutation, 0);
    gl.uniform1f(u.range, RANGE);
    gl.uniform1f(u.hillRadius, HILL_RADIUS);
    gl.uniform1f(u.rippleWidth, RIPPLE_WIDTH);
    gl.uniform1f(u.feature, FEATURE);
    gl.uniform1f(u.stepSize, (2 * RANGE) / LEVELS);

    var lineColor = getComputedStyle(document.documentElement).getPropertyValue("--topo-line") || "#730A0E";
    var rgb = hexToRgb(lineColor);
    gl.uniform3f(u.color, rgb[0], rgb[1], rgb[2]);

    var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var width = 0, height = 0, dpr = 1;
    var hillX = spring(120, 20), hillY = spring(120, 20), raised = spring(80, 18);
    var ripples = []; // {x, y, born}
    var rippleData = new Float32Array(16);
    var riseStart = performance.now();
    var time = 0;

    function resize() {
      width = window.innerWidth;
      height = window.innerHeight;
      // Capped at 1.5x: the lines are thin and soft, and full-screen shaders are costly on phones.
      dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 1.5));
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      if (raised.x === 0 && raised.target === 0) {
        hillX.x = hillX.target = width / 2;
        hillY.x = hillY.target = height / 2;
      }
    }

    function draw(now) {
      if (!width || !height) return;
      var amount = reduce ? 1 : riseEase(Math.min(1, (now - riseStart) / 1800));
      rippleData.fill(0);
      ripples = ripples.filter(function (r) { return now - r.born < 2600; });
      ripples.slice(-4).forEach(function (r, i) {
        rippleData[i * 4] = r.x;
        rippleData[i * 4 + 1] = r.y;
        rippleData[i * 4 + 2] = rippleEase((now - r.born) / 2600);
        rippleData[i * 4 + 3] = 1;
      });
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(u.size, canvas.width, canvas.height);
      gl.uniform1f(u.dpr, dpr);
      gl.uniform1f(u.z, time * 0.00005 * SPEED);
      gl.uniform1f(u.amount, amount);
      gl.uniform1f(u.lift, Math.max(0, raised.x) * PEAK * 1.5);
      gl.uniform2f(u.hill, hillX.x, hillY.x);
      gl.uniform4fv(u.ripples, rippleData);
      gl.uniform1f(u.reach, Math.hypot(width, height) * 0.8);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    resize();
    window.addEventListener("resize", function () {
      resize();
      draw(performance.now());
    });

    if (reduce) {
      draw(performance.now());
      return;
    }

    window.addEventListener("pointermove", function (e) {
      hillX.target = e.clientX;
      hillY.target = e.clientY;
      raised.target = 1;
    }, { passive: true });
    window.addEventListener("pointerdown", function (e) {
      hillX.target = e.clientX;
      hillY.target = e.clientY;
      ripples.push({ x: e.clientX, y: e.clientY, born: performance.now() });
      if (ripples.length > 4) ripples.shift();
    }, { passive: true });
    window.addEventListener("pointerup", function (e) {
      if (e.pointerType !== "mouse") raised.target = 0;
    }, { passive: true });
    document.documentElement.addEventListener("pointerleave", function () {
      raised.target = 0;
    });

    var last = performance.now();
    var waited = 0;
    var running = false;

    function loop(now) {
      if (!running) return;
      var delta = now - last;
      last = now;
      waited += delta;
      if (waited >= FRAME_MS) {
        var dt = Math.min(waited, 64);
        time += dt;
        stepSpring(hillX, dt / 1000);
        stepSpring(hillY, dt / 1000);
        stepSpring(raised, dt / 1000);
        if (settled(raised)) raised.x = raised.target;
        waited = 0;
        draw(now);
      }
      requestAnimationFrame(loop);
    }

    function play() {
      if (running || document.hidden) return;
      running = true;
      last = performance.now();
      requestAnimationFrame(loop);
    }
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) running = false;
      else play();
    });
    play();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
