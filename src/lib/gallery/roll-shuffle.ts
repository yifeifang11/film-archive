const hoverDelay = 1000;
const shuffleDuration = 460;
const cyclePause = 760;
const scrollIdleDelay = 200;
const handoff = 0.52;
const naturalEase = 'cubic-bezier(0.45, 0, 0.24, 1)';
const openClip = 'inset(-16px)';

function getExit(stack: HTMLElement) {
    const rect = stack.getBoundingClientRect();
    const viewport = document.documentElement;
    const directions = [
        { axis: 'x', sign: 1, space: viewport.clientWidth - rect.right, length: rect.width },
        { axis: 'x', sign: -1, space: rect.left, length: rect.width },
        { axis: 'y', sign: 1, space: viewport.clientHeight - rect.bottom, length: rect.height },
        { axis: 'y', sign: -1, space: rect.top, length: rect.height },
    ].map((direction) => {
        // Leave room for the print's shadow, tilt, and the layers already fanned out behind it.
        const travel = Math.max(0, Math.min(direction.space - 16, direction.length + 16));
        return { ...direction, travel, clearsStack: travel >= direction.length + 16 };
    });

    const clear = directions.filter(({ clearsStack }) => clearsStack).sort((a, b) => b.space - a.space);
    const exit = clear.find(({ axis }) => axis === 'x') ?? clear[0]
        ?? directions.sort((a, b) => b.travel / b.length - a.travel / a.length)[0];
    const crossSpace = exit.axis === 'x'
        ? Math.min(rect.top, viewport.clientHeight - rect.bottom)
        : Math.min(rect.left, viewport.clientWidth - rect.right);
    const tilt = exit.clearsStack && crossSpace > 16 ? exit.sign * 2 : 0;
    const displacement = exit.sign * exit.travel;
    const x = exit.axis === 'x' ? displacement : 0;
    const y = exit.axis === 'y' ? displacement : 0;
    const insets = [-16, -16, -16, -16];
    if (!exit.clearsStack) {
        // Where a full exit won't fit, let the next print cover the outgoing one
        // before lowering its layer. Only the exposed edge is visible at the handoff.
        const coveredEdge = exit.axis === 'x' ? (exit.sign > 0 ? 3 : 1) : (exit.sign > 0 ? 0 : 2);
        insets[coveredEdge] = exit.length - exit.travel + 12;
    }
    return {
        transform: `translate(${x}px, ${y}px) rotate(${tilt}deg)`,
        clipPath: exit.clearsStack ? 'none' : `inset(${insets.map((value) => `${value}px`).join(' ')})`,
    };
}

export function startRollShuffle(stack: HTMLElement, reducedMotion: MediaQueryList) {
    let photos = Array.from(stack.querySelectorAll('img'));
    if (photos.length < 2) return;

    const styles = getComputedStyle(stack);
    const poses = ['--stack-front', '--stack-second', '--stack-third', '--stack-back']
        .map((name) => styles.getPropertyValue(name).trim());
    const pose = (slot: number) => poses[Math.min(slot, poses.length - 1)];
    function settle() {
        photos.forEach((photo, slot) => {
            photo.style.transform = pose(slot);
            photo.style.zIndex = String(photos.length - slot);
        });
    }
    settle();

    let hovered = false;
    let hoveredAt = 0;
    let touchId: number | undefined;
    let scrolling = false;
    let scrollTimer: number | undefined;
    let timer: number | undefined;
    let moving = false;
    const timing = { duration: shuffleDuration, fill: 'both' } as const;

    const touchActive = () => touchId !== undefined || scrolling;

    function schedule(delay = 0) {
        if ((!hovered && !touchActive()) || moving || reducedMotion.matches) return;
        window.clearTimeout(timer);
        const wait = touchActive() ? delay : Math.max(delay, hoveredAt + hoverDelay - performance.now());
        timer = window.setTimeout(() => void shuffle(), wait);
    }

    async function shuffle() {
        if ((!hovered && !touchActive()) || moving || reducedMotion.matches) return;
        moving = true;
        stack.dataset.shuffling = '';
        const [front, ...behind] = photos;
        const exit = getExit(stack);
        const clip = exit.clipPath === 'none' ? 'none' : openClip;
        const slide = front.animate([
            { offset: 0, transform: pose(0), clipPath: clip, easing: naturalEase },
            { offset: handoff, ...exit, easing: naturalEase },
            { offset: 1, transform: pose(photos.length - 1), clipPath: clip },
        ], timing);
        const layer = front.animate([
            { offset: 0, zIndex: photos.length, easing: 'step-end' },
            { offset: handoff, zIndex: 0 },
            { offset: 1, zIndex: 0 },
        ], timing);
        const advances = behind.flatMap((photo, slot) => {
            if (pose(slot + 1) === pose(slot)) return [];
            return [photo.animate([
                { offset: 0, transform: pose(slot + 1) },
                { offset: 0.12, transform: pose(slot + 1), easing: naturalEase },
                { offset: 0.8, transform: pose(slot) },
                { offset: 1, transform: pose(slot) },
            ], timing)];
        });
        const animations = [slide, layer, ...advances];
        await Promise.allSettled(animations.map((animation) => animation.finished));
        photos = [...behind, front];
        settle();
        animations.forEach((animation) => animation.cancel());
        delete stack.dataset.shuffling;
        moving = false;
        schedule(cyclePause);
    }

    function stopScrolling() {
        scrolling = false;
        window.clearTimeout(scrollTimer);
        if (touchId === undefined) window.removeEventListener('scroll', trackScroll);
        if (!hovered && !touchActive()) window.clearTimeout(timer);
    }

    function trackScroll() {
        scrolling = true;
        window.clearTimeout(scrollTimer);
        scrollTimer = window.setTimeout(stopScrolling, scrollIdleDelay);
    }

    stack.addEventListener('touchstart', (event) => {
        if (event.touches.length !== 1) return;
        stopScrolling();
        touchId = event.changedTouches[0].identifier;
        window.addEventListener('scroll', trackScroll, { passive: true });
        void shuffle();
    }, { passive: true });
    stack.addEventListener('pointerenter', (event) => {
        if (event.pointerType === 'touch') return;
        hovered = true;
        hoveredAt = performance.now();
        schedule();
    });
    const stopHover = (event: PointerEvent) => {
        if (event.pointerType === 'touch') return;
        hovered = false;
        if (!touchActive()) window.clearTimeout(timer);
    };
    const stopTouch = (event: TouchEvent) => {
        if (touchId === undefined || !Array.from(event.changedTouches).some(({ identifier }) => identifier === touchId)) return;
        touchId = undefined;
        if (scrolling) return;
        window.removeEventListener('scroll', trackScroll);
        window.clearTimeout(timer);
        schedule();
    };
    stack.addEventListener('pointerleave', stopHover);
    stack.addEventListener('pointercancel', stopHover);
    stack.addEventListener('touchend', stopTouch, { passive: true });
    stack.addEventListener('touchcancel', stopTouch, { passive: true });
}
