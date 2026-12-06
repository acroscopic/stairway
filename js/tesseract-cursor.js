/*
 * Tesseract cursor companion: a small 4D cube that follows just behind the
 * mouse pointer while it moves, and fades away after it stops.
 * The real cursor is never replaced.
 *
 * It sits on the starfield's layer (see .tesseract-cursor in styles.css), so
 * the header, cards and text cover it: it only shows over the space background.
 *
 * How it's drawn (the classic "cube inside a cube" tesseract render):
 *  1. A gentle sway in the XW plane: the inner cube shifts inside the outer
 *     one. A full XW rotation squashes the inner cube flat at this size,
 *     which reads as a glitchy cube rather than a tesseract.
 *  2. 4D -> 3D perspective, which makes the cube inside a cube.
 *  3. A slow turntable spin and a slight downward view in 3D.
 *  4. 3D -> 2D perspective, so nearer edges are larger. Without this a
 *     wireframe cube is ambiguous (it seems to flip inside out like a
 *     Necker cube), which is what made earlier versions feel uncanny.
 *  Shading: dim inner cube, softer connectors, and an outer cube whose far
 *  edges are softer than its near edges.
 *
 * Built to cost almost nothing:
 *  - One small canvas (64px) moved with a GPU transform, not a full-page layer.
 *  - Each frame: 16 vertices projected, then 6 draw calls
 *    (a faint glow pass, 4 edge groups, vertex dots).
 *  - The animation loop only runs while it's on screen; once it has faded
 *    out, no frames are drawn at all.
 *  - Off for touch screens, pens without hover, and "reduce motion".
 */
