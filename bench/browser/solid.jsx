// The same rows as library.js, written the idiomatic Solid 2 way. run.mjs compiles and bundles this file.
// Solid applies writes in a microtask, so each operation ends with flush() to be timed with its DOM work.
import { createProjection, createSignal, flush, For } from 'solid-js';
import { render } from '@solidjs/web';

window.impl = (() => {
    const tbody = document.getElementById('tbody');
    // `rows` mirrors the signal: the operations need the list before the pending write is flushed.
    let rows = [];
    let nextId = 1;
    const [getRows, setRows] = createSignal([]);
    const [getSel, setSel] = createSignal(0);

    const makeRow = () => {
        const id = nextId++;
        const [getLabel, setLabel] = createSignal(`row ${id}`);
        return { id, getLabel, setLabel };
    };

    const commit = next => {
        rows = next;
        setRows(next);
        flush();
    };

    render(() => {
        // Solid 2 replacement for createSelector: only the old and the new row are notified.
        let previous = 0;
        const selected = createProjection(draft => {
            const id = getSel();
            if (previous) delete draft[previous];
            if (id) draft[id] = true;
            previous = id;
        }, {});

        return (
            <For each={getRows()}>
                {row => (
                    <tr class={{ sel: selected[row.id] }}>
                        <td class="id">{row.id}</td>
                        <td class="label">{row.getLabel()}</td>
                        <td><button class="rm">x</button></td>
                    </tr>
                )}
            </For>
        );
    }, tbody);

    return {
        create(n) {
            const added = [];
            for (let i = 0; i < n; i++) added.push(makeRow());
            commit(rows.concat(added));
        },
        update() {
            for (let i = 0; i < rows.length; i += 10) {
                rows[i].setLabel(label => label + ' !!!');
            }
            flush();
        },
        select(i) {
            setSel(rows[i].id);
            flush();
        },
        swap() {
            const next = rows.slice();
            next[1] = rows[rows.length - 2];
            next[rows.length - 2] = rows[1];
            commit(next);
        },
        remove(i) { commit(rows.toSpliced(i, 1)); },
        clear() { commit([]); },
        count: () => rows.length,
    };
})();
