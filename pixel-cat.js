/* A pixel-art cat for every [data-cat] element. Its eyes follow the pointer,
   it blinks now and then, and it smiles when hovered. */
(() => {
    // Left half of the cat, one character per pixel; the right half is mirrored.
    const HALF = [
        '...h........',
        '..hkh.......',
        '..kekh......',
        '..keekhhhhhh',
        '..kekkkkkkkk',
        '.hkkkkkkkkkk',
        '.kkkkkkkkkkk',
        '.kkkkkkkkkkk',
        'wkkkkkkkkkkk',
        '.kkkkkkkkkkk',
        'wkkkkkkkkkkn',
        '.kkkkkkkkmkm',
        '..kkkkkkkkmk',
        '..kkkkkkkkkk',
        '.pppp.......',
        '.pppp.......',
        '.ptpt.......'
    ];
    const COLOURS = {
        k: '#2d2d37', h: '#565666', e: '#8d5560', w: '#777786',
        n: '#f08a96', m: '#8f8f9e', p: '#444453', t: '#2d2d37'
    };
    const EYES = [4, 16];   // left edge of each 4 x 4 eye
    const EYE_TOP = 6;

    const box = (x, y, w, h, fill) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;
    const eyes = draw => EYES.map(draw).join('');

    const body = HALF.map((half, y) => {
        const row = half + [...half].reverse().join('');
        return [...row].map((pixel, x) => pixel === '.' ? '' : box(x, y, 1, 1, COLOURS[pixel])).join('');
    }).join('');

    const amber = '#ffb52e', lid = '#15151b';
    const markup = `<svg viewBox="0 0 24 17" shape-rendering="crispEdges" aria-hidden="true">${body}
        <g class="eyes-open">${eyes(x => box(x, EYE_TOP, 4, 4, amber))}
            <g class="pupil">${eyes(x => box(x + 1, EYE_TOP + 1, 2, 2, '#08080a') + box(x + 1, EYE_TOP + 1, 1, 1, '#fff'))}</g>
        </g>
        <g class="eyes-shut">${eyes(x => box(x, EYE_TOP + 2, 4, 1, lid))}</g>
        <g class="eyes-happy">${eyes(x => box(x, EYE_TOP + 2, 1, 1, amber) + box(x + 1, EYE_TOP + 1, 2, 1, amber) + box(x + 3, EYE_TOP + 2, 1, 1, amber))}</g>
    </svg>`;

    const cats = [...document.querySelectorAll('[data-cat]')];
    cats.forEach(cat => {
        cat.innerHTML = markup;
        cat.addEventListener('pointerenter', () => cat.classList.add('happy'));
        cat.addEventListener('pointerleave', () => cat.classList.remove('happy'));
    });

    const look = (distance, reach) => Math.max(-1, Math.min(1, Math.round(distance / reach)));
    const follow = event => {
        cats.forEach(cat => {
            const rect = cat.getBoundingClientRect();
            const reach = rect.width * 0.6;
            const x = look(event.clientX - rect.left - rect.width / 2, reach);
            const y = look(event.clientY - rect.top - rect.height / 2, reach);
            cat.querySelector('.pupil').setAttribute('style', `transform: translate(${x}px, ${y}px)`);
        });
    };
    ['pointermove', 'pointerdown'].forEach(name => window.addEventListener(name, follow, { passive: true }));

    const still = window.matchMedia('(prefers-reduced-motion: reduce)');
    cats.forEach(function blink(cat) {
        setTimeout(() => {
            if (!still.matches) {
                cat.classList.add('shut');
                setTimeout(() => cat.classList.remove('shut'), 140);
            }
            blink(cat);
        }, 2500 + Math.random() * 4500);
    });
})();
