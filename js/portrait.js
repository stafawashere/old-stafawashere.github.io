/* portrait.js - hero headshot rendered by a small WebGL shader.
   The photo is rebuilt from blue and silver pixels. Resolution is full on the
   face, dithered away toward the edges, and rises while a data pulse from the
   circuit chip crosses the portrait or while the cursor is near it.
   Public contract: window.initHeroPortrait(figure) returns
   { startBoot, resetBoot, pulse }. The circuit dispatches "curie:portrait-pulse"
   when a packet lands on the portrait. */

(function () {
   "use strict";

   const MAX_DPR = 2;
   const BOOT_MS = 1700;
   const PULSE_MS = 1500;
   const SELF_PULSE_MS = 11000;
   const IDLE_FRAME_MS = 80;
   const PROXIMITY_PX = 260;
   const TAP_HOLD_MS = 900;
   const BOOT_FALLBACK_MS = 4500;
   const DEFAULT_PORT = { u: 0.8, v: 0.45 };

   const REDUCED_MOTION = typeof window.matchMedia === "function"
      && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

   const VERTEX_SOURCE = [
      "attribute vec2 aPos;",
      "varying vec2 vUv;",
      "void main() {",
      "   vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);",
      "   gl_Position = vec4(aPos, 0.0, 1.0);",
      "}"
   ].join("\n");

   const FRAGMENT_SOURCE = [
      "#ifdef GL_FRAGMENT_PRECISION_HIGH",
      "precision highp float;",
      "#else",
      "precision mediump float;",
      "#endif",
      "uniform sampler2D uTex;",
      "uniform sampler2D uMask;",
      "uniform vec2 uRes;",
      "uniform float uDpr;",
      "uniform float uTime;",
      "uniform float uBoot;",
      "uniform float uPulseT;",
      "uniform float uStatic;",
      "uniform vec2 uPort;",
      "uniform vec3 uMouse;",
      "uniform float uTexel;",
      "varying vec2 vUv;",

      "float hash(vec2 p) {",
      "   p = fract(p * vec2(123.34, 456.21));",
      "   p += dot(p, p + 45.32);",
      "   return fract(p.x * p.y);",
      "}",
      "float bayer2(vec2 a) { a = floor(a); return fract(a.x * 0.5 + a.y * a.y * 0.75); }",
      "float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }",
      "float bayer8(vec2 a) { return bayer4(0.5 * a) * 0.25 + bayer2(a); }",

      "vec3 ramp(float l) {",
      "   vec3 navy = vec3(0.10, 0.17, 0.42);",
      "   vec3 blue = vec3(0.36, 0.55, 1.0);",
      "   vec3 silver = vec3(0.80, 0.83, 0.91);",
      "   vec3 white = vec3(0.97, 0.98, 1.0);",
      "   if (l < 0.34) return mix(navy, blue, l / 0.34);",
      "   if (l < 0.67) return mix(blue, silver, (l - 0.34) / 0.33);",
      "   return mix(silver, white, (l - 0.67) / 0.33);",
      "}",

      "void main() {",
      "   vec2 px = vUv * uRes;",
      "   vec2 uv = vUv;",

      "   float near = uMouse.z * (1.0 - smoothstep(0.0, 0.5, distance(uv, uMouse.xy)));",

      "   float sd = texture2D(uMask, uv).g * 2.0 - 1.0;",
      "   float m = 1.0 - smoothstep(-0.45, 0.6, sd);",
      "   m = max(m, smoothstep(0.88, 1.0, uv.y));",
      "   float edgeX = 1.0 - smoothstep(0.0, 0.13, min(uv.x, 1.0 - uv.x));",
      "   float edgeY = 1.0 - smoothstep(0.0, 0.09, uv.y);",
      "   m = max(m, max(edgeX, edgeY));",

      "   float portDist = distance(uv, uPort);",

      "   float pulseRes = 0.0;",
      "   float ring = 0.0;",
      "   if (uPulseT >= 0.0) {",
      "      float front = (1.0 - pow(1.0 - uPulseT, 3.0)) * 1.4;",
      "      float reach = 1.0 - smoothstep(front - 0.24, front, portDist);",
      "      pulseRes = reach * (1.0 - smoothstep(0.5, 1.0, uPulseT));",
      "      float band = (portDist - front) / 0.05;",
      "      ring = exp(-band * band) * (1.0 - uPulseT);",
      "   }",

      "   float matte = texture2D(uMask, uv).r;",
      "   float insideBand = smoothstep(-0.3, 0.0, sd);",
      "   float mE = m * (1.0 - 0.92 * max(pulseRes, near * 0.9) * insideBand);",

      "   if (uBoot < 1.0) {",
      "      float seed = hash(floor(px / (12.0 * uDpr)));",
      "      float rev = clamp((uBoot * 2.7 - portDist * 1.15 - seed * 0.28) * 1.3, 0.0, 1.0);",
      "      mE = mix(1.0, mE, rev);",
      "      ring = max(ring, exp(-pow((rev - 0.18) / 0.16, 2.0)) * step(0.001, rev) * (1.0 - uBoot) * 0.8);",
      "   }",

      "   float lvl = floor(mE * 5.0);",
      "   float cellCss = 0.0;",
      "   if (lvl >= 1.0) cellCss = 2.0;",
      "   if (lvl >= 2.0) cellCss = 3.0;",
      "   if (lvl >= 3.0) cellCss = 4.0;",
      "   if (lvl >= 4.0) cellCss = 6.0;",
      "   if (lvl >= 5.0) cellCss = 8.0;",
      "   float cell = cellCss * uDpr;",

      "   vec2 cellId = floor(px);",
      "   vec2 center = px;",
      "   if (cell > 0.0) {",
      "      cellId = floor(px / cell);",
      "      center = (cellId + 0.5) * cell;",
      "   }",
      "   vec2 suv = center / uRes;",

      "   vec3 col = texture2D(uTex, suv).rgb;",
      "   if (lvl < 1.0 && near > 0.02) {",
      "      vec2 t = vec2(uTexel, 0.0);",
      "      vec3 blur = (texture2D(uTex, suv + t).rgb + texture2D(uTex, suv - t).rgb",
      "         + texture2D(uTex, suv + t.yx).rgb + texture2D(uTex, suv - t.yx).rgb) * 0.25;",
      "      col = clamp(col + (col - blur) * 1.4 * near, 0.0, 1.0);",
      "   }",

      "   float luma = dot(col, vec3(0.299, 0.587, 0.114));",
      "   float flick = uStatic > 0.5 ? 0.5 : hash(cellId + floor(uTime * 6.0));",
      "   float thr = (1.0 - mE) * (0.55 + 1.25 * luma);",
      "   thr += (flick - 0.5) * 0.34 * mE + ring * 0.55;",
      "   float keep = 1.0;",
      "   if (cell > 0.0) keep = step(bayer8(cellId), thr);",

      "   float half_ = 0.5 - 0.17 * smoothstep(0.15, 0.7, mE);",
      "   vec2 f = cell > 0.0 ? fract(px / cell) : vec2(0.5);",
      "   float inside = step(abs(f.x - 0.5), half_) * step(abs(f.y - 0.5), half_);",
      "   keep *= cell > 0.0 ? inside : 1.0;",

      "   vec3 cool = mix(vec3(0.05, 0.08, 0.2), vec3(0.86, 0.9, 1.0), luma);",
      "   float rest = 1.0 - near;",
      "   col = mix(col, cool, 0.16 * rest);",
      "   float lq = floor(luma * 4.0 + 0.5) / 4.0;",
      "   col = mix(col, ramp(lq) * 1.12, smoothstep(0.1, 0.55, mE));",
      "   col += ring * vec3(0.5, 0.62, 1.0) * 0.55;",

      "   float a = keep * (1.0 - smoothstep(0.84, 1.0, mE));",
      "   a *= mix(matte, 1.0, smoothstep(0.35, 0.8, mE));",
      "   gl_FragColor = vec4(col * a, a);",
      "}"
   ].join("\n");

   function clamp(value, low, high) {
      return value < low ? low : value > high ? high : value;
   }

   function smoothstep(low, high, value) {
      const t = clamp((value - low) / (high - low), 0, 1);
      return t * t * (3 - 2 * t);
   }

   function compileShader(gl, type, source) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);

      const compiled = gl.getShaderParameter(shader, gl.COMPILE_STATUS);
      if (!compiled) {
         const log = gl.getShaderInfoLog(shader);
         gl.deleteShader(shader);
         throw new Error("portrait shader: " + log);
      }

      return shader;
   }

   function buildProgram(gl) {
      const vertex = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SOURCE);
      const fragment = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SOURCE);
      const program = gl.createProgram();
      gl.attachShader(program, vertex);
      gl.attachShader(program, fragment);
      gl.linkProgram(program);

      const linked = gl.getProgramParameter(program, gl.LINK_STATUS);
      if (!linked) throw new Error("portrait program: " + gl.getProgramInfoLog(program));

      return program;
   }

   function uploadTexture(gl, unit, image) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
   }

   function initHeroPortrait(figure) {
      if (!figure) return null;

      const canvas = figure.querySelector("canvas");
      const photo = figure.querySelector("img");
      if (!canvas || !photo) return null;

      const fieldImage = new Image();
      fieldImage.decoding = "async";

      const state = {
         gl: null,
         program: null,
         uniforms: {},
         ready: false,
         visible: false,
         bootRequested: false,
         bootStart: -1,
         bootValue: 0,
         pulseStart: -1,
         lastPulseAt: 0,
         port: { u: DEFAULT_PORT.u, v: DEFAULT_PORT.v },
         mouse: { u: 0.5, v: 0.5 },
         prox: 0,
         proxTarget: 0,
         tapUntil: 0,
         rafId: 0,
         lastTick: 0,
         lastDraw: 0,
         dpr: 1,
         cssSize: 0,
      };

      function useFallback() {
         state.ready = false;
         figure.classList.add("no-gl");
         figure.classList.remove("is-gl");
      }

      function setupGl() {
         const options = { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: "low-power" };
         const gl = canvas.getContext("webgl", options) || canvas.getContext("experimental-webgl", options);
         if (!gl) throw new Error("portrait: no webgl");

         const program = buildProgram(gl);
         gl.useProgram(program);

         const buffer = gl.createBuffer();
         gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
         gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
         const position = gl.getAttribLocation(program, "aPos");
         gl.enableVertexAttribArray(position);
         gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

         const names = ["uTex", "uMask", "uRes", "uDpr", "uTime", "uBoot", "uPulseT", "uStatic", "uPort", "uMouse", "uTexel"];
         names.forEach((name) => { state.uniforms[name] = gl.getUniformLocation(program, name); });

         gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
         gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
         uploadTexture(gl, 0, photo);
         uploadTexture(gl, 1, fieldImage);
         gl.uniform1i(state.uniforms.uTex, 0);
         gl.uniform1i(state.uniforms.uMask, 1);
         gl.uniform1f(state.uniforms.uTexel, 1 / Math.max(photo.naturalWidth, 1));

         gl.enable(gl.BLEND);
         gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
         gl.clearColor(0, 0, 0, 0);

         state.gl = gl;
         state.program = program;
      }

      function resizeCanvas() {
         const rect = figure.getBoundingClientRect();
         const cssSize = Math.round(rect.width);
         if (cssSize < 8) return false;

         const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
         const size = Math.round(cssSize * dpr);
         const unchanged = canvas.width === size && state.cssSize === cssSize;
         state.dpr = dpr;
         state.cssSize = cssSize;
         if (unchanged) return true;

         canvas.width = size;
         canvas.height = size;
         if (state.gl) state.gl.viewport(0, 0, size, size);

         return true;
      }

      function currentPulseProgress(now) {
         if (state.pulseStart < 0) return -1;
         const progress = (now - state.pulseStart) / PULSE_MS;
         if (progress >= 1) {
            state.pulseStart = -1;
            return -1;
         }

         return progress;
      }

      function draw(now) {
         const gl = state.gl;
         if (!gl || !state.ready) return;
         if (!resizeCanvas()) return;

         const uniforms = state.uniforms;
         const pulseProgress = REDUCED_MOTION ? -1 : currentPulseProgress(now);
         const tapping = now < state.tapUntil;
         const reveal = REDUCED_MOTION ? 0 : Math.max(state.prox, tapping ? 1 : 0);

         gl.clear(gl.COLOR_BUFFER_BIT);
         gl.uniform2f(uniforms.uRes, canvas.width, canvas.height);
         gl.uniform1f(uniforms.uDpr, state.dpr);
         gl.uniform1f(uniforms.uTime, now / 1000);
         gl.uniform1f(uniforms.uBoot, state.bootValue);
         gl.uniform1f(uniforms.uPulseT, pulseProgress);
         gl.uniform1f(uniforms.uStatic, REDUCED_MOTION ? 1 : 0);
         gl.uniform2f(uniforms.uPort, state.port.u, state.port.v);
         gl.uniform3f(uniforms.uMouse, state.mouse.u, state.mouse.v, reveal);
         gl.drawArrays(gl.TRIANGLES, 0, 3);

         state.lastDraw = now;
      }

      function advanceBoot(now) {
         const booting = state.bootStart >= 0 && state.bootValue < 1;
         if (!booting) return false;

         state.bootValue = clamp((now - state.bootStart) / BOOT_MS, 0, 1);
         return state.bootValue < 1;
      }

      function tick(now) {
         state.rafId = 0;
         const canRun = state.ready && state.visible && !document.hidden;
         if (!canRun) return;

         const dt = Math.min(now - (state.lastTick || now), 60) / 1000;
         state.lastTick = now;

         const stillBooting = advanceBoot(now);
         const pulsing = state.pulseStart >= 0 && now - state.pulseStart < PULSE_MS;
         const tapping = now < state.tapUntil;
         const target = tapping ? 1 : state.proxTarget;
         state.prox += (target - state.prox) * (1 - Math.exp(-dt * 7));
         const settling = Math.abs(state.prox - target) > 0.004;
         if (!settling) state.prox = target;

         const bootDone = state.bootValue >= 1;
         const dueForSelfPulse = bootDone && !REDUCED_MOTION && now - state.lastPulseAt > SELF_PULSE_MS;
         if (dueForSelfPulse) trigger(null, now);

         const active = stillBooting || pulsing || settling || tapping;
         const idleGapPassed = now - state.lastDraw >= IDLE_FRAME_MS;
         const shouldDraw = active || (!REDUCED_MOTION && idleGapPassed);
         if (shouldDraw) draw(now);

         const keepGoing = !REDUCED_MOTION || active;
         if (keepGoing) schedule();
      }

      function schedule() {
         const canRun = state.ready && state.visible && !document.hidden;
         if (state.rafId || !canRun) return;

         state.rafId = requestAnimationFrame(tick);
      }

      function kickRender() {
         const now = performance.now();
         draw(now);
         schedule();
      }

      function trigger(detail, now) {
         const stamp = now == null ? performance.now() : now;
         state.lastPulseAt = stamp;
         if (REDUCED_MOTION) return;

         const hasPort = detail && typeof detail.u === "number" && typeof detail.v === "number";
         if (hasPort) {
            state.port.u = clamp(detail.u, 0, 1);
            state.port.v = clamp(detail.v, 0, 1);
         }

         state.pulseStart = stamp;
         schedule();
      }

      function startBoot() {
         state.bootRequested = true;
         state.bootStart = performance.now();
         state.bootValue = REDUCED_MOTION ? 1 : 0;
         state.lastPulseAt = state.bootStart + BOOT_MS;
         kickRender();
      }

      function resetBoot() {
         state.bootRequested = false;
         state.bootStart = -1;
         state.bootValue = 0;
         state.pulseStart = -1;
         kickRender();
      }

      function updateProximity(clientX, clientY) {
         const rect = figure.getBoundingClientRect();
         const outsideX = Math.max(rect.left - clientX, 0, clientX - rect.right);
         const outsideY = Math.max(rect.top - clientY, 0, clientY - rect.bottom);
         const distance = Math.hypot(outsideX, outsideY);

         state.proxTarget = 1 - smoothstep(0, PROXIMITY_PX, distance);
         state.mouse.u = clamp((clientX - rect.left) / rect.width, -0.2, 1.2);
         state.mouse.v = clamp((clientY - rect.top) / rect.height, -0.2, 1.2);
      }

      function onPointerMove(event) {
         const isTouch = event.pointerType === "touch";
         const canReact = state.visible && !REDUCED_MOTION && !isTouch;
         if (!canReact) return;

         updateProximity(event.clientX, event.clientY);
         schedule();
      }

      function onPointerLeave() {
         state.proxTarget = 0;
         schedule();
      }

      function onPointerDown(event) {
         if (REDUCED_MOTION) return;

         updateProximity(event.clientX, event.clientY);
         state.tapUntil = performance.now() + TAP_HOLD_MS;
         trigger(null);
      }

      function init() {
         try {
            setupGl();
         } catch (error) {
            useFallback();
            return;
         }

         state.ready = true;
         figure.classList.add("is-gl");
         figure.classList.remove("no-gl");
         resizeCanvas();

         const wantsBoot = state.bootRequested;
         if (wantsBoot) startBoot();
         else kickRender();
      }

      canvas.addEventListener("webglcontextlost", (event) => {
         event.preventDefault();
         useFallback();
      });
      canvas.addEventListener("webglcontextrestored", () => {
         state.uniforms = {};
         init();
      });

      if ("IntersectionObserver" in window) {
         const watcher = new IntersectionObserver((entries) => {
            state.visible = entries[entries.length - 1].isIntersecting;
            if (state.visible) kickRender();
         });
         watcher.observe(figure);
      } else {
         state.visible = true;
      }

      if ("ResizeObserver" in window) {
         new ResizeObserver(() => { if (state.ready) kickRender(); }).observe(figure);
      }

      window.addEventListener("pointermove", onPointerMove, { passive: true });
      document.documentElement.addEventListener("mouseleave", onPointerLeave);
      window.addEventListener("blur", onPointerLeave);
      figure.addEventListener("pointerdown", onPointerDown, { passive: true });
      document.addEventListener("visibilitychange", () => schedule());
      document.addEventListener("curie:portrait-pulse", (event) => trigger(event.detail));

      const loaded = { photo: false, field: false };
      const initWhenLoaded = (key) => {
         loaded[key] = true;
         if (loaded.photo && loaded.field) init();
      };

      const photoReady = photo.complete && photo.naturalWidth > 0;
      if (photoReady) initWhenLoaded("photo");
      else {
         photo.addEventListener("load", () => initWhenLoaded("photo"), { once: true });
         photo.addEventListener("error", useFallback, { once: true });
      }

      fieldImage.addEventListener("load", () => initWhenLoaded("field"), { once: true });
      fieldImage.addEventListener("error", useFallback, { once: true });
      fieldImage.src = figure.getAttribute("data-field") || "img/headshot-field.webp";

      setTimeout(() => {
         if (!state.bootRequested) startBoot();
      }, BOOT_FALLBACK_MS);

      return { startBoot, resetBoot, pulse: (detail) => trigger(detail) };
   }

   window.initHeroPortrait = initHeroPortrait;
})();
