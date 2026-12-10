import Matter from 'matter-js';
import type { CanisterAsset } from './canister-assets';
import {
    addWalls, canisterHeight, createCanister, keepInside, physicsStep, renderCanister,
    resizeCanister, spawnCanisters, steerCanister,
} from './canister-physics';
import type { Canister, PhysicalCanister } from './canister-physics';

const { Body, Composite, Constraint, Engine, Sleeping } = Matter;
type Phase = 'initializing' | 'falling' | 'idle' | 'dragging' | 'focusing' | 'opening' | 'open' | 'closing';
type Selection = { canister: Canister; keyboard: boolean };

const revealDuration = 700;
const dragThreshold = 6;
const clamp = (value: number, min: number, max: number) => Math.min(Math.max(min, value), Math.max(min, max));

function loadImage(src: string) {
    const image = new Image();
    image.src = src;
    return image.decode().then(() => true, () => false);
}

export function mountCanisterArchive(scene: HTMLElement) {
    const stage = scene.querySelector<HTMLElement>('[data-canister-stage]')!;
    const fallback: CanisterAsset = JSON.parse(scene.dataset.fallback!);
    const canisters: Canister[] = [...stage.querySelectorAll<HTMLAnchorElement>('[data-canister]')].map((element) => ({
        element,
        asset: JSON.parse(element.dataset.canister!),
        template: element.nextElementSibling as HTMLTemplateElement,
    }));
    const maxPreviewFrames = Math.max(0, ...canisters.map(({ template }) =>
        template.content.querySelectorAll('.film-frames li').length));
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const events = new AbortController();
    const options = { signal: events.signal };
    let engine: Matter.Engine | undefined;
    let actors = new Map<Canister, PhysicalCanister>();
    let walls: Matter.Body[] = [];
    let width = 0;
    let height = 0;
    let entrance = false;
    let frame = 0;
    let previousTime = 0;
    let accumulated = 0;
    let phase: Phase = 'initializing';
    let selection: Selection | undefined;
    let pending: Selection | undefined;
    let preview: HTMLElement | undefined;
    let strip: HTMLElement | undefined;
    let animations: Animation[] = [];
    let target: Matter.Vector | undefined;
    let approach: Matter.Vector[] = [];
    let stalledFrames = 0;
    let filmOffset: Matter.Vector | undefined;
    let backgroundPress = false;
    let press: {
        id: number;
        canister: Canister;
        x: number;
        y: number;
        moved: boolean;
        joint?: Matter.Constraint;
    } | undefined;

    function setPhase(next: Phase) {
        phase = next;
        stage.dataset.state = next;
    }

    function wake() {
        if (!engine || frame || document.hidden || events.signal.aborted) return;
        previousTime = 0;
        accumulated = physicsStep;
        frame = requestAnimationFrame(tick);
    }

    function sleep() {
        cancelAnimationFrame(frame);
        frame = 0;
    }

    function tick(time: number) {
        if (!engine) return;
        accumulated += previousTime ? Math.min(physicsStep * 3, time - previousTime) : 0;
        previousTime = time;
        while (accumulated >= physicsStep) {
            if (phase === 'focusing' && selection && target) {
                const actor = actors.get(selection.canister)!;
                const point = approach[0] ?? target;
                const arrived = steerCanister(actor.body, point, engine.gravity);
                const distance = Math.hypot(actor.body.position.x - point.x, actor.body.position.y - point.y);
                if (approach.length && distance < 9) approach.shift();
                else if (!approach.length && arrived) {
                    Body.setStatic(actor.body, true);
                    placePreview(actor);
                    void reveal(true);
                } else if (!approach.length) {
                    stalledFrames = Body.getSpeed(actor.body) < 0.4 ? stalledFrames + 1 : 0;
                    if (stalledFrames === 28) routeAbovePile(actor, target);
                }
            }
            Engine.update(engine, physicsStep);
            accumulated -= physicsStep;
        }

        if (entrance) {
            let stillEntering = false;
            for (const { body, element } of actors.values()) {
                if (body.bounds.max.y > 0) element.removeAttribute('data-spawning');
                if (body.bounds.min.y < 0) stillEntering = true;
                else if (element.tabIndex < 0) element.removeAttribute('tabindex');
            }
            if (!stillEntering) {
                entrance = false;
                if (phase === 'falling') setPhase('idle');
            }
        }
        for (const actor of actors.values()) renderCanister(actor);

        frame = entrance || phase === 'focusing' || phase === 'dragging'
            || [...actors.values()].some(({ body }) => !body.isSleeping && !body.isStatic)
            ? requestAnimationFrame(tick) : 0;
    }

    function resetWalls() {
        if (!engine) return;
        for (const wall of walls) Composite.remove(engine.world, wall);
        walls = addWalls(engine.world, width, height);
    }

    function routeAbovePile(actor: PhysicalCanister, destination: Matter.Vector) {
        const { body, origin } = actor;
        const x = clamp(body.position.x, origin.x + 6, width - actor.width + origin.x - 6);
        const y = Math.max(origin.y + 8, Math.min(body.position.y, destination.y - actor.height * 0.72));
        approach = [{ x, y }, { x: destination.x, y }];
        stalledFrames = 0;
    }

    function sizePreview() {
        if (!preview || !strip || !selection) return;
        const actor = actors.get(selection.canister);
        const continuation = preview.querySelector<HTMLElement>('[data-film-continuation]')!;
        const firstRow = strip.querySelector<HTMLOListElement>('.film-frames')!;
        const secondRow = continuation.querySelector<HTMLOListElement>('.film-frames')!;
        const frames = [...firstRow.children, ...secondRow.children] as HTMLLIElement[];
        const compact = sceneScale('--canister-scale') < 1;
        const wraps = compact && frames.length > 2;
        const canisterWidth = compact
            ? Math.max(0, ...Array.from(actors.values(), (item) => item.width))
            : actor?.width ?? 0;
        const availableWidth = Math.max(1, width - canisterWidth - 22);
        const preferredHeight = engine ? clamp(height * 0.28, 64, 145) : 122;
        const frameHeight = Math.min(preferredHeight, 73);
        const capacity = clamp(Math.floor((availableWidth / frameHeight - 1.25) / 0.98), 2, 5);
        const count = Math.min(frames.length, wraps ? 2 : capacity);
        // Join the supplied leader to the base strip at matching sprocket positions.
        const holePitch = 17.42 / 148;
        const stripRatio = (frameCount: number) =>
            947 / 148 - Math.floor((947 / 148 - (frameCount * 0.98 + 1.26)) / holePitch) * holePitch;
        const photoRatio = (frameCount: number) => 0.08 + frameCount * 0.98;
        // Fit the longest row of photos on mobile. The leader can extend past the stage.
        const heightRatio = compact && maxPreviewFrames > 0
            ? photoRatio(Math.min(capacity, maxPreviewFrames))
            : stripRatio(count);
        const filmHeight = Math.min(preferredHeight, availableWidth / heightRatio) * sceneScale('--film-strip-scale');
        const continuationCount = wraps
            ? Math.min(frames.length - count, 3, Math.floor((width / filmHeight - 0.08) / 0.98))
            : 0;
        preview.toggleAttribute('data-wrap', wraps);
        continuation.parentElement!.hidden = !wraps;
        preview.style.setProperty('--film-height', `${filmHeight}px`);
        preview.style.setProperty('--film-wrap-width', `${filmHeight * stripRatio(continuationCount)}px`);
        preview.style.setProperty('--film-stage-width', `${width}px`);
        frames.forEach((photo, index) => {
            const onSecondRow = wraps && index >= count;
            const row = onSecondRow ? secondRow : firstRow;
            if (photo.parentElement !== row) row.append(photo);
            photo.hidden = index >= count + continuationCount;
        });
        const naturalFilmWidth = filmHeight * stripRatio(count);
        const leaderWidth = filmHeight * 1.08;
        let filmWidth = wraps ? width + leaderWidth : naturalFilmWidth;

        if (actor) {
            const { asset, origin } = actor;
            const exit = { x: actor.width * asset.exit.x, y: actor.height * asset.exit.y };
            const visibleStripWidth = compact && count > 0 ? filmHeight * photoRatio(count) : naturalFilmWidth;
            const compositionWidth = Math.max(actor.width, exit.x + visibleStripWidth);
            const left = (width - compositionWidth) / 2;
            const preferredTop = (height - actor.height) * 0.44;
            const top = wraps ? clamp(preferredTop, 0, Math.max(0, height - exit.y - filmHeight * 1.6 - 4)) : preferredTop;
            if (wraps) filmWidth = width - left - exit.x + leaderWidth;
            target = { x: left + origin.x, y: top + origin.y };
            filmOffset = { x: exit.x - origin.x, y: exit.y - origin.y - filmHeight / 2 };
            approach = [];
            stalledFrames = 0;
            if (phase === 'focusing' && actor.body.position.y > target.y + actor.height * 0.25) {
                routeAbovePile(actor, target);
            }
        }
        preview.style.setProperty('--film-width', `${filmWidth}px`);
    }

    function placePreview({ body, origin }: PhysicalCanister) {
        if (!preview || !filmOffset) return;
        const { x, y } = filmOffset;
        const cos = Math.cos(body.angle);
        const sin = Math.sin(body.angle);
        // The strip remains horizontal. Follow the actual settled exit position.
        const halfHeight = parseFloat(preview.style.getPropertyValue('--film-height')) / 2;
        const exitY = y + halfHeight;
        const left = x * cos - exitY * sin;
        const top = x * sin + exitY * cos - halfHeight;
        preview.style.left = `${body.position.x + left}px`;
        preview.style.top = `${body.position.y + top}px`;
        preview.style.setProperty('--film-wrap-left', `${-body.position.x - left}px`);
        preview.style.setProperty('--film-actions-x', `${width / 2 - body.position.x - left}px`);
        preview.style.setProperty('--film-actions-y', `${-origin.x * sin - origin.y * cos - top}px`);
    }

    function finishClose(restoreFocus: boolean) {
        const old = selection;
        const next = pending;
        pending = undefined;
        animations.forEach((animation) => animation.cancel());
        animations = [];
        preview?.remove();
        preview = undefined;
        strip = undefined;
        target = undefined;
        approach = [];
        filmOffset = undefined;
        selection = undefined;
        if (old) {
            old.canister.element.setAttribute('aria-expanded', 'false');
            const actor = actors.get(old.canister);
            if (actor?.body.isStatic) {
                Body.setStatic(actor.body, false);
                Sleeping.set(actor.body, false);
            }
            if (restoreFocus && !next) old.canister.element.focus({ preventScroll: true });
        }
        setPhase(entrance ? 'falling' : 'idle');
        if (next) select(next);
        wake();
    }

    async function reveal(open: boolean) {
        if (!preview || !strip) return;
        const current = preview;
        const restoreFocus = Boolean(selection?.keyboard || current.contains(document.activeElement));
        current.style.visibility = '';
        setPhase(open ? 'opening' : 'closing');
        current.inert = true;
        const hidden = 'translateX(-100%)';
        const visible = 'translateX(0)';
        const easing = 'cubic-bezier(0.3, 0, 0.18, 1)';
        const wraps = current.hasAttribute('data-wrap');
        const timing: KeyframeAnimationOptions = {
            duration: wraps ? revealDuration + 420 : revealDuration,
            direction: open ? 'normal' : 'reverse',
            fill: 'both',
        };
        const turn = revealDuration / (revealDuration + 420);
        const active = [strip.animate([
            { transform: hidden, easing },
            { transform: visible, offset: wraps ? turn : 1 },
            ...(wraps ? [{ transform: visible }] : []),
        ], timing)];
        if (wraps) {
            const continuation = current.querySelector<HTMLElement>('[data-film-continuation]')!;
            active.push(continuation.animate([
                { transform: hidden },
                { transform: hidden, offset: turn, easing },
                { transform: visible },
            ], timing));
        }
        animations = active;

        try {
            await Promise.all(active.map((animation) => animation.finished));
        } catch {
            return;
        }
        if (current !== preview || events.signal.aborted) return;
        if (open) {
            if (phase !== 'opening') return;
            active.forEach((animation) => animation.cancel());
            animations = [];
            showPreview();
            if (pending) void reveal(false);
        } else {
            finishClose(restoreFocus);
        }
    }

    function showPreview() {
        if (!preview) return;
        setPhase('open');
        preview.dataset.open = '';
        preview.inert = false;
        if (selection?.keyboard && !pending) preview.querySelector<HTMLElement>('[data-film-gallery]')?.focus({ preventScroll: true });
    }

    function close(next?: Selection) {
        if (!selection || phase === 'closing') {
            pending = next;
            return;
        }
        pending = next;
        if (!engine || phase === 'focusing') finishClose(Boolean(selection.keyboard || preview?.contains(document.activeElement)));
        else if (phase === 'opening') {
            // Reverse the running reveal from its current position.
            const opening = animations;
            preview!.inert = true;
            setPhase('closing');
            opening.forEach((animation) => animation.reverse());
            void Promise.all(opening.map((animation) => animation.finished)).then(() => {
                if (phase === 'closing' && opening === animations) finishClose(Boolean(selection?.keyboard));
            }, () => {});
        } else void reveal(false);
    }

    function select(next: Selection) {
        if (selection) {
            if (phase === 'closing' && pending?.canister === next.canister) return;
            close(selection.canister === next.canister && phase !== 'closing' ? undefined : next);
            return;
        }
        selection = next;
        next.canister.element.setAttribute('aria-expanded', 'true');
        preview = next.canister.template.content.firstElementChild!.cloneNode(true) as HTMLElement;
        strip = preview.querySelector<HTMLElement>('[data-film-strip]')!;
        preview.inert = true;
        stage.append(preview);
        if (engine) setPhase('focusing');
        sizePreview();
        if (engine) {
            preview.style.visibility = 'hidden';
            wake();
        } else showPreview();
    }

    function sceneScale(property: '--canister-scale' | '--film-strip-scale') {
        return Number(getComputedStyle(stage).getPropertyValue(property).trim() || '1');
    }

    function sizeCanisters(stageWidth: number, stageHeight: number, count: number) {
        return canisterHeight(stageWidth, stageHeight, count) * sceneScale('--canister-scale');
    }

    function handleResize() {
        const nextWidth = stage.clientWidth;
        const nextHeight = stage.clientHeight;
        if (!nextWidth || !nextHeight || (nextWidth === width && nextHeight === height)) return;
        if (engine) {
            release();
            if (selection && phase !== 'focusing') close(pending ?? selection);
            const size = sizeCanisters(nextWidth, nextHeight, actors.size);
            for (const actor of actors.values()) {
                const { body } = actor;
                const wasStatic = body.isStatic;
                if (wasStatic) Body.setStatic(body, false);
                resizeCanister(actor, size);
                Body.setPosition(body, { x: body.position.x * nextWidth / width, y: body.position.y * nextHeight / height });
                keepInside(body, nextWidth, nextHeight);
                if (wasStatic) Body.setStatic(body, true);
                renderCanister(actor);
            }
        }
        width = nextWidth;
        height = nextHeight;
        resetWalls();
        sizePreview();
        if (selection && preview && phase !== 'focusing') {
            const actor = actors.get(selection.canister);
            if (actor) placePreview(actor);
        }
        wake();
    }

    const pointerPosition = (event: PointerEvent) => {
        const rect = stage.getBoundingClientRect();
        return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };

    function release() {
        if (!press) return;
        if (press.joint && engine) {
            Composite.remove(engine.world, press.joint);
            const actor = actors.get(press.canister)!;
            delete actor.element.dataset.dragging;
            const velocity = Body.getVelocity(actor.body);
            const x = clamp(velocity.x, -24, 24);
            const y = Math.min(velocity.y, 24);
            if (x !== velocity.x || y !== velocity.y) Body.setVelocity(actor.body, { x, y });
            setPhase(entrance ? 'falling' : 'idle');
            wake();
        }
        const { id, canister } = press;
        press = undefined;
        if (canister.element.hasPointerCapture(id)) canister.element.releasePointerCapture(id);
    }

    function enableInteractions() {
        for (const canister of canisters) {
            const { element } = canister;
            element.setAttribute('role', 'button');
            element.setAttribute('aria-expanded', 'false');
            element.addEventListener('dragstart', (event) => event.preventDefault(), options);
            element.addEventListener('click', (event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                if (!engine || event.detail === 0) select({ canister, keyboard: event.detail === 0 });
            }, options);
            element.addEventListener('keydown', (event) => {
                if (event.key !== ' ') return;
                event.preventDefault();
                if (!event.repeat) select({ canister, keyboard: true });
            }, options);
            element.addEventListener('pointerdown', (event) => {
                if (!engine || event.button !== 0 || !event.isPrimary || press
                    || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                const { x, y } = pointerPosition(event);
                press = { id: event.pointerId, canister, x, y, moved: false };
                element.setPointerCapture(event.pointerId);
            }, options);
        }

        stage.addEventListener('pointermove', (event) => {
            if (!press || event.pointerId !== press.id || !engine) return;
            const { x, y } = pointerPosition(event);
            if (!press.moved && Math.hypot(x - press.x, y - press.y) < dragThreshold) return;
            if (!press.moved) {
                press.moved = true;
                if (phase !== 'idle' && phase !== 'falling') return;
                const actor = actors.get(press.canister)!;
                const { body } = actor;
                Sleeping.set(body, false);
                press.joint = Constraint.create({
                    bodyB: body,
                    pointB: { x: press.x - body.position.x, y: press.y - body.position.y },
                    pointA: { x, y }, length: 0, stiffness: 0.23, damping: 0.15,
                });
                Composite.add(engine.world, press.joint);
                actor.element.dataset.dragging = '';
                setPhase('dragging');
                wake();
            }
            if (press.joint) {
                press.joint.pointA.x = clamp(x, 7, width - 7);
                press.joint.pointA.y = Math.min(y, height - 7);
            }
        }, options);

        stage.addEventListener('pointerup', (event) => {
            if (!press || event.pointerId !== press.id) return;
            const { x, y } = pointerPosition(event);
            const { canister, moved } = press;
            const clicked = !moved && Math.hypot(x - press.x, y - press.y) < dragThreshold;
            release();
            if (clicked) select({ canister, keyboard: false });
        }, options);
        const cancelPress = (event: PointerEvent) => {
            if (event.pointerId === press?.id) release();
        };
        stage.addEventListener('pointercancel', cancelPress, options);
        stage.addEventListener('lostpointercapture', cancelPress, options);
        stage.addEventListener('pointerdown', (event) => {
            backgroundPress = event.target === stage && event.isPrimary && event.button === 0;
        }, options);
        stage.addEventListener('click', (event) => {
            if ((backgroundPress && event.target === stage) || (event.target as HTMLElement).closest('[data-film-close]')) close();
            backgroundPress = false;
        }, options);
        document.addEventListener('keydown', (event) => {
            if (event.key !== 'Escape') return;
            release();
            if (selection) {
                event.preventDefault();
                close();
            }
        }, options);
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                release();
                sleep();
            } else wake();
        }, options);
    }

    function resetPhysics() {
        release();
        sleep();
        pending = undefined;
        if (selection) finishClose(false);
        sleep();
        if (engine) {
            Composite.clear(engine.world, false, true);
            Engine.clear(engine);
        }
        engine = undefined;
        walls = [];
        actors.clear();
        entrance = false;
        delete stage.dataset.physics;
        for (const { element } of canisters) {
            element.removeAttribute('style');
            element.removeAttribute('tabindex');
            delete element.dataset.spawning;
        }
        setPhase('idle');
    }

    function initPhysics() {
        resetPhysics();
        if (motion.matches) {
            handleResize();
            return;
        }
        stage.dataset.physics = '';
        height = stage.clientHeight;
        width = stage.clientWidth;
        if (!width || !height) {
            delete stage.dataset.physics;
            return;
        }
        engine = Engine.create({ enableSleeping: true, positionIterations: 8, velocityIterations: 6 });
        const size = sizeCanisters(width, height, canisters.length);
        const bodies = canisters.map((canister) => createCanister(canister, size));
        actors = new Map(canisters.map((canister, index) => [canister, bodies[index]]));
        spawnCanisters(bodies, width);
        entrance = true;
        resetWalls();
        Composite.add(engine.world, bodies.map(({ body }) => body));
        for (const actor of bodies) renderCanister(actor);
        setPhase('falling');
        wake();
    }

    const observer = new ResizeObserver(handleResize);
    async function init() {
        if (!motion.matches) stage.dataset.loading = '';
        const paths = new Set(canisters.map(({ asset }) => asset.image));
        const loaded = new Map(await Promise.all([...paths].map(async (path) => [path, await loadImage(path)] as const)));
        if (!loaded.has(fallback.image) && [...loaded.values()].some((available) => !available)) {
            loaded.set(fallback.image, await loadImage(fallback.image));
        }
        if (events.signal.aborted) return;
        delete stage.dataset.loading;
        for (const canister of canisters) {
            if (loaded.get(canister.asset.image)) continue;
            if (!loaded.get(fallback.image)) {
                canister.element.querySelector('img')?.remove();
                canister.element.textContent = canister.element.title;
                continue;
            }
            canister.asset = fallback;
            const image = canister.element.querySelector('img')!;
            image.src = fallback.image;
            image.width = fallback.width;
            image.height = fallback.height;
        }
        enableInteractions();
        if ([...loaded.values()].some(Boolean) && canisters.every(({ asset }) => loaded.get(asset.image))) {
            initPhysics();
            motion.addEventListener('change', initPhysics, options);
        } else {
            handleResize();
            setPhase('idle');
        }
        observer.observe(stage);
    }

    void init();
    return () => {
        events.abort();
        observer.disconnect();
        resetPhysics();
    };
}
