import { useState } from 'react';

export default function PeopleField({ prefix, initial, suggestions, onEdit }: {
    prefix: 'photo' | 'clip'; initial: string[]; suggestions: string[]; onEdit?: () => void;
}) {
    const [people, setPeople] = useState(initial);
    const [person, setPerson] = useState('');

    function addPerson() {
        const name = person.trim();
        if (!name) return;
        onEdit?.();
        setPeople((names) => names.includes(name) ? names : [...names, name]);
        setPerson('');
    }
    return (
        <div className="select-field">
            <label htmlFor={prefix + "-person"}>People (optional)</label>
            <div className="actions">
                <input id={prefix + "-person"} name="pending_person" list={prefix + "-people-names"}
                    placeholder="First and last name" maxLength={160} value={person}
                    onChange={(event) => setPerson(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                        event.preventDefault();
                        addPerson();
                    }} />
                <datalist id={prefix + "-people-names"}>
                    {suggestions.map((name) => <option key={name} value={name} />)}
                </datalist>
                <button type="button" onClick={addPerson} disabled={!person.trim()}>Add person</button>
            </div>
            {people.length > 0 && <ul>
                {people.map((name) => <li key={name}>
                    <input type="hidden" name="person" value={name} />
                    {name} <button type="button" aria-label={`Remove ${name}`}
                        onClick={() => { onEdit?.(); setPeople(names => names.filter(item => item !== name)); }}>Remove</button>
                </li>)}
            </ul>}
        </div>
    );
}
