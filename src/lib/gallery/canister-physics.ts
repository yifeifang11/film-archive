import Matter from 'matter-js';
import type { CanisterAsset } from './canister-assets';

const { Bodies, Body, Composite, Sleeping } = Matter;
export const physicsStep = 1000 / 60;
const wallThickness = 72;
const inset = 5;

export interface Canister {
    element: HTMLAnchorElement;
    asset: CanisterAsset;
    template: HTMLTemplateElement;
}

export interface PhysicalCanister extends Canister {
    body: Matter.Body;
    width: number;
    height: number;
    origin: Matter.Vector;
}

export function canisterHeight(width: number, height: number, count: number) {
    return Math.min(192, height * 0.39, width * 0.42, Math.max(24, Math.sqrt(width * height * 0.62 / count)));
}

export function createCanister(canister: Canister, height: number): PhysicalCanister {
    const { asset } = canister;
    const width = height * asset.width / asset.height;
    const { left, right, top, bottom, spindleWidth } = asset.collision;
    const barrel = Bodies.rectangle(width * (left + right) / 2, height * (top + bottom) / 2,
        width * (right - left), height * (bottom - top), { chamfer: { radius: width * 0.075 } });
    const spindle = Bodies.rectangle(width * (left + right) / 2, height * top * 0.58,
        width * spindleWidth, height * top * 1.16, { chamfer: { radius: width * 0.045 } });
    const body = Body.create({
        parts: [barrel, spindle], restitution: 0.24, friction: 0.23, frictionAir: 0.021,
        frictionStatic: 0.38, sleepThreshold: 45,
    });
    const origin = { ...body.position };
    canister.element.style.width = `${width}px`;
    canister.element.style.height = `${height}px`;
    return { ...canister, body, width, height, origin };
}

export function resizeCanister(canister: PhysicalCanister, height: number) {
    const scale = height / canister.height;
    Body.scale(canister.body, scale, scale);
    canister.width *= scale;
    canister.height = height;
    canister.origin.x *= scale;
    canister.origin.y *= scale;
    canister.element.style.width = `${canister.width}px`;
    canister.element.style.height = `${height}px`;
}

export function spawnCanisters(canisters: PhysicalCanister[], width: number) {
    if (!canisters.length) return;
    const spacing = canisters[0].height * 1.24;
    const lanes = Math.max(1, Math.floor((width - inset * 2) / spacing));
    const laneWidth = (width - inset * 2) / lanes;
    const lanesInOrder = Array.from({ length: lanes }, (_, index) => index);
    for (let i = lanes - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [lanesInOrder[i], lanesInOrder[j]] = [lanesInOrder[j], lanesInOrder[i]];
    }
    canisters.forEach(({ body, element }, index) => {
        const x = inset + (lanesInOrder[index % lanes] + 0.5) * laneWidth + (Math.random() - 0.5) * laneWidth * 0.28;
        const y = -spacing * (0.58 + Math.floor(index / lanes) * 1.15 + Math.random() * 0.22);
        Body.setPosition(body, { x, y });
        Body.setAngle(body, (Math.random() - 0.5) * 0.52);
        Body.setAngularVelocity(body, (Math.random() - 0.5) * 0.073);
        element.dataset.spawning = '';
        element.tabIndex = -1;
    });
}

export function addWalls(world: Matter.Composite, width: number, height: number) {
    // Extend the side walls above the visible area so airborne rolls return to it.
    const top = -10000;
    const half = wallThickness / 2;
    const bottom = height - inset;
    const options = { isStatic: true, friction: 0.25 };
    const walls = [
        Bodies.rectangle(inset - half, (top + bottom) / 2, wallThickness, bottom - top + wallThickness * 2, options),
        Bodies.rectangle(width - inset + half, (top + bottom) / 2, wallThickness, bottom - top + wallThickness * 2, options),
        Bodies.rectangle(width / 2, bottom + half, width + wallThickness * 2, wallThickness, options),
    ];
    Composite.add(world, walls);
    return walls;
}

export function keepInside(body: Matter.Body, width: number, height: number) {
    const { min, max } = body.bounds;
    const dx = min.x < inset ? inset - min.x : Math.min(0, width - inset - max.x);
    const dy = Math.min(0, height - inset - max.y);
    if (dx || dy) {
        Body.translate(body, { x: dx, y: dy });
        Body.setVelocity(body, { x: dx ? 0 : body.velocity.x, y: dy ? 0 : body.velocity.y });
        Sleeping.set(body, false);
    }
}

export function renderCanister({ body, origin, element }: PhysicalCanister) {
    const { x, y } = body.position;
    element.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) rotate(${body.angle.toFixed(4)}rad) translate(${-origin.x}px, ${-origin.y}px)`;
}

export function steerCanister(body: Matter.Body, target: Matter.Vector, gravity: Matter.Gravity) {
    const dx = target.x - body.position.x;
    const dy = target.y - body.position.y;
    const velocity = Body.getVelocity(body);
    const upright = Math.atan2(Math.sin(body.angle), Math.cos(body.angle));
    const spin = Body.getAngularVelocity(body);
    const ax = dx * 0.036 - velocity.x * 0.34;
    const ay = dy * 0.036 - velocity.y * 0.34;
    const magnitude = Math.max(1, Math.hypot(ax, ay) / 1.55);
    const impulseScale = 1 / physicsStep ** 2;
    Sleeping.set(body, false);
    Body.applyForce(body, body.position, {
        x: body.mass * (ax / magnitude * impulseScale - gravity.x * gravity.scale),
        y: body.mass * (ay / magnitude * impulseScale - gravity.y * gravity.scale),
    });
    const torque = Math.max(-0.038, Math.min(0.038, -upright * 0.055 - spin * 0.38));
    body.torque += body.inertia * torque * impulseScale;
    return Math.hypot(dx, dy) < 1.2 && Math.hypot(velocity.x, velocity.y) < 0.35
        && Math.abs(upright) < 0.02 && Math.abs(spin) < 0.012;
}
