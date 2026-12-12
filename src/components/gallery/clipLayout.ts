const templates = [
    { name: 'A', count: 1, weight: 15 },
    { name: 'B', count: 3, weight: 15 },
    { name: 'C', count: 4, weight: 5 },
    { name: 'D', count: 2, weight: 20 },
    { name: 'E', count: 3, weight: 15 },
    { name: 'F', count: 4, weight: 15 },
    { name: 'G', count: 2, weight: 15 },
] as const;

export function createClipLayout() {
    let previous = '';
    let side = '';
    let streak = 0;
    let alignment = '';

    return function rows(month: string, count: number) {
        // Seed each month independently of clip metadata and browser size.
        let seed = Math.imul(Number(month.replace('-', '')), 0x9e3779b1);
        function draw() {
            seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
            return seed / 2 ** 32;
        }

        const result = [];
        for (let start = 0; start < count;) {
            const remaining = count - start;
            const choices = templates.filter(t => t.count <= remaining && t.name !== previous
                && !(remaining === 2 && t.name === 'A'));
            let ticket = draw() * choices.reduce((sum, t) => sum + t.weight, 0);
            // A single remaining clip always fits A, including consecutive single-clip months.
            const template = choices.find(t => (ticket -= t.weight) < 0) ?? templates[0];
            previous = template.name;
            if (previous !== 'B' && previous !== 'C') {
                const next = streak === 2 ? (side === 'right' ? 'left' : 'right')
                    : draw() < 0.5 ? 'left' : 'right';
                streak = side === next ? streak + 1 : 1;
                side = next;
            }
            if (previous === 'G') {
                const positions = ['start', 'center', 'end'].filter(p => p !== alignment);
                alignment = positions[Math.floor(draw() * positions.length)];
            }
            result.push({ start, end: start + template.count, name: previous, side, alignment });
            start += template.count;
        }
        return result;
    };
}
