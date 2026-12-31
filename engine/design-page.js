// Runs inside the page before anything else. It replaces the clock, so a film comes out the same on a fast and a slow computer.
(() => {
    const real = { frame: window.requestAnimationFrame.bind(window), later: window.setTimeout.bind(window) };
    const timers = new Map(), born = new Map();
    let now = 0, next = 1, frames = [], seed = 7;

    // The page learns its shape as soon as it has a root, before any of its own scripts run.
    const shape = new URLSearchParams(location.search).get("shape");
    const tell = () => { if (document.documentElement && shape) { document.documentElement.dataset.shape = shape; return true; } return false; };
    if (!tell()) { new MutationObserver((_, watch) => { if (tell()) { watch.disconnect(); } }).observe(document, { childList: true }); }

    Date.now = () => 1767225600000 + now;
    performance.now = () => now;
    // The same "random" numbers every time.
    Math.random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    window.requestAnimationFrame = (run) => { frames.push([next, run]); return next++; };
    window.cancelAnimationFrame = (id) => { frames = frames.filter(([other]) => other !== id); };
    const wait = (repeat) => (run, delay = 0, ...rest) => {
        if (!repeat && !(delay > 0)) { return real.later(run, 0, ...rest); }
        timers.set(next, { at: now + Math.max(1, delay), every: repeat ? Math.max(1, delay) : 0, run: () => run(...rest) });
        return next++;
    };
    const stop = (clear) => (id) => { timers.delete(id); clear(id); };
    window.clearTimeout = stop(window.clearTimeout.bind(window));
    window.clearInterval = stop(window.clearInterval.bind(window));
    window.setTimeout = wait(false);
    window.setInterval = wait(true);

    /** Moves the page to `ms` and draws it. */
    async function go(ms) {
        const before = now;
        for (;;) {
            const [id, t] = [...timers].filter(([, t]) => t.at <= ms).sort((a, b) => a[1].at - b[1].at)[0] ?? [];
            if (!t) { break; }
            now = Math.max(now, t.at);
            if (t.every) { t.at += t.every; } else { timers.delete(id); }
            t.run();
        }
        now = ms;
        const due = frames;
        frames = [];
        for (const [, run] of due) { run(now); }
        for (const a of document.getAnimations()) {
            if (!born.has(a)) { born.set(a, before); a.pause(); }
        }
        for (const [a, start] of born) { a.currentTime = now - start; }
        await Promise.all([...document.querySelectorAll("video")].map((v) => new Promise((done, fail) => {
            v.pause();
            v.onseeked = done;
            v.onerror = () => fail(new Error("cannot play " + v.src));
            v.currentTime = Math.min(now / 1000, v.duration || 0) + 0.001;
        })));
        await new Promise((done) => real.frame(done));
    }

    /** Resolves when fonts, pictures and whatever the page itself waits for are there. */
    async function ready() {
        while (document.readyState !== "complete" || document.documentElement.dataset.wait !== undefined) { await new Promise((done) => real.later(done, 20)); }
        await document.fonts.ready;
        await Promise.all([...document.images].map((i) => i.decode().catch(() => { throw new Error("picture missing: " + i.src); })));
    }

    function shown(el) {
        let seen = 1;
        for (let e = el; e; e = e.parentElement) {
            const s = getComputedStyle(e);
            if (s.display === "none" || s.visibility === "hidden") { return 0; }
            seen *= Number(s.opacity);
        }
        return seen;
    }

    const pen = document.createElement("canvas").getContext("2d");
    /** The letters themselves, line by line. The browser's own boxes also hold the empty room above and below them. */
    function ink(node, style, scale) {
        pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const m = pen.measureText(node.textContent.trim()), above = (m.fontBoundingBoxAscent - m.actualBoundingBoxAscent) * scale, below = (m.fontBoundingBoxDescent - m.actualBoundingBoxDescent) * scale;
        const range = document.createRange();
        range.selectNodeContents(node);
        return [...range.getClientRects()].filter((b) => b.width > 1 && b.height > 1).map((b) => ({ x: b.left, y: b.top + above, r: b.right, b: b.bottom - below }));
    }

    /** Every piece of text a person can see now. `data-decor` marks text that is only decoration. */
    function words() {
        const packed = new Set([...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replace(/["']/g, "")));
        const found = new Map(), walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let node = walk.nextNode(); node; node = walk.nextNode()) {
            const el = node.parentElement, text = node.textContent.replace(/\s+/g, " ").trim();
            if (!text || el.closest("[data-decor], script, style, noscript, title") || shown(el) < 0.6) { continue; }
            // A coloured word, or letters that move one by one, belong to the line they stand in.
            let owner = el;
            while (owner.parentElement && getComputedStyle(owner).display.startsWith("inline")) { owner = owner.parentElement; }
            const style = getComputedStyle(el), scale = el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1, lines = ink(node, style, scale);
            if (!lines.length) { continue; }
            const item = found.get(owner) ?? { text: "", x: Infinity, y: Infinity, r: -Infinity, b: -Infinity, size: Infinity, font: "", packed: true, cut: false, lines: [] };
            item.text = (item.text + (/^\s/.test(node.textContent) || node.previousSibling?.nodeName === "BR" || /\s$/.test(item.raw ?? "") ? " " : "") + text).trim();
            item.raw = node.textContent;
            item.lines.push(...lines);
            for (const l of lines) { Object.assign(item, { x: Math.min(item.x, l.x), y: Math.min(item.y, l.y), r: Math.max(item.r, l.r), b: Math.max(item.b, l.b) }); }
            item.size = Math.min(item.size, parseFloat(style.fontSize) * scale);
            const family = style.fontFamily.split(",")[0].replace(/["']/g, "").trim();
            if (!packed.has(family)) { item.packed = false; }
            item.font = item.packed ? family : item.font || family;
            for (let e = el; e && e !== document.body && !e.classList.contains("slide"); e = e.parentElement) {
                const out = e.getBoundingClientRect(), slack = (item.b - item.y) * 0.15;
                if (getComputedStyle(e).overflow !== "visible" && lines.some((l) => l.r > out.right + 3 || l.x < out.left - 3 || l.b > out.bottom + slack || l.y < out.top - slack)) { item.cut = true; }
            }
            found.set(owner, item);
        }
        return [...found.values()];
    }

    const hidden = document.createElement("style");
    hidden.textContent = "*:not([data-decor]):not([data-decor] *) { -webkit-text-fill-color: transparent !important; color: transparent !important; -webkit-text-stroke-color: transparent !important; } text:not([data-decor]), tspan { fill: transparent !important; }";
    /** With the words gone, the picture shows what they stand on. */
    function hideWords(yes) { if (yes) { document.head.append(hidden); } else { hidden.remove(); } }

    window.studio = { go, ready, words, hideWords };
})();
