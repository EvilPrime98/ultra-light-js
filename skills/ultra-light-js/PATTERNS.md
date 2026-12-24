# Controlled-component patterns

Copy the shape of these files. They type-check under `strict` and pass every rule
in [`LINT.md`](LINT.md). For a JavaScript project, drop the types.

## Wrappers

`U` and `A` are the project's short names for `UltraComponent` and
`UltraActivity`; create this file if the project lacks it. The lint rules
recognise any import path ending in `utils/ultra`.

```typescript
// src/utils/ultra.ts
import { UltraActivity, UltraComponent, UltraElementOf, UltraElementProps, UltraLightElement, UltraRenderableElement } from "ultra-light-js";

export function U<
    C extends UltraRenderableElement,
    T extends HTMLElement = UltraElementOf<C>
>(props: { component: C } & UltraElementProps<NoInfer<T>>) {
    return UltraComponent<C, T>(props)
}

export function A<
    C extends UltraRenderableElement | UltraLightElement,
    T extends HTMLElement = UltraElementOf<C>
>(props: {
    component: C;
    mode: {
        state: () => boolean;
        subscriber: ((fn: () => void) => () => void) | ((fn: () => void) => () => void)[];
    };
    type?: "display" | "visibility";
} & UltraElementProps<NoInfer<T>>) {
    return UltraActivity<C, T>(props)
}

/** Writes only on change, so repeated paints do not re-announce live text. */
export function setText(node: Node, text: string) {
    if (node.textContent !== text) node.textContent = text;
}
```

## Entry and shell

```typescript
// src/main.ts
import { App } from "./App"

document.querySelector('#app')?.append(App())
```

```typescript
// src/App.ts
import { UltraRouter } from "ultra-light-js";
import { GamePage } from "./pages/game.page";
import { PreGamePage } from "./pages/pre-game.page";
import { U } from "./utils/ultra";

export function App() {
    return U({
        component: '<main></main>',
        children: [
            UltraRouter(
                { path: '/', component: PreGamePage },
                { path: '/game', component: GamePage },
                { path: '/*', component: PreGamePage }
            )
        ]
    })
}
```

## Domain and store

Rules are pure functions that return new objects. The store holds state, and its
methods are the only writers.

```typescript
// src/types.ts
export interface IPlayer { name: string; score: number; }

export interface IMatch { players: IPlayer[]; over: boolean; }
```

```typescript
// src/game/rules.ts
import type { IMatch } from '../types';

export function createMatch(names: string[]): IMatch {
    return { players: names.map(name => ({ name, score: 0 })), over: false };
}

export function award(match: IMatch, index: number, limit: number): IMatch {
    if (match.over) return match;
    const players = match.players.map((p, i) => i === index ? { ...p, score: p.score + 1 } : p);
    return { players, over: players[index].score >= limit };
}
```

```typescript
// src/store/game.store.ts
import { IUltraCompStateStateful, ultraCompState } from 'ultra-light-js';
import { award, createMatch } from '../game/rules';
import type { IMatch } from '../types';

interface IGameStore {
    match: IUltraCompStateStateful<IMatch | null>;
    limit: IUltraCompStateStateful<number>;
    newMatch: (names: string[], limit: number) => void;
    score: (index: number) => void;
}

export const GAME_STORE: IGameStore = ultraCompState({
    match: null as IMatch | null,
    limit: 10,

    newMatch: (store: IGameStore, names: string[], limit: number) => {
        store.limit.set(limit);
        store.match.set(createMatch(names.map((name, i) => name.trim() || `Player ${i + 1}`)));
    },

    score: (store: IGameStore, index: number) => {
        const match = store.match.get();
        if (match) store.match.set(award(match, index, store.limit.get()));
    }
})
```

## A component

Each node is a function of state: a named `paint` and a `trigger` entry whose
`runOnMount` covers the first render. Write the wiring out at every node, so a
reader sees at the call site what it reacts to.

`runOnMount` needs 1.11.0+. On an older version, leave it out and add
`onMount: [paintX]` beside the `trigger`.

```typescript
// src/components/player-card/player-card.ts
import { ultraStyles } from "ultra-light-js";
import { GAME_STORE } from "../../store/game.store";
import { setText, U } from "../../utils/ultra";

const styles = ultraStyles(`
    .card { display: grid; gap: 8px; }
    .leading { outline: 2px solid gold; }
