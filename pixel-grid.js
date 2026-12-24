/* ============================================
   PIXEL GRID
   A display-style grid of red, green and blue subpixels behind the hero.
   The pointer stirs a small fluid simulation; the faster a cell's fluid
   moves, the larger and brighter its subpixels get.
   Usage: <canvas data-pixel-grid></canvas> inside a positioned parent.
   ============================================ */
(() => {
    const CONFIG = {
        cell: 13.5,          // cell size in CSS px (grows on very large screens)
        maxCells: 16000,
        pressureSteps: 8,
        radius: [3.2, 8.5],  // reach of a slow / fast pointer, in cells
        fullSpeed: 150,      // fluid speed (cells per second) at full brightness
        flowDecay: 9,        // per second; higher = glow dies sooner
        trail: 0.16,         // brightness of the faint afterglow
        trailDecay: 2.4,     // per second
        touch: {
            boost: 1.7,      // fingers and page scrolls are slower than a mouse
            hold: 0.6,       // brightness under a resting finger
            holdRadius: 3.4, // in cells
            follow: 16,      // per second; how tightly the glow follows the finger
            waveReach: 17,   // how far the wave from a tap travels, in cells
            waveLife: 0.95   // seconds
        }
    };

    const VERTEX = `
        attribute vec2 p;
        void main() { gl_Position = vec4(p, 0.0, 1.0); }`;

    const FRAGMENT = `
        precision highp float;
        uniform sampler2D uLight;
        uniform vec2 uGrid;
        uniform float uCell;
        uniform float uHeight;

        // Coverage of an anti-aliased rectangle; everything in cell units.
        float bar(vec2 p, vec2 centre, vec2 restSize, vec2 litSize, float light) {
            vec2 d = (mix(restSize, litSize, light) - abs(p - centre)) * uCell + 0.5;
            vec2 c = clamp(d, 0.0, 1.0);
            return c.x * c.y;
        }

        void main() {
            vec2 px = vec2(gl_FragCoord.x, uHeight - gl_FragCoord.y);
            vec2 cell = floor(px / uCell);
            vec2 p = px / uCell - cell;
            float light = texture2D(uLight, (cell + 0.5) / uGrid).r;

            // One tall blue bar, with green stacked on red beside it.
            float b = bar(p, vec2(0.25, 0.50), vec2(0.100, 0.25), vec2(0.185, 0.42), light);
            float g = bar(p, vec2(0.75, 0.31), vec2(0.085, 0.13), vec2(0.185, 0.23), light);
            float r = bar(p, vec2(0.75, 0.74), vec2(0.085, 0.10), vec2(0.185, 0.18), light);

            vec3 rest = vec3(0.112, 0.112, 0.125);
            vec3 colour = r * mix(rest, vec3(1.0, 0.0, 0.0), light)
                        + g * mix(rest, vec3(0.0, 1.0, 0.0), light)
                        + b * mix(rest, vec3(0.0, 0.0, 1.0), light);
            gl_FragColor = vec4(colour, 1.0);
        }`;

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    function createPixelGrid(canvas) {
        const host = canvas.parentElement;
        const gl = canvas.getContext('webgl', { alpha: false, antialias: false });
        if (!gl) { canvas.remove(); return; }

        let uniforms;
        let cols = 0, rows = 0, cell = CONFIG.cell;
        let u, v, u2, v2, trail, trail2, pressure, pressure2, divergence, pixels;
        let pointer = null;   // mouse or pen
        let touch = null;     // finger, and the momentum scroll after it lifts
        let waves = [];
        let frame = 0, last = 0;
        let onScreen = true;

        /* --- WebGL --- */
        function setupGL() {
            const program = gl.createProgram();
            [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]].forEach(([type, source]) => {
                const shader = gl.createShader(type);
                gl.shaderSource(shader, source);
                gl.compileShader(shader);
                gl.attachShader(program, shader);
            });
            gl.linkProgram(program);
            if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false;
            gl.useProgram(program);

            gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
            const position = gl.getAttribLocation(program, 'p');
            gl.enableVertexAttribArray(position);
            gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);

            gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
            [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
             [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]
                .forEach(([key, value]) => gl.texParameteri(gl.TEXTURE_2D, key, value));
            gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);

            uniforms = {};
            ['uGrid', 'uCell', 'uHeight'].forEach(name => {
                uniforms[name] = gl.getUniformLocation(program, name);
            });
            return true;
        }

        function resize() {
            const width = host.clientWidth, height = host.clientHeight;
            if (!width || !height || gl.isContextLost()) return;
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            canvas.width = Math.round(width * dpr);
            canvas.height = Math.round(height * dpr);
            cell = Math.max(CONFIG.cell, Math.sqrt(width * height / CONFIG.maxCells));

            const nextCols = Math.ceil(width / cell), nextRows = Math.ceil(height / cell);
            if (nextCols !== cols || nextRows !== rows) {
                cols = nextCols;
                rows = nextRows;
                const field = () => new Float32Array(cols * rows);
                [u, v, u2, v2, trail, trail2, pressure, pressure2, divergence] = Array.from({ length: 9 }, field);
                pixels = new Uint8Array(cols * rows);
            }
            gl.viewport(0, 0, canvas.width, canvas.height);
            gl.uniform2f(uniforms.uGrid, cols, rows);
            gl.uniform1f(uniforms.uCell, cell * dpr);
            gl.uniform1f(uniforms.uHeight, canvas.height);
            draw();
        }

        /* --- Simulation (all distances in cells) --- */
        function sample(field, x, y) {
            x = Math.max(0, Math.min(cols - 1.001, x));
            y = Math.max(0, Math.min(rows - 1.001, y));
            const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0;
            const x1 = Math.min(x0 + 1, cols - 1);
            const a = y0 * cols, b = Math.min(y0 + 1, rows - 1) * cols;
            return (field[a + x0] * (1 - fx) + field[a + x1] * fx) * (1 - fy)
                 + (field[b + x0] * (1 - fx) + field[b + x1] * fx) * fy;
        }

        /* Drags the fluid along the line (dx, dy) that ends at (x, y). */
        function stir({ x, y, dx, dy }, dt) {
            const px = x - dx, py = y - dy, length2 = dx * dx + dy * dy;
            const speed = Math.sqrt(length2) / dt;
            const capped = Math.min(speed, 260) / (speed || 1) / dt;
            const vx = dx * capped, vy = dy * capped;
            const [slow, fast] = CONFIG.radius;
            const radius = slow + (fast - slow) * Math.min(speed / 200, 1);
            const reach = radius * 2.2;
            const gain = 1 - Math.exp(-45 * dt);
            const glow = Math.min(speed / 60, 1) * CONFIG.trail;

            const top = Math.max(0, Math.floor(Math.min(y, py) - reach));
            const bottom = Math.min(rows - 1, Math.ceil(Math.max(y, py) + reach));
            const left = Math.max(0, Math.floor(Math.min(x, px) - reach));
            const right = Math.min(cols - 1, Math.ceil(Math.max(x, px) + reach));
            for (let j = top; j <= bottom; j++) for (let i = left; i <= right; i++) {
                const cx = i + 0.5 - px, cy = j + 0.5 - py;
                const along = length2 ? Math.max(0, Math.min(1, (cx * dx + cy * dy) / length2)) : 0;
                const ox = cx - dx * along, oy = cy - dy * along;
                const falloff = Math.exp(-(ox * ox + oy * oy) / (radius * radius));
                const n = j * cols + i;
                u[n] += (vx - u[n]) * falloff * gain;
                v[n] += (vy - v[n]) * falloff * gain;
                trail[n] = Math.max(trail[n], glow * falloff);
            }
        }

        /* Mobile browsers send few touch events while the page scrolls, and none during
           momentum. So the finger is smoothed, and scrolling is read from the canvas itself. */
        function moveTouch(dt) {
            const { boost, hold, holdRadius, follow } = CONFIG.touch;
            const rect = canvas.getBoundingClientRect();
            const scrolled = touch.top === null ? 0 : rect.top - touch.top;
            touch.top = rect.top;

            const ease = 1 - Math.exp(-follow * dt);
            const stepX = (touch.targetX - touch.clientX) * ease, stepY = (touch.targetY - touch.clientY) * ease;
            touch.clientX += stepX;
            touch.clientY += stepY;

            // Speed on screen, in cells per second
            const settle = 1 - Math.exp(-14 * dt);
            touch.vx += (stepX / cell / dt - touch.vx) * settle;
            touch.vy += ((Math.abs(scrolled) > Math.abs(stepY) ? scrolled : stepY) / cell / dt - touch.vy) * settle;

            const x = (touch.clientX - rect.left) / cell, y = (touch.clientY - rect.top) / cell;
            const speed = Math.hypot(touch.vx, touch.vy);
            if (speed > 1) stir({ x, y, dx: touch.vx * boost * dt, dy: touch.vy * boost * dt }, dt);

            touch.press += ((touch.down ? 1 : 0) - touch.press) * (1 - Math.exp(-12 * dt));
            const reach = Math.ceil(holdRadius * 2.2);
            for (let j = Math.max(0, Math.floor(y) - reach); j <= Math.min(rows - 1, Math.floor(y) + reach); j++) {
                for (let i = Math.max(0, Math.floor(x) - reach); i <= Math.min(cols - 1, Math.floor(x) + reach); i++) {
                    const ox = i + 0.5 - x, oy = j + 0.5 - y, n = j * cols + i;
                    const glow = hold * touch.press * Math.exp(-(ox * ox + oy * oy) / (holdRadius * holdRadius));
                    if (glow > trail[n]) trail[n] = glow;
                }
            }
            if (!touch.down && speed < 1 && touch.press < 0.02) touch = null;
        }

        function step(dt) {
            if (pointer && pointer.moved) {
                stir(pointer, dt);
                pointer.dx = pointer.dy = 0;
                pointer.moved = false;
            }
            if (touch) moveTouch(dt);
            waves.forEach(wave => { wave.age += dt / CONFIG.touch.waveLife; });
            waves = waves.filter(wave => wave.age < 1);

            // Make the flow swirl instead of piling up: solve pressure, subtract its gradient.
            // Border cells are left out, so they act as still walls.
            for (let j = 1; j < rows - 1; j++) for (let i = 1; i < cols - 1; i++) {
                const n = j * cols + i;
                divergence[n] = 0.5 * (u[n + 1] - u[n - 1] + v[n + cols] - v[n - cols]);
            }
            pressure.fill(0);
            for (let k = 0; k < CONFIG.pressureSteps; k++) {
                for (let j = 1; j < rows - 1; j++) for (let i = 1; i < cols - 1; i++) {
                    const n = j * cols + i;
                    pressure2[n] = (pressure[n - 1] + pressure[n + 1] + pressure[n - cols] + pressure[n + cols] - divergence[n]) * 0.25;
                }
                [pressure, pressure2] = [pressure2, pressure];
            }
            for (let j = 1; j < rows - 1; j++) for (let i = 1; i < cols - 1; i++) {
                const n = j * cols + i;
                u[n] -= 0.5 * (pressure[n + 1] - pressure[n - 1]);
                v[n] -= 0.5 * (pressure[n + cols] - pressure[n - cols]);
            }

            const slow = Math.exp(-CONFIG.flowDecay * dt), fade = Math.exp(-CONFIG.trailDecay * dt);
            for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
                const n = j * cols + i;
                const x = i - u[n] * dt, y = j - v[n] * dt;
                u2[n] = sample(u, x, y) * slow;
                v2[n] = sample(v, x, y) * slow;
                trail2[n] = sample(trail, x, y) * fade;
            }
            [u, u2] = [u2, u];
            [v, v2] = [v2, v];
            [trail, trail2] = [trail2, trail];
        }

        /* Uploads the light field and draws it; returns the brightest cell (0-255). */
        function draw() {
            let peak = 0;
            for (let n = 0; n < pixels.length; n++) {
                let light = Math.sqrt(u[n] * u[n] + v[n] * v[n]) / CONFIG.fullSpeed + trail[n];
                for (const { x, y, age } of waves) {
                    const radius = CONFIG.touch.waveReach * (1 - (1 - age) * (1 - age));
                    const offset = Math.hypot(n % cols + 0.5 - x, Math.floor(n / cols) + 0.5 - y) - radius;
                    light += (1 - age) * Math.exp(-offset * offset / 5);
                }
                pixels[n] = Math.min(light, 1) * 255;
                if (pixels[n] > peak) peak = pixels[n];
            }
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, cols, rows, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, pixels);
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            return peak;
        }

        /* --- Loop: runs only while something is lit and visible --- */
        function tick(now) {
            frame = 0;
            const dt = Math.min(Math.max((now - last) / 1000, 0.004), 1 / 30);
            last = now;
            step(dt);
            if (draw() > 0 || touch || waves.length || (pointer && pointer.moved)) wake();
        }

        function wake() {
            if (frame || !cols || !onScreen || reducedMotion.matches || gl.isContextLost()) return;
            if (performance.now() - last > 100) {
                last = performance.now() - 16;
                if (touch) touch.top = null;
            }
            frame = requestAnimationFrame(tick);
        }

        function sleep() {
            cancelAnimationFrame(frame);
            frame = 0;
        }

        function onMove(point) {
            const rect = canvas.getBoundingClientRect();
            const x = (point.clientX - rect.left) / cell, y = (point.clientY - rect.top) / cell;
            // Travel is measured on screen: a finger that scrolls the page stays on the same
            // spot of the canvas, but should still stir it.
            if (!pointer) pointer = { dx: 0, dy: 0, clientX: point.clientX, clientY: point.clientY };
            pointer.dx += (point.clientX - pointer.clientX) / cell;
            pointer.dy += (point.clientY - pointer.clientY) / cell;
            pointer.clientX = point.clientX;
            pointer.clientY = point.clientY;
            pointer.x = x;
            pointer.y = y;
            pointer.moved = true;
            wake();
        }

        const release = () => { pointer = null; };

        if (!setupGL()) { canvas.remove(); return; }

        host.addEventListener('pointermove', event => { if (event.pointerType !== 'touch') onMove(event); });
        host.addEventListener('pointerleave', release);

        // Listening on the window lets a scroll that starts elsewhere light the grid as it passes.
        window.addEventListener('touchstart', event => {
            const { clientX, clientY } = event.touches[0];
            if (reducedMotion.matches || event.touches.length > 1) return;
            touch = { clientX, clientY, targetX: clientX, targetY: clientY, vx: 0, vy: 0, top: null, press: 0, down: true };
            if (host.contains(event.target)) {
                const rect = canvas.getBoundingClientRect();
                waves = [...waves.slice(-3), { x: (clientX - rect.left) / cell, y: (clientY - rect.top) / cell, age: 0 }];
            }
            wake();
        }, { passive: true });
        window.addEventListener('touchmove', event => {
            if (!touch) return;
            touch.targetX = event.touches[0].clientX;
            touch.targetY = event.touches[0].clientY;
            wake();
        }, { passive: true });
        ['touchend', 'touchcancel'].forEach(name => window.addEventListener(name, event => {
            if (touch && !event.touches.length) { touch.down = false; wake(); }
        }, { passive: true }));

        canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); sleep(); });
        canvas.addEventListener('webglcontextrestored', () => { if (setupGL()) resize(); });

        reducedMotion.addEventListener('change', () => {
            sleep();
            touch = null;
            waves = [];
            [u, v, trail].forEach(field => field.fill(0));
            draw();
        });

        new ResizeObserver(resize).observe(host);
        new IntersectionObserver(([entry]) => {
            onScreen = entry.isIntersecting;
            if (onScreen) wake(); else sleep();
        }).observe(host);

        resize();
    }

    document.querySelectorAll('canvas[data-pixel-grid]').forEach(createPixelGrid);
})();
