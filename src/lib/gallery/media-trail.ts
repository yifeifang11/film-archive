import type { TrailItem } from '../../pages/api/trail';

const desktop = {
    maxVisible: 12, maxVideos: 4, preload: 12, distance: 65, interval: 32, maxPerFrame: 2,
    photoWidth: 225, clipWidth: 250, variation: 50, maxHeight: 350, offset: 0,
    fadeIn: 180, hold: 650, fadeOut: 550, stagger: 70, tilt: 8,
};

const touch = {
    ...desktop, maxVisible: 8, maxVideos: 3, preload: 8, distance: 40, fadeOut: 500,
    photoWidth: 110, clipWidth: 125, variation: 35, maxHeight: 190, offset: 30,
};

type Print = { item: TrailItem; image: HTMLImageElement };

export function startTrail(stage: HTMLElement) {
    const layer = stage.querySelector<HTMLElement>('.prints')!;
    const message = stage.querySelector('p')!;
    const eligible = matchMedia('(prefers-reduced-motion: no-preference)');
    const initialSettings = matchMedia('(pointer: coarse)').matches ? touch : desktop;
    let settings = initialSettings;
    let finger: number | undefined;
    const players: HTMLVideoElement[] = [];

    function recycle(player: HTMLVideoElement) {
        player.onerror = null;
        player.pause();
        player.loop = false;
        player.remove();
        player.removeAttribute('poster');
        player.removeAttribute('src');
        player.load();
    }

    function attemptPlayback(player: HTMLVideoElement, node: HTMLElement) {
        void player.play().catch(error => {
            // Keep blocked previews attached for a direct user-gesture retry.
            if (player.parentNode !== node || error.name === 'NotAllowedError') return;
            if (player.paused) recycle(player);
        });
    }

    function retryPreviews() {
        for (const player of players) {
            if (player.parentElement && player.paused) attemptPlayback(player, player.parentElement);
        }
    }

    function playPreview(node: HTMLElement, src: string, poster: string) {
        // A busy pool leaves this print on its poster without fetching the MP4.
        const available = players.slice(0, settings.maxVideos).find(video => !video.parentNode);
        if (!available && players.length >= settings.maxVideos) return;
        const player = available ?? document.createElement('video');
        if (!available) players.push(player);
        // Keep the video in layout during startup with the still as its native poster.
        player.defaultMuted = player.muted = player.playsInline = true;
        player.poster = poster;
        player.onerror = () => recycle(player);
        node.append(player);
        player.src = src;
        attemptPlayback(player, node);
    }

    const ready: Print[] = [];
    const decoded = new Map<TrailItem, HTMLImageElement>();
    const loading = new Map<TrailItem, HTMLImageElement>();
    const active = new Map<HTMLElement, Animation>();
    let pool: TrailItem[] | undefined;
    let request: AbortController | undefined;

    const held = new Map<HTMLElement, Animation>();
    let tap: { node: HTMLElement; x: number; y: number } | undefined;

    let frame = 0;
    let point: { x: number; y: number } | undefined;
    let last: typeof point = undefined;
    let lastTime = -Infinity;

    function release(node: HTMLElement) {
        const animation = active.get(node) ?? held.get(node);
        if (!animation) return;
        animation.cancel();

        const player = node.querySelector('video');
        if (player) recycle(player);
        node.remove();
        active.delete(node);
        held.delete(node);
    }

    function reset(event?: Event) {
        if (finger !== undefined && stage.hasPointerCapture(finger)) stage.releasePointerCapture(finger);
        finger = undefined;
        tap = undefined;
        for (const image of loading.values()) image.removeAttribute('src');
        loading.clear();
        request?.abort();
        request = undefined;
        cancelAnimationFrame(frame);
        frame = 0;
        point = last = undefined;
        for (const node of active.keys()) release(node);
        for (const node of held.keys()) release(node);
        ready.length = 0;
        if (!eligible.matches) decoded.clear();
        stage.toggleAttribute('data-enabled', eligible.matches && pool?.length !== 0);
        if (event?.type === 'pagehide' || document.hidden || !eligible.matches) return;
        if (pool) fill();
        else void loadPool();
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
        if (!pool || document.hidden || !eligible.matches) return;
        // The shuffled pool doubles as a least-recently-used list. Unseen prints
        // take priority; already decoded, inactive prints can fill any gaps.
        ready.length = 0;
        for (const item of pool) {
            const image = decoded.get(item);
            if (image && !image.isConnected) ready.push({ item, image });
            if (ready.length === settings.preload) break;
        }

        // Once the buffer is full, warm the remaining stills at lower priority.
        const warming = ready.length >= settings.preload;
        const limit = warming ? 2 : 6;
        for (const item of pool) {
            if (loading.size >= limit) break;
            if (decoded.has(item) || loading.has(item)) continue;
            const image = new Image();
            loading.set(item, image);
            image.alt = '';
            image.fetchPriority = warming ? 'low' : 'auto';
            image.src = item.src;
            image.decode().then(() => {
                if (loading.get(item) !== image) return;
                loading.delete(item);
                decoded.set(item, image);
                fill();
                if (point && !frame) frame = requestAnimationFrame(draw);
            }, () => {
                if (loading.get(item) !== image || !pool) return;
                loading.delete(item);
                pool.splice(pool.indexOf(item), 1);
                if (!pool.length) unavailable('The trail could not load. Refresh to try again.');
                else fill();
            });
        }
    }

    function show({ item, image }: Print, x: number, y: number, cadence: number) {
        if (!pool) return;
        pool.splice(pool.indexOf(item), 1);
        pool.push(item);
        // Leave one decoded print in reserve while the initial downloads catch up.
        const visibleLimit = Math.min(settings.maxVisible, Math.max(1, decoded.size - held.size - 1));
        while (active.size >= visibleLimit) release(active.keys().next().value!);
        const node = document.createElement('figure');
        const width = (item.preview ? settings.clipWidth : settings.photoWidth) + Math.random() * settings.variation;
        const angle = (Math.random() * 2 - 1) * settings.tilt;
        node.style.width = Math.min(width, settings.maxHeight * image.naturalWidth / image.naturalHeight) + 'px';
        node.style.left = x + 'px';
        node.style.top = y + 'px';
        node.style.transform = `translate(-50%, -50%) rotate(${angle}deg)`;
        node.append(image);
        layer.append(node);
        if (item.preview) playPreview(node, item.preview, image.src);
        const { hold, fadeOut } = settings;
        const fadeIn = Math.min(settings.fadeIn, Math.max(45, cadence * 1.5));
        const duration = settings.fadeIn + hold + fadeOut;
        // Switch cursors exactly at the opacity boundaries, even during accelerated fades.
        const start = fadeIn / duration;
        const end = 1 - fadeOut / duration;
        const animation = node.animate([
            { opacity: 0, cursor: 'var(--cursor-default)' },
            { opacity: 1, cursor: 'var(--cursor-default)', offset: start },
            { opacity: 1, cursor: 'var(--cursor-pointer)', offset: start },
            { opacity: 1, cursor: 'var(--cursor-pointer)', offset: end },
            { opacity: 1, cursor: 'var(--cursor-default)', offset: end },
            { opacity: 0, cursor: 'var(--cursor-default)' },
        ], { duration, fill: 'forwards' });
        active.set(node, animation);
        animation.onfinish = () => finish(node);
        node.onclick = event => {
            if (event instanceof PointerEvent && event.pointerType === 'touch') return;
            holdPrint(node);
        };
    }

    function finish(node: HTMLElement) {
        release(node);
        fill();
        if (point && !frame) frame = requestAnimationFrame(draw);
    }

    function holdPrint(node: HTMLElement) {
        const animation = active.get(node);
        if (!animation || getComputedStyle(node).opacity !== '1') return;
        active.delete(node);
        animation.onfinish = null;
        animation.cancel();
        const video = node.querySelector('video');
        if (video) video.loop = true;
        const fade = node.animate([{ opacity: 1 }, { opacity: 0 }], {
            delay: 5000, duration: settings.fadeOut, fill: 'both',
        });
        held.set(node, fade);
        fade.onfinish = () => finish(node);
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
        for (let i = 1; i <= count; i++) {
            show(ready.shift()!, origin.x + dx * i / count - rect.left,
                origin.y + dy * i / count - rect.top, cadence);
        }

        // Work backwards so even prints created in one frame finish in order.
        // Compress the oldest fades as the trail approaches its visible limit.
        let nextFinish = Infinity;
        let slots = Math.min(settings.maxVisible, Math.max(4, decoded.size - held.size - 1));
        for (const animation of [...active.values()].reverse()) {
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

    function track(event: PointerEvent) {
        point = { x: event.clientX, y: event.clientY - settings.offset };

        if (!frame) frame = requestAnimationFrame(draw);
    }

    stage.addEventListener('pointerdown', event => {
        if (event.pointerType !== 'touch' || !event.isPrimary || !stage.hasAttribute('data-enabled')) return;
        finger = event.pointerId;
        stage.setPointerCapture(finger);
        settings = touch;
        // A hybrid device can switch from mouse to touch mid-trail.
        for (const player of players.slice(settings.maxVideos)) {
            if (player.parentElement && !held.has(player.parentElement)) recycle(player);
        }
        last = undefined;
        lastTime = -Infinity;
        if (event.target instanceof HTMLElement && active.has(event.target)) {
            tap = { node: event.target, x: event.clientX, y: event.clientY };
            return;
        }
        track(event);
    });
    stage.addEventListener('pointermove', event => {
        if (!stage.hasAttribute('data-enabled') || document.hidden) return;
        if (event.pointerType === 'touch') {
            if (finger !== event.pointerId) return;
            if (tap && Math.hypot(event.clientX - tap.x, event.clientY - tap.y) < 10) return;
            tap = undefined;
        } else {
            if (finger !== undefined) return;
            settings = desktop;
        }
        track(event);
    });
    function endTouch(event: PointerEvent) {
        if (event.pointerId !== finger) return;
        if (tap && event.type === 'pointerup') holdPrint(tap.node);
        tap = undefined;
        finger = undefined;
        point = last = undefined;
    }
    stage.addEventListener('touchstart', retryPreviews, { passive: true });
    stage.addEventListener('touchend', retryPreviews, { passive: true });
    stage.addEventListener('click', retryPreviews);
    stage.addEventListener('pointerup', endTouch);
    stage.addEventListener('pointercancel', endTouch);
    stage.addEventListener('lostpointercapture', endTouch);
    stage.addEventListener('pointerleave', () => {
        if (finger === undefined) point = last = undefined;
    });
    eligible.addEventListener('change', reset);
    document.addEventListener('visibilitychange', reset);
    window.addEventListener('pagehide', reset);
    window.addEventListener('pageshow', event => {
        if (event.persisted) reset();
    });
    reset();
}