`)

export function PlayerCard(index: number) {

    const player = () => GAME_STORE.match.get()!.players[index];

    const paintScore = ($p: HTMLElement) => {
        setText($p, String(player().score));
    };

    const paintLeading = ($section: HTMLElement) => {
        const best = Math.max(...GAME_STORE.match.get()!.players.map(p => p.score));
        $section.classList.toggle(styles.leading, player().score === best);
    };

    return U({
        component: '<section></section>',
        className: [styles.card],
        trigger: [{ subscriber: GAME_STORE.match.subscribe, triggerFunction: paintLeading, runOnMount: true }],
        children: [
            //user text goes through textContent, never into the markup
            U({ component: '<h2></h2>', onMount: [($h2: HTMLElement) => setText($h2, player().name)] }),
            U({
                component: '<p></p>',
                trigger: [{ subscriber: GAME_STORE.match.subscribe, triggerFunction: paintScore, runOnMount: true }]
            }),
            U({
                component: '<button type="button">+1</button>',
                eventHandler: { click: () => GAME_STORE.score(index) }
            })
        ]
    })
}
```

## Props that are two-way values

A component that only reports events takes `onX` callbacks. One that edits a
value takes it as `{ get, set, subscribe }`, the same shape as a store entry, so
either a store entry or a local `ultraState` fits.

```typescript
// src/components/limit-picker/limit-picker.ts
import { ultraStyles } from "ultra-light-js";
import { U } from "../../utils/ultra";

const LIMITS = [5, 10, 20];

const styles = ultraStyles(`
    .selected { font-weight: 700; }
`)

/** A two-way value, the same shape as a store entry. */
interface IValue<T> {
    get: () => T;
    set: (value: T) => void;
    subscribe: (fn: (value: T) => void) => () => void;
}

function LimitOption(value: number, limit: IValue<number>) {

    const paint = ($button: HTMLElement) => {
        $button.classList.toggle(styles.selected, limit.get() === value);
        $button.setAttribute('aria-pressed', String(limit.get() === value));
    };

    return U({
        component: `<button type="button">${value}</button>`,
        eventHandler: { click: () => limit.set(value) },
        trigger: [{ subscriber: limit.subscribe, triggerFunction: paint, runOnMount: true }]
    })
}

export function LimitPicker(limit: IValue<number>) {
    return U({
        component: '<div role="group" aria-label="Points to win"></div>',
        children: LIMITS.map(value => LimitOption(value, limit))
    })
}
```

## Lists and toggled regions

Display-only rows are template strings with user text escaped. Build a row with
`U` when it needs a handler, a trigger or a cleanup.

```typescript
// src/components/scoreboard/scoreboard.ts
import { ultraReplaceChildren } from "ultra-light-js";
import { GAME_STORE } from "../../store/game.store";
import { A, U } from "../../utils/ultra";

const escape = (text: string) => text.replace(/[&<>]/g, c => `&#${c.charCodeAt(0)};`);

export function Scoreboard() {

    const isOver = () => GAME_STORE.match.get()?.over === true;

    const paintRows = ($ul: HTMLElement) => {
        if (!isOver()) return;
        ultraReplaceChildren($ul, ...GAME_STORE.match.get()!.players.map(p =>
            `<li><span>${escape(p.name)}</span> <strong>${p.score}</strong></li>`));
    };

    return A({
        mode: { state: isOver, subscriber: GAME_STORE.match.subscribe },
        component: '<div></div>',
        children: [
            U({
                component: '<ul></ul>',
                trigger: [{ subscriber: GAME_STORE.match.subscribe, triggerFunction: paintRows, runOnMount: true }]
            })
        ]
    })
}
```

For a long list with a selection (1.13.0+), give each row one constant markup
string, which is parsed once and cloned, and a keyed subscriber, so that a new
selection runs two rows and not all of them.

```typescript
import { UltraComponent, ultraSelector, ultraState } from "ultra-light-js";

const [getSel, setSel] = ultraState(0);
const selected = ultraSelector(getSel);

export function Row(id: number, text: string) {

    const paintSelected = ($li: HTMLElement) => { $li.classList.toggle('sel', getSel() === id); };

    const $li = UltraComponent({
        component: '<li><button type="button"> </button></li>',
        trigger: [{ subscriber: selected(id), triggerFunction: paintSelected, runOnMount: true }],
        eventHandler: { click: () => setSel(id) }
    });
    // The space in the markup is the text node to fill in.
    $li.firstElementChild!.firstChild!.textContent = text;
    return $li;
}
```

## Pages

```typescript
// src/pages/pre-game.page.ts
import { ultraNavigate, ultraState } from "ultra-light-js";
import { LimitPicker } from "../components/limit-picker/limit-picker";
import { GAME_STORE } from "../store/game.store";
import { U } from "../utils/ultra";

function NameField(index: number, names: string[]) {
    return U({
        component: `<input type="text" placeholder="Player ${index + 1}">`,
        eventHandler: {
            input: (event) => { names[index] = event.currentTarget.value; }
        }
    })
}

