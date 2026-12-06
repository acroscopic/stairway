/*
 * Starfield background ("space travel" effect).
 *
 * Draws into a <canvas> inside the page's <div class="stars">. Stars drift slowly
 * toward the viewer; scrolling down gives a short burst of speed, and scrolling up
 * eases the drift backward. If this script doesn't run, the static CSS stars in
 * styles.css are shown instead.
 *
 * Performance notes:
 *  - each star is a pre-rendered sprite drawn with drawImage (no per-frame gradients/paths)
 *  - pixel ratio capped at 2, star count scales with screen area and is capped
 *  - requestAnimationFrame pauses automatically in background tabs
 *  - prefers-reduced-motion: a single static frame, no animation loop
 */
(function () {
    'use strict';

    var host = document.querySelector('.stars');
    if (!host) return;
    var canvas = document.createElement('canvas');
    var ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.setAttribute('aria-hidden', 'true');
    host.appendChild(canvas);
    host.classList.add('stars--canvas');

    // ---- Tunables ---------------------------------------------------------
    var BASE_SPEED = 0.008;   // depth units per second of constant forward drift
    var MAX_SPEED = 0.30;     // cap for scroll-boosted speed
    var SCROLL_GAIN = 0.0006; // speed added per pixel scrolled
    var BOOST_DECAY = 3;      // how fast the scroll boost fades (per second)
    var NEAR = 0.04;          // stars closer than this are recycled
    var FAR = 1;              // stars spawn here (and fade in from here)
    var GLOW_CHANCE = 0.04;   // share of bright stars with a glow and faint spikes

    // Same palette as the CSS stars; weights favour white.
    var PALETTE = [
        ['#ffffff', 56], ['#dcecff', 14], ['#87ceeb', 11],
        ['#ffd700', 8], ['#ffb347', 6], ['#ff6b6b', 5]
    ];

    // ---- Sprites ----------------------------------------------------------
    function rgba(hex, a) {
        var n = parseInt(hex.slice(1), 16);
        return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
    }

    function makeDot(color) {
        var s = 32, c = document.createElement('canvas');
        c.width = c.height = s;
        var g = c.getContext('2d');
        var grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
        grad.addColorStop(0, 'rgba(255,255,255,1)');
        grad.addColorStop(0.14, rgba(color, 1));
        grad.addColorStop(0.3, rgba(color, 0.45));
        grad.addColorStop(0.6, rgba(color, 0.07));
        grad.addColorStop(1, rgba(color, 0));
        g.fillStyle = grad;
        g.fillRect(0, 0, s, s);
        return c;
    }

    function makeGlow(color) {
        var s = 64, h = s / 2, c = document.createElement('canvas');
        c.width = c.height = s;
        var g = c.getContext('2d');
        var grad = g.createRadialGradient(h, h, 0, h, h, h);
        grad.addColorStop(0, 'rgba(255,255,255,1)');
        grad.addColorStop(0.05, rgba(color, 1));
        grad.addColorStop(0.14, rgba(color, 0.5));
        grad.addColorStop(0.38, rgba(color, 0.1));
        grad.addColorStop(1, rgba(color, 0));
        g.fillStyle = grad;
        g.fillRect(0, 0, s, s);
        // faint four-point diffraction spikes
        var lin = g.createLinearGradient(0, 0, s, 0);
        lin.addColorStop(0, rgba(color, 0));
        lin.addColorStop(0.5, rgba(color, 0.55));
        lin.addColorStop(1, rgba(color, 0));
        g.fillStyle = lin;
        g.fillRect(0, h - 0.5, s, 1);
        lin = g.createLinearGradient(0, 0, 0, s);
        lin.addColorStop(0, rgba(color, 0));
        lin.addColorStop(0.5, rgba(color, 0.55));
        lin.addColorStop(1, rgba(color, 0));
        g.fillStyle = lin;
        g.fillRect(h - 0.5, 0, 1, s);
        return c;
    }

    var dots = [], glows = [], weights = [], totalWeight = 0;
    PALETTE.forEach(function (p) {
        dots.push(makeDot(p[0]));
        glows.push(makeGlow(p[0]));
        weights.push(p[1]);
        totalWeight += p[1];
    });

    function pickColor() {
        var r = Math.random() * totalWeight;
        for (var i = 0; i < weights.length; i++) {
            r -= weights[i];
            if (r <= 0) return i;
        }
        return 0;
    }

    // ---- Stars ------------------------------------------------------------
    var w = 0, h = 0, cx = 0, cy = 0, focal = 1;
    var stars = [];

    // Place a star at depth z somewhere that projects onto the visible screen.
    function place(s, z) {
        s.z = z;
        s.x = (Math.random() - 0.5) * (w / focal) * z * 1.1;
        s.y = (Math.random() - 0.5) * (h / focal) * z * 1.1;
    }

    function makeStar(z) {
        var glow = Math.random() < GLOW_CHANCE;
        var color = pickColor();
        var s = {
            glow: glow,
            sprite: glow ? glows[color] : dots[color],
            size: glow ? 1.4 + Math.random() * 0.8 : 0.75 + Math.random() * 0.8,
            alpha: glow ? 1 : 0.7 + Math.random() * 0.3,
            twinkleSpeed: 0.6 + Math.random() * 1.8,
            twinklePhase: Math.random() * Math.PI * 2,
            twinkleDepth: 0.15 + Math.random() * 0.3
        };
        place(s, z);
        return s;
    }

    function targetCount() {
        return Math.round(Math.min(800, Math.max(200, (w * h) / 1800)));
    }

    function resize() {
        var dpr = Math.min(window.devicePixelRatio || 1, 2);
        w = host.clientWidth || window.innerWidth;   // excludes the scrollbar
        h = host.clientHeight || window.innerHeight;
        cx = w / 2;
        cy = h / 2;
        focal = Math.max(w, h) * 0.5;
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        var n = targetCount();
        while (stars.length < n) stars.push(makeStar(NEAR + Math.random() * (FAR - NEAR)));
        if (stars.length > n) stars.length = n;
    }

    // ---- Rendering --------------------------------------------------------
    function draw(t) {
        ctx.clearRect(0, 0, w, h);
        for (var i = 0; i < stars.length; i++) {
            var s = stars[i];
            var z = s.z;
            var sx = cx + (s.x / z) * focal;
            var sy = cy + (s.y / z) * focal;
            var r = s.size * (0.5 + (1 - z) * 1.2);
            var d = r * (s.glow ? 10 : 4.5);
            if (sx < -d || sx > w + d || sy < -d || sy > h + d) continue;

            var fadeIn = Math.min(1, (FAR - z) / 0.25);
            var twinkle = 1 - s.twinkleDepth * (0.5 + 0.5 * Math.sin(t * s.twinkleSpeed + s.twinklePhase));
            var a = s.alpha * fadeIn * twinkle;
            if (a <= 0.01) continue;

            ctx.globalAlpha = a;
            ctx.drawImage(s.sprite, sx - d / 2, sy - d / 2, d, d);
        }
        ctx.globalAlpha = 1;
    }

    function step(dt, speed) {
        for (var i = 0; i < stars.length; i++) {
            var s = stars[i];
            s.z -= speed * dt;
            if (s.z > FAR) {
                s.z = FAR; // drifting backward: park invisibly at the far plane
                continue;
            }
            if (s.z < NEAR) {
                place(s, FAR);
                continue;
            }
            var px = (s.x / s.z) * focal, py = (s.y / s.z) * focal;
            if (Math.abs(px) > cx + 40 || Math.abs(py) > cy + 40) place(s, FAR);
        }
    }

    // ---- Loop -------------------------------------------------------------
    var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    var running = false, rafId = 0, last = 0, lastScroll = window.scrollY, boost = 0;

    function frame(now) {
        var dt = Math.min((now - last) / 1000, 0.1); // clamp after tab switches
        last = now;

        var y = window.scrollY;
        boost += (y - lastScroll) * SCROLL_GAIN;
        lastScroll = y;
        boost *= Math.exp(-dt * BOOST_DECAY);
        var speed = Math.max(-BASE_SPEED, Math.min(MAX_SPEED, BASE_SPEED + boost));

        step(dt, speed);
        draw(now / 1000);
        rafId = requestAnimationFrame(frame);
    }

    function start() {
        if (running) return;
        running = true;
        last = performance.now();
        lastScroll = window.scrollY;
        boost = 0;
        rafId = requestAnimationFrame(frame);
    }

    function stop() {
        running = false;
        cancelAnimationFrame(rafId);
    }

    function update() {
        if (reduceMotion.matches) {
            stop();
            draw(0);
        } else {
            start();
        }
    }

    var resizeTimer = 0;
    window.addEventListener('resize', function () {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(function () {
            resize();
            if (!running) draw(0);
        }, 100);
    });
    if (reduceMotion.addEventListener) reduceMotion.addEventListener('change', update);

    resize();
    update();
})();
