import { useId, useState } from 'react';
import type { City } from '../../lib/clips/city';
import cityUrl from './cities.bin?url';

type Entry = [string,string,string,string,string];
const normalize = (value: string) => value.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
let rows: Entry[] | undefined;
let loading: Promise<void> | undefined;
let recent: City[] = [];

async function load() {
    const response = await fetch(cityUrl);
    if (!response.ok || !response.body) throw new Error('City data unavailable');
    const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
    const data: Entry[] = await new Response(stream).json();
    rows = data.map(([name,ascii,region,country,zone]) =>
        [name,normalize(ascii || name),region,country,zone]);
}

function suggestions(query: string) {
    const term = normalize(query);
    if (!term) return recent;
    const matches: City[] = [];
    const countries = new Intl.DisplayNames(['en'],{type:'region'});
    for (const [name,key,region,country,zone] of rows ?? []) {
        if (!key.startsWith(term) && !name.toLowerCase().startsWith(term)) continue;
        const label = [...new Set([name,region,countries.of(country)].filter(Boolean))].join(', ');
        if (!matches.some(c => c.label === label && c.zone === zone)) matches.push({label,zone});
        if (matches.length === 8) break;
    }
    return matches;
}

export default function CityField({city,onSelect}: {city: City | null; onSelect: (city: City | null) => void}) {
    const id = useId();
    const [query,setQuery] = useState('');
    const [open,setOpen] = useState(false);
    const [active,setActive] = useState(-1);
    const [state,setState] = useState(rows ? 'ready' : 'idle');
    const options = open ? suggestions(query) : [];
    function choose(value: City | null) {
        if (value) recent = [value,...recent.filter(item => item.label !== value.label)].slice(0,5);
        setQuery('');
        setActive(-1);
        setOpen(false);
        onSelect(value);
    }
    function focus() {
        setOpen(true);
        if (rows) return setState('ready');
        setState('loading');
        loading ??= load();
        loading.then(() => setState('ready'),() => { loading = undefined; setState('error'); });
    }
    return <div className="city-field">
        <label htmlFor={id}>Filming city (visible to clip viewers)</label>
        {city && <div className="actions">
            <span>{city.label} · {city.zone}</span>
            <button type="button" onClick={() => choose(null)}>Clear city</button>
        </div>}
        <input id={id} role="combobox" autoComplete="off" aria-autocomplete="list"
            aria-expanded={options.length > 0} aria-controls={id + '-list'}
            aria-activedescendant={options[active] ? id + '-' + active : undefined}
            placeholder={city ? 'Search for a different city' : 'Search for a city'}
            value={query} onFocus={focus} onBlur={() => { setOpen(false); setActive(-1); setQuery(''); }}
            onChange={event => { event.stopPropagation(); setQuery(event.target.value); setActive(-1); setOpen(true); }}
            onKeyDown={event => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === 'Escape') { setOpen(false); setQuery(''); setActive(-1); }
                if (event.key === 'Enter') {
                    event.preventDefault();
                    if (options[active]) choose(options[active]);
                }
                if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault();
                    setOpen(true);
                    setActive(event.key === 'ArrowDown' ? Math.min(active + 1,options.length - 1) : Math.max(0,active - 1));
                }
            }} />
        <div role="listbox" id={id + '-list'} aria-label="Cities" hidden={!options.length}>
            {options.map((item,i) => <div role="option" key={item.label + item.zone} id={id + '-' + i}
                aria-selected={active === i} onMouseDown={event => event.preventDefault()}
                onClick={() => choose(item)}>{item.label}</div>)}
        </div>
        <small role="status">{open && (state === 'error' ? 'Could not load cities. Refocus to retry. ' :
            state === 'loading' ? 'Loading cities… ' : query && !options.length ? 'No matching city. ' : '')}
            City data from <a href="https://www.geonames.org/">GeoNames</a> · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>
        </small>
    </div>;
}
