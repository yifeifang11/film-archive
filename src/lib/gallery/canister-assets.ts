export interface CanisterAsset {
    image: string;
    width: number;
    height: number;
    exit: { x: number; y: number };
    collision: { left: number; right: number; top: number; bottom: number; spindleWidth: number };
    edge: string;
    filmColor?: string;
}

export const genericCanister: CanisterAsset = {
    image: '/canisters/generic.png', width: 354, height: 640,
    exit: { x: 0.96, y: 0.54 },
    collision: { left: 0.03, right: 0.97, top: 0.1, bottom: 0.99, spindleWidth: 0.43 },
    edge: 'SAFETY FILM',
};

const gold: CanisterAsset = {
    image: '/canisters/kodak-gold-200.png', width: 565, height: 1022,
    exit: { x: 0.965, y: 0.545 },
    collision: { left: 0.018, right: 0.979, top: 0.091, bottom: 0.994, spindleWidth: 0.43 },
    edge: 'KODAK GOLD 200',
};

const ultraMax: CanisterAsset = {
    image: '/canisters/kodak-ultramax-400.png', width: 555, height: 1065,
    exit: { x: 0.966, y: 0.546 },
    collision: { left: 0.028, right: 0.978, top: 0.105, bottom: 0.988, spindleWidth: 0.44 },
    edge: 'KODAK ULTRAMAX 400',
};

const byId: Record<string, CanisterAsset> = {
    '131ed7d9-50d1-46ed-8167-342b83007f74': gold,
};

// Local catalogs and new entries can have different IDs for the same stock.
const byStock: Record<string, CanisterAsset> = {
    'kodak:gold:200': gold,
    'kodak:ultramax:400': ultraMax,
};

export function canisterForStock(id: string, manufacturer: string, name: string, iso: number, format: string) {
    const brand = manufacturer.trim().toLowerCase();
    const stock = name.trim().toLowerCase().replace(/^kodak\s+|\s+\d+$/g, '').replace(/\s+/g, '');
    const is35mm = /^(?:35\s*mm|135)$/i.test(format.trim());
    return byId[id] ?? (is35mm ? byStock[`${brand}:${stock}:${iso}`] : undefined) ?? genericCanister;
}
