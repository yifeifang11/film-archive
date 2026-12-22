import type { TrailItem } from '../../pages/api/trail';

const settings = {
    maxVisible: 12, preload: 3, distance: 65, interval: 32, maxPerFrame: 2,
    fadeIn: 180, hold: 650, fadeOut: 550, stagger: 70, tilt: 8,
};

type Print = { item: TrailItem; image: HTMLImageElement };

export function startTrail(stage: HTMLElement) {
    const layer = stage.querySelector<HTMLElement>('.prints')!;
    const message = stage.querySelector('p')!;
    const eligible = matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
    const player = document.createElement('video');
    player.muted = player.playsInline = true;
    player.hidden = true;
    player.onplaying = () => { player.hidden = false; };
    player.onerror = () => { player.hidden = true; };

    const ready: Print[] = [];
    const busy = new Set<TrailItem>();
    const active = new Map<HTMLElement, { animation: Animation; item: TrailItem }>();
    let pool: TrailItem[] | undefined;
    let request: AbortController | undefined;
    let generation = 0;
    let frame = 0;
    let previewTimer = 0;
    let point: { x: number; y: number } | undefined;
    let last: typeof point = undefined;
    let lastTime = -Infinity;

    function release(node: HTMLElement) {
        const entry = active.get(node);
        if (!entry) return;
        entry.animation.cancel();
        busy.delete(entry.item);
        if (player.parentNode === node) {
            player.pause();
            player.hidden = true;
            player.remove();
            player.removeAttribute('src');
            player.load();
        }
        node.remove();
        active.delete(node);
    }

    function reset() {
        generation++;
        request?.abort();
        request = undefined;
        clearTimeout(previewTimer);
        cancelAnimationFrame(frame);
        frame = 0;
        point = last = undefined;
        for (const node of active.keys()) release(node);
        ready.length = 0;
        busy.clear();
        stage.toggleAttribute('data-enabled', eligible.matches && pool?.length !== 0);
    }

    function unavailable(text: string) {
        pool = [];
        message.textContent = text;
        stage.removeAttribute('data-enabled');
    }

    async function loadPool() {
        const controller = request = new AbortController();
        try {
            const response = await fetch('/api/trail', { signal: controller.signal });
            if (!response.ok) throw new Error();
            const items: TrailItem[] = await response.json();
            if (controller.signal.aborted) return;
            for (let i = items.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [items[i], items[j]] = [items[j], items[i]];
            }
            pool = items;
            if (!items.length) unavailable('No public photos or clips yet.');
            else fill();
        } catch {
            if (!controller.signal.aborted) unavailable('The trail could not load. Refresh to try again.');
        } finally {
            if (request === controller) request = undefined;
        }
    }

    function fill() {
        if (!point || !pool || document.hidden) return;
        const token = generation;
        // Rotate used entries to the back. Never queue an item already decoding or on screen.
        while (busy.size - active.size < settings.preload) {
            const index = pool.findIndex(item => !busy.has(item));
            if (index < 0) break;
            const [item] = pool.splice(index, 1);
            pool.push(item);
            busy.add(item);
            const image = new Image();
            image.alt = '';
            image.src = item.src;
            image.decode().then(() => {
                if (token !== generation) return;
                ready.push({ item, image });
                if (point && !frame) frame = requestAnimationFrame(draw);
            }, () => {
                if (token !== generation || !pool) return;
                busy.delete(item);
                pool.splice(pool.indexOf(item), 1);
                if (!pool.length) unavailable('The trail could not load. Refresh to try again.');
                else fill();
            });
        }
    }

    function show({ item, image }: Print, x: number, y: number, cadence: number) {
        const oldest = active.keys().next().value;
        if (oldest && active.size >= settings.maxVisible) release(oldest);
        const node = document.createElement('figure');
        const width = (item.preview ? 200 : 180) + Math.random() * 40;
        const angle = (Math.random() * 2 - 1) * settings.tilt;
        node.style.width = Math.min(width, 280 * image.naturalWidth / image.naturalHeight) + 'px';
        node.style.left = x + 'px';
        node.style.top = y + 'px';
        node.style.transform = `translate(-50%, -50%) rotate(${angle}deg)`;
        node.append(image);
        layer.append(node);
        // Fast sweeps show the poster. Start decoding only when the trail slows.
        const preview = item.preview;
        if (preview && !player.parentNode && cadence >= settings.interval) {
            previewTimer = window.setTimeout(() => {
                if (!active.has(node) || player.parentNode) return;
                node.append(player);
                player.src = preview;
                void player.play().catch(() => { /* Keep the poster if playback is blocked. */ });
            }, 110);
        }
        const { hold, fadeOut } = settings;
        const fadeIn = Math.min(settings.fadeIn, Math.max(45, cadence * 1.5));
        const duration = settings.fadeIn + hold + fadeOut;
        const animation = node.animate([
            { opacity: 0 }, { opacity: 1, offset: fadeIn / duration },
            { opacity: 1, offset: 1 - fadeOut / duration }, { opacity: 0 },
        ], { duration, fill: 'forwards' });
        active.set(node, { animation, item });
        animation.onfinish = () => {
            if (!active.has(node)) return;
            release(node);
            if (point) fill();
        };
    }

    function draw(now: number) {
        frame = 0;
        if (!point || !ready.length) return;
        const origin = last ?? point;
        const dx = point.x - origin.x;
        const dy = point.y - origin.y;
        const distance = Math.hypot(dx, dy);
        if (last && distance < settings.distance) return;
        const elapsed = now - lastTime;
        if (elapsed < settings.interval) {
            frame = requestAnimationFrame(draw);
            return;
        }

        // Fill large gaps without queuing stale positions. Always end at the latest pointer.
        const count = Math.min(ready.length, settings.maxPerFrame,
            Math.max(1, Math.floor(distance / (settings.distance * 1.5))));
        const rect = layer.getBoundingClientRect();
        const cadence = elapsed / count;
        clearTimeout(previewTimer);
        for (let i = 1; i <= count; i++) {
            show(ready.shift()!, origin.x + dx * i / count - rect.left,
                origin.y + dy * i / count - rect.top, cadence);
        }

        // Work backwards so even prints created in one frame finish in order.
        // Compress the oldest fades as the trail approaches its visible limit.
        let nextFinish = Infinity;
        let slots = settings.maxVisible;
        for (const { animation } of [...active.values()].reverse()) {
            const duration = Number(animation.effect!.getTiming().duration);
            const left = duration - Number(animation.currentTime);
            const budget = slots <= 4 ? slots * Math.max(20, cadence) : Infinity;
            const spacing = Math.min(settings.stagger, nextFinish / 2);
            const finish = Math.min(left / animation.playbackRate, nextFinish - spacing, budget);
            if (finish > 0 && left > finish * animation.playbackRate) {
                animation.playbackRate = left / finish;
            }
            nextFinish = finish;
            slots--;
        }
        last = point;
        lastTime = now;
        fill();
    }

    stage.addEventListener('pointermove', event => {
        if (!eligible.matches || event.pointerType === 'touch' || document.hidden) return;
        point = { x: event.clientX, y: event.clientY };
        if (!pool && !request) void loadPool();
        if (!ready.length) fill();
        if (!frame) frame = requestAnimationFrame(draw);
    });
    stage.addEventListener('pointerleave', () => { point = last = undefined; });
    eligible.addEventListener('change', reset);
    document.addEventListener('visibilitychange', reset);
    window.addEventListener('pagehide', reset);
    reset();
}
