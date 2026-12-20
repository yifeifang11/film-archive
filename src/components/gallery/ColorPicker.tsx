import { useEffect, useRef, useState } from 'react';
import { ColorThumb, ColorWheel, ColorWheelTrack, parseColor } from 'react-aria-components';

const hexPattern = '#?[0-9A-Fa-f]{6}';
const validHex = new RegExp(`^${hexPattern}$`);
const initialSwatch = '#F5C518';

export default function ColorPicker({ initialColor }: { initialColor?: string }) {
    const [hex, setHex] = useState(initialColor ? `#${initialColor.toUpperCase()}` : '');
    const [color, setColor] = useState(() => parseColor(hex || initialSwatch).toFormat('hsl'));
    const details = useRef<HTMLDetailsElement>(null);
    const summary = useRef<HTMLElement>(null);

    // Wheel changes and Clear color update React state without a native input change.
    const hasColor = !!hex.trim();
    useEffect(() => {
        details.current?.dispatchEvent(new Event('gallery-color-change', { bubbles: true }));
    }, [hasColor]);

    function selectColor(value: typeof color) {
        setColor(value);
        setHex(value.toString('hex'));
    }

    function enterHex(value: string) {
        setHex(value);
        if (validHex.test(value)) {
            setColor(parseColor(`#${value.replace(/^#/, '')}`).toFormat('hsl'));
        }
    }

    function closePicker() {
        if (details.current) details.current.open = false;
        summary.current?.focus();
    }

    return (
        <details className="color-picker" ref={details} onKeyDown={(event) => {
            if (event.key === 'Escape' && details.current?.open) closePicker();
        }}>
            <summary ref={summary}>
                {validHex.test(hex) && <span className="picker-swatch" style={{ backgroundColor: color.toString('hex') }} aria-hidden="true" />}
                {validHex.test(hex) ? `Color: #${hex.replace(/^#/, '').toUpperCase()}` : 'Any color'}
            </summary>
            <div className="color-picker-panel">
                <ColorWheel aria-label="Hue" innerRadius={42} outerRadius={64} value={color} onChange={selectColor}>
                    <ColorWheelTrack />
                    <ColorThumb />
                </ColorWheel>
                <label className="color-picker-range">
                    Saturation
                    <input type="range" min="0" max="100" value={color.getChannelValue('saturation')}
                        onChange={(event) => selectColor(color.withChannelValue('saturation', event.target.valueAsNumber))} />
                </label>
                <label className="color-picker-range">
                    Lightness
                    <input type="range" min="0" max="100" value={color.getChannelValue('lightness')}
                        onChange={(event) => selectColor(color.withChannelValue('lightness', event.target.valueAsNumber))} />
                </label>
                <label className="color-picker-hex">
                    Hex code
                    <input name="color" value={hex} onChange={(event) => enterHex(event.target.value)}
                        placeholder="#8A2432" pattern={hexPattern} title="Enter six hexadecimal digits, with an optional #."
                        onInvalid={() => { if (details.current) details.current.open = true; }}
                        autoComplete="off" spellCheck={false} />
                </label>
                <div className="color-picker-actions">
                    <button type="button" onClick={() => setHex('')} disabled={!hex}>Clear color</button>
                    <button type="button" onClick={closePicker}>Done</button>
                </div>
            </div>
        </details>
    );
}
