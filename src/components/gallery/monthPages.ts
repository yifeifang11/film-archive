export function setupMonthPages(nav: HTMLElement, cards: HTMLElement, enablePreview: (link: HTMLAnchorElement) => void) {
    const link = nav.querySelector<HTMLAnchorElement>('[data-more]');
    if (!link) return;
    const more = link;

    const key = 'clip-month:' + location.pathname + location.search;
    const detailQuery = cards.querySelector<HTMLAnchorElement>('a[data-preview]')!.search;
    let batches = 1;
    let busy = false;

    async function append(focus: boolean) {
        const response = await fetch(more.href, { redirect: 'error' });
        if (!response.ok) throw new Error('Could not load clips');
        // Parse in an inert template so only the appended rows load images.
        const template = document.createElement('template');
        template.innerHTML = await response.text();
        const content = template.content;
        const nextNav = content.querySelector<HTMLElement>('[data-month-pages]');
        const next = nextNav?.querySelector<HTMLAnchorElement>('[data-more]');
        const rows = content.querySelectorAll<HTMLElement>('.cards > .row');
        if (nextNav?.dataset.monthPages !== nav.dataset.monthPages || next?.getAttribute('href') === more.getAttribute('href')) {
            throw new Error('Invalid clip page');
        }
        const links = content.querySelectorAll<HTMLAnchorElement>('.cards a[data-preview]');
        const offset = cards.querySelectorAll('a[data-preview]').length;
        links.forEach((link, index) => {
            // Return to the original listing, including when starting on a fallback page.
            const url = new URL(link.getAttribute('href')!, location.href);
            url.search = detailQuery;
            link.href = url.href;
            link.setAttribute('aria-label', `Open clip ${offset + index + 1} from ${nav.dataset.monthPages}`);
            enablePreview(link);
        });
        cards.append(...rows);
        batches++;
        if (next && rows.length) more.href = next.getAttribute('href')!;
        else more.remove();
        if (focus) links[0]?.focus({preventScroll:true});
    }

    async function load(count: number, focus = false) {
        if (busy) return;
        busy = true;
        more.setAttribute('aria-disabled','true');
        nav.setAttribute('aria-busy','true');
        nav.querySelector('[role="alert"]')?.remove();
        try {
            for (let i = 0; i < count && more.isConnected; i++) await append(focus);
        } catch {
            const error = document.createElement('span');
            error.role = 'alert';
            error.textContent = 'Couldn’t load clips. Try again.';
            nav.prepend(error);
        } finally {
            more.removeAttribute('aria-disabled');
            nav.removeAttribute('aria-busy');
            busy = false;
        }
    }

    more.addEventListener('click', event => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        void load(1, event.detail === 0);
    });

    // Store only page depth and scroll, never private markup or media URLs.
    window.addEventListener('pagehide', () => {
        const position = { batches, y: window.scrollY };
        history.replaceState({...history.state, [key]: position}, '');
        try { sessionStorage.setItem(key, JSON.stringify(position)); } catch { /* Storage disabled. */ }
    });
    let saved = history.state?.[key];
    if (!saved && document.referrer.startsWith(location.origin + '/clips/')) {
        try { saved = JSON.parse(sessionStorage.getItem(key) ?? 'null'); } catch { /* Storage disabled. */ }
    }
    if (saved && Number.isSafeInteger(saved.batches) && saved.batches > 0) {
        void load(saved.batches - 1).then(() => window.scrollTo(0, saved.y));
    }
}
