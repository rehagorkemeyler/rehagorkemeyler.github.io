(() => {
    const $ = selector => document.querySelector(selector);
    const $$ = selector => [...document.querySelectorAll(selector)];

    /* --- Toast and copy --- */
    let toastTimer;
    function toast(text) {
        $('#toast').textContent = text;
        $('#toast').classList.add('show');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => $('#toast').classList.remove('show'), 2200);
    }
    function copy(text) {
        const failed = () => toast(`Couldn't copy. The address is ${text}`);
        if (!navigator.clipboard) return failed();
        navigator.clipboard.writeText(text).then(() => toast('Email copied'), failed);
    }
    $$('[data-copy]').forEach(button => button.addEventListener('click', () => copy(button.dataset.copy)));

    /* --- Mobile menu --- */
    const toggle = $('.nav-toggle'), links = $('#nav-links');
    function setMenu(open) {
        links.classList.toggle('open', open);
        toggle.setAttribute('aria-expanded', open);
    }
    toggle.addEventListener('click', () => setMenu(!links.classList.contains('open')));
    links.addEventListener('click', event => { if (event.target.closest('a')) setMenu(false); });

    /* --- Current section in the navigation --- */
    const sectionWatcher = new IntersectionObserver(entries => entries.forEach(entry => {
        if (!entry.isIntersecting) return;
        $$('.nav-links a').forEach(a => a.classList.toggle('active', a.hash === `#${entry.target.id}`));
    }), { rootMargin: '-30% 0px -60% 0px' });
    $$('header[id], section[id]').forEach(section => sectionWatcher.observe(section));

    /* --- Send packets through a diagram when it comes into view --- */
    const flowWatcher = new IntersectionObserver(entries => entries.forEach(entry => {
        entry.target.classList.toggle('run', entry.isIntersecting);
    }), { threshold: 0.5 });
    $$('[data-flow]').forEach(flow => {
        flow.querySelectorAll('li').forEach((stage, i) => stage.style.setProperty('--i', i));
        flowWatcher.observe(flow);
    });

    /* --- Without a mouse, move the project pictures as they scroll into view --- */
    if (window.matchMedia('(hover: none)').matches) {
        const pictureWatcher = new IntersectionObserver(entries => entries.forEach(entry => {
            entry.target.closest('.project, .games article').classList.toggle('in-view', entry.isIntersecting);
        }), { rootMargin: '-25% 0px -25% 0px', threshold: 0.3 });
        $$('.phones, .shot').forEach(picture => pictureWatcher.observe(picture));
    }

    /* --- Command menu --- */
    // Sections live on the home page; from any other page, go there first
    const go = id => () => { if ($(id)) $(id).scrollIntoView(); else location.href = `./${id}`; };
    const open = url => () => {
        const a = Object.assign(document.createElement('a'), { href: url, target: '_blank', rel: 'noopener noreferrer' });
        document.body.append(a);
        a.click();
        a.remove();
    };
    const COMMANDS = [
        ['About', 'Section', go('#about')],
        ['Projects', 'Section', go('#projects')],
        ['GitGel', 'Project', go('#gitgel')],
        ['Smart Lamp AI Tutor', 'Project', go('#smart-lamp')],
        ['EFL Interactive Games Suite', 'Project', go('#efl-suite')],
        ['EFL Games', 'Page', () => { location.href = 'efl-games.html'; }],
        ['Experience', 'Section', go('#experience')],
        ['Interests', 'Section', go('#interests')],
        ['Contact', 'Section', go('#contact')],
        ['Copy email address', 'Action', () => copy('gorkemeyler2@gmail.com')],
        ['Open GitHub', 'Link', open('https://github.com/rehagorkemeyler')],
        ['Open LinkedIn', 'Link', open('https://www.linkedin.com/in/reha-gorkem-eyler/')],
        ['Open GitGel app', 'Link', open('https://rehagorkemeyler.github.io/gitgel-app/')]
    ];
    const menu = $('#menu'), search = $('#menu-search'), list = $('#menu-list');
    let matches = [], selected = 0;

    function render() {
        const query = search.value.trim().toLowerCase();
        matches = COMMANDS.filter(([name, kind]) => `${name} ${kind}`.toLowerCase().includes(query));
        selected = 0;
        list.innerHTML = matches.map(([name, kind], i) => `<li role="option" id="command-${i}" data-i="${i}">${name}<span>${kind}</span></li>`).join('')
            || '<li class="none">Nothing matches. Try "projects" or "email".</li>';
        mark();
    }
    function mark() {
        [...list.children].forEach((item, i) => item.setAttribute('aria-selected', matches.length > 0 && i === selected));
        if (matches.length) {
            search.setAttribute('aria-activedescendant', `command-${selected}`);
            list.children[selected].scrollIntoView({ block: 'nearest', behavior: 'instant' });
        } else {
            search.removeAttribute('aria-activedescendant');
        }
    }
    function run(i) {
        if (!matches[i]) return;
        const action = matches[i][2];
        menu.close();
        action();
    }
    function showMenu() {
        search.value = '';
        menu.showModal();
        render();
        search.focus();
    }
    $$('[data-open-menu]').forEach(button => button.addEventListener('click', showMenu));
    search.addEventListener('input', render);
    search.addEventListener('keydown', event => {
        if (event.key === 'Enter') { event.preventDefault(); run(selected); }
        if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && matches.length) {
            event.preventDefault();
            selected = (selected + (event.key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length;
            mark();
        }
    });
    list.addEventListener('pointermove', event => {
        const item = event.target.closest('[data-i]');
        if (item && Number(item.dataset.i) !== selected) { selected = Number(item.dataset.i); mark(); }
    });
    list.addEventListener('click', event => {
        const item = event.target.closest('[data-i]');
        if (item) run(Number(item.dataset.i));
    });
    menu.addEventListener('click', event => { if (event.target === menu) menu.close(); });
    window.addEventListener('keydown', event => {
        if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
            event.preventDefault();
            if (menu.open) menu.close(); else showMenu();
        }
    });
    if (/Mac|iPhone|iPad/.test(navigator.platform)) $$('[data-shortcut]').forEach(key => { key.textContent = '⌘ K'; });
})();
