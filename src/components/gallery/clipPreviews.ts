type Card = HTMLAnchorElement;

export function clipPreviews(autoplay: boolean) {
    const hover = matchMedia('(hover: hover) and (pointer: fine)');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const visible = new Set<Card>();
    const played = new Set<Card>();
    const failed = new Set<Card>();
    const frozen = new Set<HTMLCanvasElement>();
    let active: Card | undefined;
    let hovered: Card | undefined;
    let cursor: { x: number; y: number } | undefined;
    let video: HTMLVideoElement | undefined;
    let timer = 0;
    let animation = 0;
    let scrolling = 0;
    let stopped = false;
    // Mobile playback permission can belong to one element. Reuse it across cards.
    const player = document.createElement('video');
    player.defaultMuted = player.muted = player.loop = player.playsInline = true;
    player.autoplay = autoplay;
    player.setAttribute('aria-hidden', 'true');
    let generation = 0;
    let recovery = 0;

    function discard(frame: HTMLCanvasElement) {
        frozen.delete(frame);
        frame.remove();
        frame.width = frame.height = 0;
    }

    function freeze(card: Card, player: HTMLVideoElement) {
        if (player.dataset.playing !== 'true' || player.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
        const frame = document.createElement('canvas');
        frame.width = player.videoWidth;
        frame.height = player.videoHeight;
        const context = frame.getContext('2d');
        if (!context) return;
        context.drawImage(player, 0, 0);
        frame.dataset.resume = String(player.currentTime);
        frame.setAttribute('aria-hidden', 'true');
        card.insertBefore(frame, player);
        frozen.add(frame);
        // Limit retained 640×360 frames to roughly 11 MiB of pixel data.
        if (frozen.size > 12) discard(frozen.values().next().value!);
    }

    function stop(keepFrame = true) {
        clearTimeout(timer);
        cancelAnimationFrame(animation);
        const old = video;
        const card = active;
        active = video = undefined;
        generation++;
        clearTimeout(recovery);
        if (!old || !card) return;
        old.oncanplay = old.onplaying = old.onerror = old.onloadedmetadata = old.onended = old.onpause = null;
        old.pause();
        if (keepFrame) freeze(card, old);
        delete old.dataset.playing;
        delete old.dataset.blocked;
        old.remove();
        old.removeAttribute('src');
        old.load();
    }

    function choose(last?: Card) {
        if (active || stopped || document.hidden || reduced.matches) return;
        if (hovered && !failed.has(hovered)) return start(hovered, 180);
        if (!autoplay || scrolling) return;
        const eligible = [...visible].filter(card => !failed.has(card));
        let choices = eligible.filter(card => !played.has(card));
        if (!choices.length) {
            played.clear();
            choices = eligible.filter(card => card !== last);
            if (!choices.length) choices = eligible;
        }
        if (choices.length) start(choices[Math.floor(Math.random() * choices.length)], 0);
    }

    function start(card: Card, delay: number) {
        active = card;
        if (delay) {
            timer = window.setTimeout(() => start(card, 0), delay);
            return;
        }
        video = player;
        const token = ++generation;
        player.poster = card.querySelector('img')!.src;
        const frame = card.querySelector('canvas');
        const poster = Number(card.dataset.previewStart);
        const resume = Number(frame?.dataset.resume ?? poster);
        // Measure progress relative to the poster. Crossing zero means a full
        // cycle even when playback resumed on the other side of the MP4 boundary.
        const phase = (time: number) => (time - poster + 7) % 7;
        let previous = phase(resume);
        function check() {
            if (token !== generation) return;
            const current = phase(player.currentTime);
            if (previous - current > 3.5) {
                played.add(card);
                if (!hovered && [...visible].some(other => other !== card && !failed.has(other))) {
                    stop(false);
                    choose(card);
                    return;
                }
            }
            previous = current;
            animation = requestAnimationFrame(check);
        }
        function fail() {
            if (token !== generation) return;
            failed.add(card);
            stop(false);
            choose();
        }
        player.onerror = fail;
        player.onplaying = () => {
            if (token !== generation) return;
            clearTimeout(recovery);
            delete player.dataset.blocked;
            player.dataset.playing = 'true';
            if (frame?.isConnected) discard(frame);
            cancelAnimationFrame(animation);
            if (autoplay) check();
        };
        player.preload = 'auto';
        player.onloadedmetadata = () => {
            if (token !== generation) return;
            player.currentTime = resume;
        };
        // Some phones defer metadata until play() is requested. Keep the
        // poster or frozen canvas visible while the inline video starts.
        card.prepend(player);
        player.src = card.dataset.preview!;
        let retried = false;
        function recover() {
            if (token !== generation || !player.paused || document.hidden || retried) return;
            retried = true;
            clearTimeout(recovery);
            recovery = window.setTimeout(retryPaused, 200);
        }
        player.onpause = recover;
        player.oncanplay = () => {
            player.oncanplay = null;
            if (token === generation && autoplay && !player.dataset.blocked) retryPaused();
        };
        player.onended = () => {
            if (!player.ended || token !== generation) return;
            player.currentTime = 0;
            retryPaused();
        };
        player.play().catch(error => {
            if (token !== generation) return;
            if (error.name === 'AbortError') recover();
            else if (error.name === 'NotAllowedError') {
                if (player.paused) player.dataset.blocked = 'true';
            } else fail();
        });
    }

    function retryPaused() {
        if (!video || document.hidden || reduced.matches || stopped) return;
        if (video.paused) void video.play().catch(() => { /* Retry on the next user gesture. */ });
    }

    function prioritize(card: Card) {
        hovered = card;
        if (active && active !== card) stop();
    }

    function rememberCursor(event: PointerEvent | WheelEvent) {
        cursor = hover.matches && !('pointerType' in event && event.pointerType === 'touch')
            ? { x: event.clientX, y: event.clientY } : undefined;
    }

    function finishScroll() {
        scrolling = 0;
        // A stationary pointer may have entered a new card during the scroll delay.
        if (cursor && hover.matches && !stopped && !document.hidden && !reduced.matches) {
            const card = document.elementFromPoint(cursor.x, cursor.y)?.closest<Card>('a[data-preview]');
            if (card && !failed.has(card)) prioritize(card);
        }
        retryPaused();
        choose();
    }

    if (autoplay) {
        document.addEventListener('pointermove', rememberCursor, { passive: true });
        document.addEventListener('wheel', rememberCursor, { passive: true });
        document.addEventListener('pointerleave', () => { cursor = undefined; });
        document.addEventListener('touchstart', () => { cursor = undefined; }, { passive: true });
        const onGesture = () => {
            if (!active && scrolling) {
                clearTimeout(scrolling);
                finishScroll();
            } else retryPaused();
        };
        document.addEventListener('pointerup', onGesture);
        document.addEventListener('touchend', onGesture, { passive: true });
    }

    const observer = autoplay ? new IntersectionObserver(entries => {
        for (const entry of entries) {
            const card = entry.target as Card;
            if (entry.intersectionRatio >= 0.6) visible.add(card);
            else {
                visible.delete(card);
                if (active === card && hovered !== card) stop();
            }
        }
        choose();
    }, { threshold: 0.6 }) : undefined;

    if (autoplay) window.addEventListener('scroll', () => {
        hovered = undefined;
        if (active && !visible.has(active)) stop();
        clearTimeout(scrolling);
        scrolling = window.setTimeout(finishScroll, 200);
    }, { passive: true });

    function suspend() {
        cursor = undefined;
        hovered = undefined;
        stop();
    }
    document.addEventListener('keydown', event => {
        if (event.key === 'Escape') {
            stopped = true;
            suspend();
        }
    });
    reduced.addEventListener('change', () => reduced.matches ? suspend() : choose());
    document.addEventListener('visibilitychange', () => document.hidden ? suspend() : choose());
    window.addEventListener('pagehide', suspend);
    window.addEventListener('pageshow', () => choose());

    return (card: Card) => {
        observer?.observe(card);
        card.addEventListener('pointerenter', event => {
            rememberCursor(event);
            if (!hover.matches || event.pointerType === 'touch' || reduced.matches || document.hidden || scrolling) return;
            stopped = false;
            failed.delete(card);
            prioritize(card);
            choose();
        });
        card.addEventListener('pointerleave', () => {
            if (hovered !== card) return;
            hovered = undefined;
            stop();
            choose();
        });
    };
}