(function () {
    'use strict';

    var finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
    var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (!finePointer.matches || reduceMotion.matches) return;

    var SIZE = 64;                // canvas size in CSS px (keep in sync with styles.css)
    var HALF = SIZE / 2;
    var SCALE = 26;               // projected extent is at most 0.914 units -> ~24px radius
    var DIST_4D = 3;              // 4D camera distance
    var DIST_3D = 3.4;            // 3D camera distance
    var TILT = 0.38;              // looking slightly down on it (radians)
    var SWAY_4D = 0.45;           // XW rotation sways ±0.45 rad, so the inner cube never collapses flat
    var SWAY_PERIOD = 7000;       // ms for one full sway
    var SPEED_3D = 0.00035;       // turntable spin, radians per ms (one turn in ~18 s)
    var OFFSET_X = 26;            // sits below-right of the pointer tip
    var OFFSET_Y = 28;
    var HIDE_AFTER = 300;         // ms without mouse movement before it starts fading
    var FADE_MS = 900;            // must match the fade-out transition in styles.css

    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var canvas = document.createElement('canvas');
    canvas.className = 'tesseract-cursor';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.width = canvas.height = Math.round(SIZE * dpr);
    // Insert right after the starfield so it paints above the stars but below everything else.
    var stars = document.querySelector('.stars');
    if (stars && stars.parentNode) stars.parentNode.insertBefore(canvas, stars.nextSibling);
    else document.body.appendChild(canvas);

    var ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 16 vertices at (±1, ±1, ±1, ±1); 32 edges join vertices differing in one axis.
    var V = [], E = [], i, j, bit;
    for (i = 0; i < 16; i++) V.push([(i & 1) ? 1 : -1, (i & 2) ? 1 : -1, (i & 4) ? 1 : -1, (i & 8) ? 1 : -1]);
    for (i = 0; i < 16; i++) for (bit = 1; bit < 16; bit <<= 1) { j = i | bit; if (j !== i) E.push(i, j); }

    // Each edge belongs to the outer cube (both ends w = +1), the inner cube
    // (both w = -1), or is one of the 8 connectors between them. Fixed, so
    // it's worked out once here rather than every frame.
    var OUTER = 0, INNER = 1, LINK = 2;
    var kind = [];
    for (i = 0; i < E.length; i += 2) {
        var wa = E[i] & 8, wb = E[i + 1] & 8;
        kind.push(wa && wb ? OUTER : (!wa && !wb ? INNER : LINK));
    }

    var px = new Float32Array(16), py = new Float32Array(16), pz = new Float32Array(16);
    var CT = Math.cos(TILT), ST = Math.sin(TILT);

    function project(a, b) {
        var ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
        for (var n = 0; n < 16; n++) {
            var v = V[n];
            var x1 = v[0] * ca - v[3] * sa, w1 = v[0] * sa + v[3] * ca;   // 4D rotation (XW plane)
            var k = 1 / (DIST_4D - w1);                                   // 4D -> 3D perspective
            var X = x1 * k, Y = v[1] * k, Z = v[2] * k;
            var X2 = X * cb + Z * sb, Z2 = -X * sb + Z * cb;              // turntable spin
            var Y3 = Y * CT - Z2 * ST, Z3 = Y * ST + Z2 * CT;             // slight downward view
            var f = DIST_3D / (DIST_3D - Z3);                             // 3D -> 2D perspective
            px[n] = HALF + X2 * f * SCALE;
            py[n] = HALF + Y3 * f * SCALE;
            pz[n] = Z3;                                                   // > 0 means nearer the viewer
        }
    }

    // Collect one group of edges into a single path.
    // group: OUTER / INNER / LINK, or -1 for all. side: 1 = front only, -1 = back only, 0 = both.
    function edges(group, side) {
        ctx.beginPath();
        for (var e = 0, k = 0; e < E.length; e += 2, k++) {
            var a = E[e], b = E[e + 1];
            if (group >= 0 && kind[k] !== group) continue;
            if (side && (pz[a] + pz[b] > 0 ? 1 : -1) !== side) continue;
            ctx.moveTo(px[a], py[a]);
            ctx.lineTo(px[b], py[b]);
        }
    }

    function stroke(width, colour) {
        ctx.lineWidth = width;
        ctx.strokeStyle = colour;
        ctx.stroke();
    }

    function draw(a, b) {
        project(a, b);
        ctx.clearRect(0, 0, SIZE, SIZE);

        // Soft glow: one wide, faint stroke under everything (no shadowBlur, which is slow).
        edges(-1, 0);   stroke(4, 'rgba(74, 158, 255, 0.12)');

        // Back to front, in the site's logo colours: dim inner cube, connectors,
        // then the outer cube with its far edges softer than its near edges.
        edges(INNER, 0); stroke(1, 'rgba(74, 158, 255, 0.65)');
        edges(LINK, 0);  stroke(1, 'rgba(120, 180, 255, 0.6)');
        edges(OUTER, -1); stroke(1.1, 'rgba(191, 224, 255, 0.55)');
        edges(OUTER, 1);  stroke(1.4, 'rgba(240, 248, 255, 0.95)');

        // Small bright points on the outer cube's nearer corners.
        ctx.beginPath();
        for (var n = 8; n < 16; n++) {   // vertices 8-15 are the outer cube (w = +1)
            if (pz[n] > 0) {
                ctx.moveTo(px[n] + 1.3, py[n]);
                ctx.arc(px[n], py[n], 1.3, 0, 6.2832);
            }
        }
        ctx.fillStyle = '#ffffff';
        ctx.fill();
    }

    var targetX = 0, targetY = 0, x = 0, y = 0, phase = 0, angle3 = 0.6;
    var lastFrame = 0, lastMove = -Infinity;
    var running = false, visible = false, rafId = 0, hideTimer = 0, sleepTimer = 0;

    function sway() {
        return SWAY_4D * Math.sin(phase * (6.2832 / SWAY_PERIOD));
    }

    function place() {
        canvas.style.transform = 'translate3d(' + (x - HALF).toFixed(1) + 'px,' + (y - HALF).toFixed(1) + 'px,0)';
    }

    function setVisible(on) {
        if (on === visible) return;
        visible = on;
        canvas.classList.toggle('is-visible', on);
    }

    function sleep() {
        // Fully faded out: stop drawing entirely.
        sleepTimer = 0;
        running = false;
        if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    }

    // Hiding runs on timers, not on animation frames, so it happens on time
    // even if the browser is slow to draw. One timer at a time, re-armed only
    // when it fires, so fast mouse movement doesn't create a timer per event.
    function checkHide() {
        hideTimer = 0;
        var still = performance.now() - lastMove;
        if (still < HIDE_AFTER) { hideTimer = setTimeout(checkHide, HIDE_AFTER - still); return; }
        setVisible(false);                         // starts the CSS fade-out; it keeps spinning meanwhile
        sleepTimer = setTimeout(sleep, FADE_MS);
    }

    function frame(now) {
        rafId = 0;
        if (!running) return;
        var dt = Math.min(50, now - lastFrame);
        lastFrame = now;

        // Follow the pointer closely (frame-rate independent easing).
        var follow = 1 - Math.exp(-dt / 45);
        x += (targetX - x) * follow;
        y += (targetY - y) * follow;
        phase += dt;
        angle3 += dt * SPEED_3D;

        place();
        draw(sway(), angle3);
        rafId = requestAnimationFrame(frame);
    }

    function onMove(e) {
        if (e.pointerType && e.pointerType !== 'mouse') return;
        targetX = e.clientX + OFFSET_X;
        targetY = e.clientY + OFFSET_Y;
        lastMove = performance.now();

        if (sleepTimer) { clearTimeout(sleepTimer); sleepTimer = 0; }   // moved again mid-fade
        if (!running) {
            // Starting from asleep: appear right at the pointer instead of sliding in.
            x = targetX;
            y = targetY;
            running = true;
            lastFrame = lastMove;
            place();
            draw(sway(), angle3);
            rafId = requestAnimationFrame(frame);
        }
        setVisible(true);
        if (!hideTimer) hideTimer = setTimeout(checkHide, HIDE_AFTER);
    }

    function onLeave(e) {
        // Pointer left the window: fade out now.
        if (e.relatedTarget || !visible) return;
        lastMove = -Infinity;
        clearTimeout(hideTimer);
        checkHide();
    }

    function disable() {
        window.removeEventListener('pointermove', onMove);
        document.removeEventListener('mouseout', onLeave);
        clearTimeout(hideTimer);
        clearTimeout(sleepTimer);
        sleep();
        if (canvas.parentNode) canvas.parentNode.removeChild(canvas);
    }

    window.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('mouseout', onLeave);

    // Turn off right away if the visitor switches on "reduce motion".
    var onMotionPref = function (e) { if (e.matches) disable(); };
    if (reduceMotion.addEventListener) reduceMotion.addEventListener('change', onMotionPref);
    else if (reduceMotion.addListener) reduceMotion.addListener(onMotionPref);
})();
