'use strict';

/**
 * High-DPI, audio-reactive animated progress bar engine.
 *
 * Supports:
 *   - "samsung-aurora": Samsung One UI-inspired luminous silk-swell energy wave
 *     with a glowing pastel crest, soft bloom, and ringed playhead.
 *   - "neon-ribbon": Multi-strand intertwined additive audio ribbons.
 *   - "prism-spectrum": Iridescent shifting prism liquid wave.
 *   - "liquid-chrome", "glowing-current", "clear-water": Upgraded fluid liquid layers.
 *   - Themeable color modes: preset, app theme (--accent), album art, or custom colors.
 *   - Full-strip rendering for Stick (collapsed edge-dock) mode (both vertical and top).
 */
window.ProgressLiquid = (() => {
    const styles = {
        'samsung-aurora': {
            kind: 'aurora',
            base: '#2b0d38',
            primary: '#d946ef',
            secondary: '#f472b6',
            core: '#fff0fb',
            layer: ['#7e22ce', '#d946ef', '#f472b6'],
            surface: ['#a855f7', '#f0abfc', '#ec4899', '#701a75'],
            crest: '#ffffffeb',
            depth: 0.42,
            speed: 1.0,
            wavelength: 1.15,
        },
        'neon-ribbon': {
            kind: 'ribbon',
            base: '#12132e',
            primary: '#38bdf8',
            secondary: '#c084fc',
            core: '#f0f9ff',
            layer: ['#2563eb', '#38bdf8', '#818cf8'],
            surface: ['#06b6d4', '#e0f2fe', '#c084fc', '#4f46e5'],
            crest: '#e0f2fee8',
            depth: 0.38,
            speed: 1.1,
            wavelength: 1.05,
        },
        'prism-spectrum': {
            kind: 'prism',
            base: '#1c1836',
            primary: '#f43f5e',
            secondary: '#38bdf8',
            core: '#ffffff',
            layer: ['#f43f5e', '#f59e0b', '#10b981', '#38bdf8', '#a855f7'],
            surface: ['#fb7185', '#fde047', '#34d399', '#60a5fa', '#c084fc'],
            crest: '#ffffffeb',
            depth: 0.36,
            speed: 0.95,
            wavelength: 1.2,
        },
        'liquid-chrome': {
            kind: 'liquid',
            base: '#332944',
            primary: '#9c89de',
            secondary: '#f4efff',
            core: '#ffffff',
            layer: ['#543876', '#9c89de', '#342749'],
            surface: ['#6456ab', '#f4efff', '#9f8ae6', '#49356e'],
            crest: '#ffffffd9',
            depth: 0.32,
            speed: 0.78,
            wavelength: 1.35,
        },
        'glowing-current': {
            kind: 'aurora',
            base: '#251651',
            primary: '#7c3aed',
            secondary: '#e879f9',
            core: '#fae8ff',
            layer: ['#4436ad', '#bb4bec', '#502aa0'],
            surface: ['#413fbc', '#db8bff', '#695cff', '#1d3e9a'],
            crest: '#f4c8ffee',
            depth: 0.40,
            speed: 1.15,
            wavelength: 0.9,
        },
        'clear-water': {
            kind: 'liquid',
            base: '#123c55',
            primary: '#38bdf8',
            secondary: '#a5f3fc',
            core: '#ecfeff',
            layer: ['#24788d', '#72cbdc', '#295b87'],
            surface: ['#126588', '#b8f5ff', '#47b7d7', '#195c8c'],
            crest: '#e3fdffe8',
            depth: 0.28,
            speed: 0.62,
            wavelength: 1.15,
        },
    };

    const DEFAULT_CONFIG = {
        colorMode: 'preset', // 'preset' | 'theme' | 'art' | 'custom'
        primaryColor: '#d946ef',
        secondaryColor: '#38bdf8',
        glow: 0.75,
        speed: 1.0,
        stickFullBg: true,
    };

    let config = {...DEFAULT_CONFIG};
    let artPalette = null;

    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const frames = new WeakMap();
    let spectrum;
    let sampledAt = -Infinity;
    let bassEnergy = 0;
    let midEnergy = 0;

    // --- Color helpers -------------------------------------------------------

    function parseHex(hex) {
        const clean = String(hex || '').trim().replace(/^#/, '');
        if (/^[0-9a-f]{3}$/i.test(clean)) {
            return {
                r: parseInt(clean[0] + clean[0], 16),
                g: parseInt(clean[1] + clean[1], 16),
                b: parseInt(clean[2] + clean[2], 16),
            };
        }
        if (/^[0-9a-f]{6}$/i.test(clean)) {
            return {
                r: parseInt(clean.slice(0, 2), 16),
                g: parseInt(clean.slice(2, 4), 16),
                b: parseInt(clean.slice(4, 6), 16),
            };
        }
        return null;
    }

    function parseCssColor(value) {
        const str = String(value || '').trim();
        if (str.startsWith('#')) return parseHex(str);
        const match = /^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)/i.exec(str);
        if (!match) return null;
        return {
            r: Math.round(Number(match[1])),
            g: Math.round(Number(match[2])),
            b: Math.round(Number(match[3])),
        };
    }

    function rgba(rgb, alpha = 1) {
        if (!rgb) return `rgba(217, 70, 239, ${alpha})`;
        return `rgba(${Math.max(0, Math.min(255, Math.round(rgb.r)))}, ${Math.max(0, Math.min(255, Math.round(rgb.g)))}, ${Math.max(0, Math.min(255, Math.round(rgb.b)))}, ${alpha})`;
    }

    function mixRgb(a, b, t) {
        return {
            r: a.r + (b.r - a.r) * t,
            g: a.g + (b.g - a.g) * t,
            b: a.b + (b.b - a.b) * t,
        };
    }

    function rgbToHex(rgb) {
        const part = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
        return `#${part(rgb.r)}${part(rgb.g)}${part(rgb.b)}`;
    }

    function shiftHue(rgb, degrees) {
        const r = rgb.r / 255, g = rgb.g / 255, b = rgb.b / 255;
        const max = Math.max(r, g, b), min = Math.min(r, g, b);
        const d = max - min;
        let h = 0;
        const s = max === 0 ? 0 : d / max;
        const v = max;
        if (d !== 0) {
            if (max === r) h = ((g - b) / d) % 6;
            else if (max === g) h = (b - r) / d + 2;
            else h = (r - g) / d + 4;
            h *= 60;
            if (h < 0) h += 360;
        }
        h = (h + degrees + 360) % 360;
        const c = v * s;
        const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
        const m = v - c;
        let rr = 0, gg = 0, bb = 0;
        if (h < 60) [rr, gg, bb] = [c, x, 0];
        else if (h < 120) [rr, gg, bb] = [x, c, 0];
        else if (h < 180) [rr, gg, bb] = [0, c, x];
        else if (h < 240) [rr, gg, bb] = [0, x, c];
        else if (h < 300) [rr, gg, bb] = [x, 0, c];
        else [rr, gg, bb] = [c, 0, x];
        return {r: (rr + m) * 255, g: (gg + m) * 255, b: (bb + m) * 255};
    }

    function resolvePalette(style) {
        if (config.colorMode === 'preset') {
            const primary = parseHex(style.primary) || {r: 217, g: 70, b: 239};
            const secondary = parseHex(style.secondary) || {r: 244, g: 114, b: 182};
            const core = parseHex(style.core) || {r: 255, g: 240, b: 251};
            return {
                primary,
                secondary,
                core,
                base: style.base,
                layer: style.layer,
                surface: style.surface,
                crest: style.crest,
            };
        }

        let primary;
        let secondary;
        if (config.colorMode === 'theme') {
            const accentCss = getComputedStyle(document.documentElement).getPropertyValue('--accent');
            primary = parseCssColor(accentCss) || {r: 29, g: 185, b: 84};
            secondary = shiftHue(primary, 38);
        } else if (config.colorMode === 'art' && artPalette) {
            primary = artPalette.primary;
            secondary = artPalette.secondary;
        } else {
            primary = parseHex(config.primaryColor) || {r: 217, g: 70, b: 239};
            secondary = parseHex(config.secondaryColor) || {r: 56, g: 189, b: 248};
        }

        const white = {r: 255, g: 255, b: 255};
        const dark = {r: 16, g: 14, b: 28};
        const core = mixRgb(secondary, white, 0.78);
        const deep = mixRgb(primary, dark, 0.55);
        const mid = mixRgb(primary, secondary, 0.5);
        return {
            primary,
            secondary,
            core,
            base: rgbToHex(deep),
            layer: [rgbToHex(deep), rgbToHex(primary), rgbToHex(secondary)],
            surface: [rgbToHex(primary), rgbToHex(core), rgbToHex(mid), rgbToHex(deep)],
            crest: rgba(core, 0.92),
        };
    }

    /** Samples two vibrant colors from an <img> (album cover) for 'art' colorMode. */
    function updateFromArtwork(img) {
        if (!img || !img.complete || !img.naturalWidth) return;
        try {
            const sample = document.createElement('canvas');
            sample.width = 24;
            sample.height = 24;
            const ctx = sample.getContext('2d', {willReadFrequently: true});
            if (!ctx) return;
            ctx.drawImage(img, 0, 0, 24, 24);
            const data = ctx.getImageData(0, 0, 24, 24).data;
            let best = null;
            let bestScore = -1;
            let second = null;
            let secondScore = -1;
            for (let i = 0; i < data.length; i += 4) {
                if (data[i + 3] < 180) continue;
                const r = data[i], g = data[i + 1], b = data[i + 2];
                const max = Math.max(r, g, b), min = Math.min(r, g, b);
                const sat = max === 0 ? 0 : (max - min) / max;
                const lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
                if (lum < 0.16 || lum > 0.92) continue;
                const score = sat * 1.4 + (1 - Math.abs(lum - 0.55));
                if (score > bestScore) {
                    bestScore = score;
                    best = {r, g, b};
                } else if (best) {
                    const dist = Math.abs(r - best.r) + Math.abs(g - best.g) + Math.abs(b - best.b);
                    if (dist > 90 && score > secondScore) {
                        secondScore = score;
                        second = {r, g, b};
                    }
                }
            }
            if (best) {
                artPalette = {
                    primary: best,
                    secondary: second || shiftHue(best, 42),
                };
            }
        } catch (_) { /* cross-origin or unreadable image */ }
    }

    function setConfig(next = {}) {
        config = {
            ...config,
            colorMode: ['preset', 'theme', 'art', 'custom'].includes(next.colorMode) ? next.colorMode : config.colorMode,
            primaryColor: parseHex(next.primaryColor) ? next.primaryColor : config.primaryColor,
            secondaryColor: parseHex(next.secondaryColor) ? next.secondaryColor : config.secondaryColor,
            glow: Number.isFinite(next.glow) ? Math.max(0, Math.min(1, next.glow)) : config.glow,
            speed: Number.isFinite(next.speed) ? Math.max(0.4, Math.min(2.2, next.speed)) : config.speed,
            stickFullBg: typeof next.stickFullBg === 'boolean' ? next.stickFullBg : config.stickFullBg,
        };
        return {...config};
    }

    function getConfig() {
        return {...config};
    }

    // --- Audio energy sampling ----------------------------------------------

    function sampleEnergy(analyser) {
        if (!analyser) return 0;
        if (spectrum?.length !== analyser.frequencyBinCount) {
            spectrum = new Uint8Array(analyser.frequencyBinCount);
        }
        analyser.getByteFrequencyData(spectrum);
        const binHz = analyser.context.sampleRate / analyser.fftSize;
        const bassStart = Math.max(1, Math.ceil(40 / binHz));
        const bassEnd = Math.min(spectrum.length - 1, Math.floor(240 / binHz));
        const midStart = Math.min(spectrum.length - 1, bassEnd + 1);
        const midEnd = Math.min(spectrum.length - 1, Math.floor(2200 / binHz));

        let bassPeak = 0;
        for (let bin = bassStart; bin <= bassEnd; bin++) bassPeak = Math.max(bassPeak, spectrum[bin]);
        let midSum = 0;
        let midCount = 0;
        for (let bin = midStart; bin <= midEnd; bin++) {
            midSum += spectrum[bin];
            midCount++;
        }

        const rawBass = Math.max(0, (bassPeak - 26) / 229);
        const rawMid = midCount ? Math.max(0, (midSum / midCount - 16) / 200) : rawBass * 0.7;
        bassEnergy += (rawBass - bassEnergy) * (rawBass > bassEnergy ? 0.38 : 0.14);
        midEnergy += (rawMid - midEnergy) * (rawMid > midEnergy ? 0.30 : 0.14);
        return Math.min(1, bassEnergy * 0.72 + midEnergy * 0.38);
    }

    // --- Painters ------------------------------------------------------------

    /**
     * Samsung One UI-inspired luminous aurora/silk swell wave.
     * Draws a glowing baseline + traveling Gaussian-modulated acoustic crest + bright pastel core.
     */
    function paintAurora(ctx, width, height, time, level, style, palette, progressRatio = 1) {
        const phase = time * style.speed * config.speed;
        const glowAmt = config.glow;
        const activeWidth = Math.max(4, width * Math.max(0, Math.min(1, progressRatio)));
        const baseY = height * 0.78;
        const baselineH = Math.max(2.6, height * 0.24);

        // Horizontal vibrant gradient along the played bar.
        const hGrad = ctx.createLinearGradient(0, 0, activeWidth, 0);
        hGrad.addColorStop(0, rgba(palette.primary, 0.85));
        hGrad.addColorStop(0.55, rgba(palette.secondary, 0.96));
        hGrad.addColorStop(1, rgba(palette.primary, 1));

        // 1. Traveling organic Gaussian swell envelope (like Samsung One UI's breathing peak).
        const peakCenterA = activeWidth * (0.38 + 0.24 * Math.sin(phase * 0.65));
        const peakCenterB = activeWidth * (0.64 + 0.18 * Math.cos(phase * 0.48 + 1.4));
        const spreadA = Math.max(18, activeWidth * 0.28);
        const spreadB = Math.max(14, activeWidth * 0.22);
        const swellAmp = height * (0.34 + level * 0.34);

        const buildCrestPath = (ampScale, phaseOffset, yBias = 0) => {
            const p = new Path2D();
            const step = Math.max(2, Math.floor(activeWidth / 90));
            p.moveTo(0, baseY + baselineH * 0.5);
            for (let x = 0; x <= activeWidth; x += step) {
                const edgeTaper = Math.sin(Math.min(1, x / Math.max(1, activeWidth)) * Math.PI);
                const gA = Math.exp(-Math.pow((x - peakCenterA) / spreadA, 2));
                const gB = Math.exp(-Math.pow((x - peakCenterB) / spreadB, 2)) * 0.65;
                const ripple = 0.78 + 0.22 * Math.sin(x / (14 * style.wavelength) - phase * 1.9 + phaseOffset);
                const rise = (gA + gB) * edgeTaper * ripple * swellAmp * ampScale;
                const y = Math.max(1, baseY - rise + yBias);
                p.lineTo(x, y);
            }
            p.lineTo(activeWidth, baseY + baselineH * 0.5);
            p.closePath();
            return p;
        };

        // 2. Soft outer aurora aura.
        ctx.save();
        if (glowAmt > 0.05) {
            ctx.shadowColor = rgba(palette.primary, 0.75 * glowAmt);
            ctx.shadowBlur = Math.max(4, height * 0.75 * glowAmt);
        }
        ctx.fillStyle = hGrad;
        ctx.fill(buildCrestPath(1.0, 0));
        ctx.restore();

        // 3. Luminous pastel/white inner silk core (the signature Samsung glow).
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const coreGrad = ctx.createLinearGradient(0, height * 0.12, 0, baseY + baselineH);
        coreGrad.addColorStop(0, rgba(palette.core, 0.92));
        coreGrad.addColorStop(0.55, rgba(palette.secondary, 0.55));
        coreGrad.addColorStop(1, rgba(palette.primary, 0.05));
        ctx.fillStyle = coreGrad;
        ctx.fill(buildCrestPath(0.68, 0.7, 0.6));
        ctx.restore();

        // 4. Crisp luminous top rim + solid glowing baseline.
        ctx.save();
        ctx.fillStyle = hGrad;
        ctx.beginPath();
        ctx.roundRect(0, baseY - baselineH * 0.35, activeWidth, baselineH, baselineH / 2);
        ctx.fill();
        ctx.restore();
    }

    /** Multi-strand intertwined luminous energy ribbons. */
    function paintRibbon(ctx, width, height, time, level, style, palette, progressRatio = 1) {
        const phase = time * style.speed * config.speed;
        const activeWidth = Math.max(4, width * Math.max(0, Math.min(1, progressRatio)));
        const midY = height * 0.54;
        const amp = height * (0.24 + level * 0.22);

        const drawStrand = (colorA, colorB, freq, speedMul, offset, lineW, alpha) => {
            const grad = ctx.createLinearGradient(0, 0, activeWidth, 0);
            grad.addColorStop(0, rgba(colorA, alpha));
            grad.addColorStop(0.5, rgba(colorB, alpha));
            grad.addColorStop(1, rgba(colorA, alpha));
            ctx.beginPath();
            const step = Math.max(2, Math.floor(activeWidth / 80));
            for (let x = 0; x <= activeWidth; x += step) {
                const taper = Math.pow(Math.sin(Math.min(1, x / Math.max(1, activeWidth)) * Math.PI), 0.35);
                const y = midY + Math.sin(x / freq - phase * speedMul + offset) * amp * taper;
                if (x === 0) ctx.moveTo(x, y);
                else ctx.lineTo(x, y);
            }
            ctx.strokeStyle = grad;
            ctx.lineWidth = lineW;
            ctx.lineCap = 'round';
            ctx.stroke();
        };

        ctx.save();
        if (config.glow > 0.05) {
            ctx.shadowColor = rgba(palette.primary, 0.7 * config.glow);
            ctx.shadowBlur = Math.max(4, height * 0.65 * config.glow);
        }
        drawStrand(palette.primary, palette.secondary, 16 * style.wavelength, 1.35, 0, Math.max(2.2, height * 0.24), 0.92);
        ctx.globalCompositeOperation = 'lighter';
        drawStrand(palette.secondary, palette.core, 22 * style.wavelength, -1.05, 2.1, Math.max(1.6, height * 0.16), 0.8);
        drawStrand(palette.core, palette.primary, 11 * style.wavelength, 1.8, 4.2, Math.max(1.1, height * 0.11), 0.72);
        ctx.restore();
    }

    /** Fluid multi-layer liquid (also used for prism-spectrum with shifting rainbow gradient). */
    function paintLiquid(ctx, width, height, time, level, style, palette, progressRatio = 1) {
        const activeWidth = Math.max(4, width * Math.max(0, Math.min(1, progressRatio)));
        const phase = time * style.speed * config.speed;
        const amplitude = height * (style.depth + level * 0.2);

        ctx.fillStyle = palette.base;
        ctx.fillRect(0, height * 0.44, activeWidth, height);

        const wave = (x, offset) => (
            Math.sin(x / 14 - phase + offset) * 0.56 +
            Math.sin(x / 28 + phase * 0.65 + offset) * 0.28 +
            Math.sin(x / 6.8 - phase * 1.5) * (0.08 + level * 0.16)
        );

        const drawLayer = (colors, center, offset, crest) => {
            const gradient = style.kind === 'prism'
                ? ctx.createLinearGradient(0, 0, activeWidth, 0)
                : ctx.createLinearGradient(0, 0, 0, height);
            colors.forEach((color, index) => {
                const stop = style.kind === 'prism'
                    ? ((index / colors.length + (phase * 0.04)) % 1)
                    : index / Math.max(1, colors.length - 1);
                gradient.addColorStop(Math.max(0, Math.min(1, stop)), color);
            });
            const surface = new Path2D();
            for (let x = 0; x <= activeWidth + 2; x += 2) {
                const y = height * center + amplitude * wave(x / style.wavelength, offset);
                if (x === 0) surface.moveTo(x, y);
                else surface.lineTo(x, y);
            }
            const fill = new Path2D(surface);
            fill.lineTo(activeWidth + 2, height);
            fill.lineTo(0, height);
            fill.closePath();
            ctx.fillStyle = gradient;
            ctx.fill(fill);
            if (crest) {
                ctx.save();
                if (config.glow > 0.05) {
                    ctx.shadowColor = crest;
                    ctx.shadowBlur = Math.max(3, height * 0.4 * config.glow);
                }
                ctx.strokeStyle = crest;
                ctx.lineWidth = Math.max(0.9, height * 0.09);
                ctx.stroke(surface);
                ctx.restore();
            }
        };

        drawLayer(palette.layer, 0.34, 2.4);
        drawLayer(palette.surface, 0.52, 0, palette.crest);
    }

    function paint(canvas, name, width, height, time, level, options = {}) {
        const style = styles[name];
        const ctx = canvas.getContext('2d');
        if (!ctx || !style) return false;

        const scale = Math.min(devicePixelRatio || 1, 2);
        const pixelWidth = Math.max(1, Math.round(width * scale));
        const pixelHeight = Math.max(1, Math.round(height * scale));
        if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
        if (canvas.height !== pixelHeight) canvas.height = pixelHeight;

        ctx.setTransform(scale, 0, 0, scale, 0, 0);
        ctx.clearRect(0, 0, width, height);

        const palette = resolvePalette(style);
        const progressRatio = Number.isFinite(options.progressRatio) ? options.progressRatio : 1;

        if (style.kind === 'aurora') {
            paintAurora(ctx, width, height, time, level, style, palette, progressRatio);
        } else if (style.kind === 'ribbon') {
            paintRibbon(ctx, width, height, time, level, style, palette, progressRatio);
        } else {
            paintLiquid(ctx, width, height, time, level, style, palette, progressRatio);
        }
        return true;
    }

    /**
     * Paints the full-window animated progress fill for Stick (collapsed edge-dock) mode.
     * Supports both vertical edge strips (left/right: fills from bottom up) and top edge strips (fills left to right).
     */
    function paintStick(canvas, name, width, height, time, level, percent, vertical) {
        const style = styles[name] || styles['samsung-aurora'];
        const ctx = canvas.getContext('2d');
        if (!ctx || !style || width <= 0 || height <= 0) return false;

        const scale = Math.min(devicePixelRatio || 1, 2);
        const pixelWidth = Math.max(1, Math.round(width * scale));
        const pixelHeight = Math.max(1, Math.round(height * scale));
        if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
        if (canvas.height !== pixelHeight) canvas.height = pixelHeight;

        ctx.setTransform(scale, 0, 0, scale, 0, 0);
        ctx.clearRect(0, 0, width, height);

        const ratio = Math.max(0, Math.min(1, (Number.isFinite(percent) ? percent : 0) / 100));
        if (ratio <= 0.002) return true;

        const palette = resolvePalette(style);
        const phase = time * style.speed * config.speed;

        if (vertical) {
            // Vertical stick strip (e.g. 48x420): liquid/aurora rises from bottom to top.
            const fillTop = height * (1 - ratio);
            const amp = Math.min(14, Math.max(4, height * 0.025 + level * 10));

            const vGrad = ctx.createLinearGradient(0, fillTop - amp, 0, height);
            vGrad.addColorStop(0, rgba(palette.secondary, 0.72));
            vGrad.addColorStop(0.35, rgba(palette.primary, 0.48));
            vGrad.addColorStop(1, rgba(palette.primary, 0.24));

            const surface = new Path2D();
            for (let x = 0; x <= width + 2; x += 2) {
                const wave = Math.sin(x / 10 - phase * 1.3) * 0.6 + Math.sin(x / 19 + phase * 0.85) * 0.4;
                const y = Math.max(0, fillTop + wave * amp);
                if (x === 0) surface.moveTo(x, y);
                else surface.lineTo(x, y);
            }
            const body = new Path2D(surface);
            body.lineTo(width + 2, height);
            body.lineTo(0, height);
            body.closePath();

            ctx.save();
            ctx.fillStyle = vGrad;
            ctx.fill(body);

            // Luminous crest at the progress frontier.
            if (config.glow > 0.05) {
                ctx.shadowColor = rgba(palette.core, 0.85 * config.glow);
                ctx.shadowBlur = 10 * config.glow;
            }
            ctx.strokeStyle = rgba(palette.core, 0.92);
            ctx.lineWidth = 2.2;
            ctx.stroke(surface);
            ctx.restore();
        } else {
            // Top horizontal stick strip (e.g. 420x48): flows left-to-right across the entire strip.
            const fillRight = width * ratio;
            const amp = Math.min(12, Math.max(4, width * 0.02 + level * 9));

            const hGrad = ctx.createLinearGradient(0, 0, fillRight, 0);
            hGrad.addColorStop(0, rgba(palette.primary, 0.26));
            hGrad.addColorStop(0.65, rgba(palette.primary, 0.52));
            hGrad.addColorStop(1, rgba(palette.secondary, 0.75));

            const frontier = new Path2D();
            for (let y = 0; y <= height + 2; y += 2) {
                const wave = Math.sin(y / 10 - phase * 1.3) * 0.6 + Math.sin(y / 18 + phase * 0.85) * 0.4;
                const x = Math.min(width, Math.max(0, fillRight + wave * amp));
                if (y === 0) frontier.moveTo(x, y);
                else frontier.lineTo(x, y);
            }
            const body = new Path2D(frontier);
            body.lineTo(0, height + 2);
            body.lineTo(0, 0);
            body.closePath();

            ctx.save();
            ctx.fillStyle = hGrad;
            ctx.fill(body);

            if (config.glow > 0.05) {
                ctx.shadowColor = rgba(palette.core, 0.85 * config.glow);
                ctx.shadowBlur = 10 * config.glow;
            }
            ctx.strokeStyle = rgba(palette.core, 0.92);
            ctx.lineWidth = 2.2;
            ctx.stroke(frontier);
            ctx.restore();
        }
        return true;
    }

    function update(root, now, playing, analyser) {
        const name = root.dataset.progressTheme;
        if (!Object.hasOwn(styles, name) || root.clientWidth === 0 || !root.checkVisibility()) return;
        const canvas = root.querySelector('.progress-liquid');
        if (!canvas) return;
        const preview = root.classList.contains('progress-preview');
        const moving = !reducedMotion.matches && (playing || preview);
        const last = frames.get(canvas);
        if (last?.name === name && now - last.now < 16) return;

        const {clientWidth: width, clientHeight: height} = canvas;
        if (!width || !height) return;
        if (!moving && last?.name === name && last.width === width && last.height === height && !last.moving && last.cfg === JSON.stringify(config)) return;

        if (!preview && moving && now - sampledAt >= 24) {
            sampleEnergy(analyser);
            sampledAt = now;
        }
        const time = moving ? now / 420 : reducedMotion.matches ? 0 : (last?.time ?? 0);
        const level = moving
            ? (preview ? 0.42 + Math.sin(now / 320) * 0.28 + Math.sin(now / 170) * 0.12 : Math.min(1, bassEnergy * 0.72 + midEnergy * 0.38))
            : 0;

        // Expose active accent/glow colors on root so the thumb glow matches the active palette.
        const style = styles[name];
        const palette = resolvePalette(style);
        root.style.setProperty('--progress-glow-color', rgba(palette.primary, 0.85 * config.glow));
        root.style.setProperty('--progress-thumb-fill', rgbToHex(palette.primary));
        root.style.setProperty('--progress-thumb-ring', rgbToHex(palette.core));

        const painted = paint(canvas, name, width, height, time, level);
        canvas.classList.toggle('painted', painted);
        frames.set(canvas, {name, width, height, moving, now, time, cfg: JSON.stringify(config)});
    }

    function updateStick(container, now, playing, analyser, percent) {
        const canvas = container?.querySelector('#edge-progress-canvas');
        if (!canvas) return;
        const active = Boolean(config.stickFullBg)
            && container.classList.contains('edge-docked')
            && container.classList.contains('collapsed');
        canvas.hidden = !active;
        if (!active) return;

        const {clientWidth: width, clientHeight: height} = canvas;
        if (!width || !height) return;

        const themeName = container.dataset.progressStyle || 'samsung-aurora';
        const styleName = Object.hasOwn(styles, themeName) ? themeName : 'samsung-aurora';
        const moving = !reducedMotion.matches && playing;
        const last = frames.get(canvas);
        if (last?.styleName === styleName && now - last.now < 20 && Math.abs((last.percent ?? -1) - percent) < 0.05) return;

        if (moving && now - sampledAt >= 24) {
            sampleEnergy(analyser);
            sampledAt = now;
        }
        const time = moving ? now / 420 : (last?.time ?? 0);
        const level = moving ? Math.min(1, bassEnergy * 0.72 + midEnergy * 0.38) : 0;
        const vertical = container.dataset.edgeSide !== 'top';

        paintStick(canvas, styleName, width, height, time, level, percent, vertical);
        frames.set(canvas, {styleName, width, height, moving, now, time, percent});
    }

    return {
        styles,
        DEFAULT_CONFIG,
        setConfig,
        getConfig,
        updateFromArtwork,
        update,
        updateStick,
        paint,
        paintStick,
    };
})();