export function PreGamePage() {

    //nothing paints the names while they are typed: a plain draft, not state
    const names = ['', ''];
    const [limit, setLimit, subscribeLimit] = ultraState(GAME_STORE.limit.get());

    function onSubmit(event: Event) {
        event.preventDefault();
        GAME_STORE.newMatch(names, limit());
        ultraNavigate({ href: '/game', viewTransition: true });
    }

    return U({
        component: '<form></form>',
        eventHandler: { submit: onSubmit },
        children: [
            ...names.map((_, i) => NameField(i, names)),
            LimitPicker({ get: limit, set: setLimit, subscribe: subscribeLimit }),
            U({ component: '<button type="submit">Play</button>' })
        ]
    })
}
```

A page that needs state it may not have (reload, deep link) redirects and returns
the other page. Window listeners and timers belong to the page: start them in
`onMount` and return the function that stops them. Work that must stop when the
user leaves goes in `cleanup`.

```typescript
// src/pages/game.page.ts
import { PlayerCard } from "../components/player-card/player-card";
import { Scoreboard } from "../components/scoreboard/scoreboard";
import { GAME_STORE } from "../store/game.store";
import { U } from "../utils/ultra";
import { PreGamePage } from "./pre-game.page";

export function GamePage() {

    const match = GAME_STORE.match.get();

    //reloading or deep linking /game has no match to show
    if (!match) {
        window.history.replaceState({}, '', '/');
        return PreGamePage()
    }

    function onKeyDown(event: KeyboardEvent) {
        const index = Number(event.key) - 1;
        if (index >= 0 && index < match!.players.length) GAME_STORE.score(index);
    }

    function listenToKeys() {
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }

    return U({
        component: '<section></section>',
        onMount: [listenToKeys],
        children: [
            ...match.players.map((_, i) => PlayerCard(i)),
            Scoreboard()
        ]
    })
}
```

## Async data, and a subtree mounted once

`resource` makes loading and error explicit state.

```typescript
// src/utils/resource.ts
import { ultraState } from 'ultra-light-js';

type Resource<T> = { status: 'loading' } | { status: 'ready'; data: T } | { status: 'error'; error: unknown };

/** Async data as state. Fetches on creation; `reload` refetches without returning to 'loading'. */
export function resource<T>(fetcher: () => Promise<T>) {
    const [get, set, subscribe] = ultraState<Resource<T>>({ status: 'loading' });
    const reload = async () => {
        try { set({ status: 'ready', data: await fetcher() }); }
        catch (error) { set({ status: 'error', error }); }
    };
    void reload();
    return { get, subscribe, reload };
}
```

```typescript
// src/components/rating-form/rating-form.ts
import { ultraState } from "ultra-light-js";
import { U } from "../../utils/ultra";

export function RatingForm(props: { stars: number; onSave: (stars: number) => Promise<void> }) {

    const [busy, setBusy, subscribeBusy] = ultraState(false);

    async function onSaveClick() {
        setBusy(true);
        try { await props.onSave(props.stars); }
        finally { setBusy(false); }
    }

    const paintBusy = ($button: HTMLButtonElement) => {
        $button.disabled = busy();
    };

    return U({
        component: '<button type="button">Save</button>',
        eventHandler: { click: onSaveClick },
        trigger: [{ subscriber: subscribeBusy, triggerFunction: paintBusy, runOnMount: true }]
    })
}
```

`mountRating` returns early once the element has children, so the form keeps its
state while the data around it refreshes. A region that may rebuild freely calls
`ultraReplaceChildren` without that guard.

```typescript
// src/pages/arc.page.ts
import { ultraReplaceChildren } from "ultra-light-js";
import { RatingForm } from "../components/rating-form/rating-form";
import { loadArc, saveRating } from "../services/arcs";
import { resource } from "../utils/resource";
import { setText, U } from "../utils/ultra";

export function ArcPage() {

    const arc = resource(loadArc); //shared by the regions below, so it lives here

    const paintTitle = ($h1: HTMLElement) => {
        const state = arc.get();
        if (state.status === 'ready') setText($h1, state.data.title);
        else setText($h1, state.status === 'error' ? 'Could not load.' : 'Loading…');
    };

    //mounted once: the form keeps its own state across reloads
    const mountRating = ($div: HTMLElement) => {
        const state = arc.get();
        if ($div.childElementCount || state.status !== 'ready') return;
        ultraReplaceChildren($div, RatingForm({
            stars: state.data.stars,
            onSave: async (stars) => { await saveRating(stars); await arc.reload(); }
        }));
    };

    const $rating = U({
        component: '<div></div>',
        trigger: [{ subscriber: arc.subscribe, triggerFunction: mountRating, runOnMount: true }]
    });

    return U({
        component: '<article></article>',
        children: [
            U({
                component: '<h1></h1>',
                trigger: [{ subscriber: arc.subscribe, triggerFunction: paintTitle, runOnMount: true }]
            }),
            $rating
        ]
    })
}
```
