// The library.js rows with one template per row and ultraSelector. run.mjs compares the DOM.
window.impl = (() => {
    const { UltraComponent, ultraState, ultraSelector, ultraReplaceChildren } = window.UltraLight;
    const tbody = document.getElementById('tbody');
    let rows = [];
    let nextId = 1;
    const [getSel, setSel] = ultraState(0);
    const selected = ultraSelector(getSel);

    const makeRow = () => {
        const id = nextId++;
        const [getLabel, setLabel, subLabel] = ultraState(`row ${id}`);
        let label;
        // The markup is constant, so it is parsed once and cloned. The spaces become text nodes.
        const tr = UltraComponent({
            component: '<tr><td class="id"> </td><td class="label"> </td><td><button class="rm">x</button></td></tr>',
            trigger: [
                { subscriber: selected(id), triggerFunction: node => { node.classList.toggle('sel', getSel() === id); } },
                { subscriber: subLabel, triggerFunction: () => { label.data = getLabel(); } },
            ],
        });
        const idCell = tr.firstChild;
        idCell.firstChild.data = id;
        label = idCell.nextSibling.firstChild;
        label.data = getLabel();
        return { id, tr, getLabel, setLabel };
    };

    return {
        create(n) {
            const frag = document.createDocumentFragment();
            for (let i = 0; i < n; i++) {
                const row = makeRow();
                rows.push(row);
                frag.appendChild(row.tr);
            }
            tbody.appendChild(frag);
        },
        update() {
            for (let i = 0; i < rows.length; i += 10) {
                rows[i].setLabel(rows[i].getLabel() + ' !!!');
            }
        },
        select(i) { setSel(rows[i].id); },
        swap() {
            const a = rows[1], b = rows[rows.length - 2];
            rows[1] = b;
            rows[rows.length - 2] = a;
            const aNext = a.tr.nextSibling;
            tbody.insertBefore(a.tr, b.tr);
            tbody.insertBefore(b.tr, aNext);
        },
        remove(i) {
            const [row] = rows.splice(i, 1);
            row.tr._cleanup?.();
            row.tr.remove();
        },
        clear() {
            rows = [];
            ultraReplaceChildren(tbody);
        },
        count: () => rows.length,
    };
})();
