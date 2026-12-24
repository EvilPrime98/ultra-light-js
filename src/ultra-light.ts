import {
    type UltraStateReturn,
    type UltraContextReturn,
    type UltraRouteMatch,
    type UltraRoute,
    type UltraTrigger,
    type UltraCleanupFunction,
    type UltraLightElement,
    type UltraLightAnchor,
    type UltraLightDiv,
    type UltraRenderableElement,
    type UltraCompStateResult,
    type IUltraCompStateStateful,
    type AllHTMLAttributes,
    type UltraElementProps,
    type UltraElementOf,
    type UltraElementFromHTML,
    type UltraEventHandlers,
    type UltraEventListener,
    type UltraTypedEvent,
    type UltraErrorBoundaryProps,
    CSSProperties
} from './types.js';
import { SVG_EXCLUSIVE_TAGS, SVG_NS } from './svg.js';

export type {
    UltraStateReturn,
    UltraContextReturn,
    UltraRoute,
    UltraTrigger,
    UltraCleanupFunction,
    UltraLightElement,
    UltraLightAnchor,
    UltraLightDiv,
    IUltraCompStateStateful,
    UltraRenderableElement,
    UltraElementProps,
    UltraElementOf,
    UltraElementFromHTML,
    UltraEventHandlers,
    UltraEventListener,
    UltraTypedEvent,
    UltraErrorBoundaryProps
}

const TAG_REGEX = /^<([a-z][a-z0-9-]*)/i;

/**
 * @internal
 * Reusable `<template>` parse host, one for each `Document`.
 * `parseHTMLString` gives its parsed subtree to the caller. The caller adopts that
 * subtree with `appendChild` or `replaceChildren`. The host is never kept, so each
 * call can reuse it and rewrites only its `innerHTML`.
 * The `WeakMap` holds one host for each `Document`. This keeps `happy-dom` and other
 * multi-document callers on the fast path. It also lets the garbage collector remove
 * a detached `Document` and its host together.
 */
const templateHosts = new WeakMap<Document, HTMLTemplateElement>();

/** @internal Reusable `<svg>` parse host, one for each `Document`. The rationale is the same as {@link templateHosts}. */
const svgHosts = new WeakMap<Document, SVGSVGElement>();

/**
 * @internal
 * The parse cache of each `Document`. `nodes` holds pristine copies. The caller
 * gets a clone, never the copy. `seen` holds the markup of the first parse. The
 * second parse stores a copy, so a string that does not repeat (an interpolated
 * list row) does not pay for one. A full container is cleared, not evicted entry
 * by entry, so that a hit costs one lookup.
 */
const parseCaches = new WeakMap<Document, { nodes: Map<string, Element>; seen: Set<string> }>();
const PARSE_CACHE_MAX_NODES = 256;
const PARSE_CACHE_MAX_SEEN = 1024;
const PARSE_CACHE_MAX_LENGTH = 1024;

/** @internal Returns the cached `<template>` parse host for `doc`, creating it on first use. */
function getTemplateHost(doc: Document): HTMLTemplateElement {
    let host = templateHosts.get(doc);
    if (!host) {
        host = doc.createElement('template');
        templateHosts.set(doc, host);
    }
    return host;
}

/** @internal Returns the cached `<svg>` parse host for `doc`, creating it on first use. */
function getSvgHost(doc: Document): SVGSVGElement {
    let host = svgHosts.get(doc);
    if (!host) {
        host = doc.createElementNS(SVG_NS, 'svg');
        svgHosts.set(doc, host);
    }
    return host;
}

export function parseHTMLString(
    htmlString: string | HTMLElement | Node,
    document?: Document
): HTMLElement | Node | null {
    if (!document) document = window.document;
    if (typeof htmlString !== 'string') return htmlString;
    // Trim only. TAG_REGEX is anchored `^<`, so it still matches a source string
    // that has leading whitespace. The native parser handles whitespace inside the
    // markup: it drops the insignificant kind and keeps the significant kind in
    // `<pre>` and `<textarea>`. The old code collapsed whitespace here, which
    // welded adjacent words together and removed authored indentation.
    const trimmed = htmlString.trim();
    if (!trimmed) return null;
    const tagMatch = trimmed.match(TAG_REGEX);
    if (!tagMatch) return null;
    // SVG names are case-sensitive (`clipPath`), so match the tag as written first.
    // The lowercase lookup keeps input such as `<Circle>` matching.
    const tag = tagMatch[1] as string;
    if (SVG_EXCLUSIVE_TAGS.has(tag) || SVG_EXCLUSIVE_TAGS.has(tag.toLowerCase())) {
        const svgHost = getSvgHost(document);
        svgHost.innerHTML = trimmed;
        const svgNode = svgHost.firstElementChild;
        // Detach the parsed subtree. This stops the shared host from holding it until the next call.
        svgHost.innerHTML = '';
        return svgNode;
    }
    let cache = parseCaches.get(document);
    if (!cache) parseCaches.set(document, cache = { nodes: new Map(), seen: new Set() });
    const { nodes, seen } = cache;
    const hit = nodes.get(trimmed);
    if (hit) return hit.cloneNode(true) as HTMLElement;
    const templateHost = getTemplateHost(document);
    templateHost.innerHTML = trimmed;
    const node = templateHost.content.firstElementChild;
    templateHost.innerHTML = '';
    if (node && trimmed.length <= PARSE_CACHE_MAX_LENGTH) {
        if (seen.has(trimmed)) {
            if (nodes.size >= PARSE_CACHE_MAX_NODES) nodes.clear();
            nodes.set(trimmed, node.cloneNode(true) as Element);
        } else {
            if (seen.size >= PARSE_CACHE_MAX_SEEN) seen.clear();
            seen.add(trimmed);
        }
    }
    return node;
}

function toChild(child: string | Node): Node | null {
    if (typeof child !== 'string') return child;
    if (!child.includes('<') || !TAG_REGEX.test(child.trim())) return document.createTextNode(child);
    const first = parseHTMLString(child);
    if (!first || !/>\s*</.test(child)) return first;
    const host = getTemplateHost(document);
    host.innerHTML = child.trim();
    const node = host.content.childElementCount > 1 ? document.importNode(host.content, true) : first;
    host.innerHTML = '';
    return node;
}

/** Runs the cleanups of `node` and of everything below it. Safe to call twice. */
export function ultraDispose(node: Node): void {
    const own = (node as UltraLightElement)._cleanup;
    if (own) void own();
    else disposeChildren(node);
}

/**
 * Disposes the children of `node`. Walks with `nextSibling` rather than
 * `childNodes.forEach` to avoid a NodeList allocation per level, and only
 * descends into elements and fragments: text and comment nodes have no
 * children, but they can carry their own `_cleanup` (JSX bound text).
 * @internal
 */
function disposeChildren(node: Node): void {
    let next: ChildNode | null;
    // Read nextSibling before disposing: a cleanup may remove its own node.
    for (let child = node.firstChild; child; child = next) {
        next = child.nextSibling;
        if ((child as UltraLightElement)._cleanup) ultraDispose(child);
        else if (child.nodeType === 1 || child.nodeType === 11) disposeChildren(child);
    }
}

function setCleanup(node: UltraLightElement, fns: UltraCleanupFunction[], source: string): void {
    const previous = node._cleanup;
    if (previous) fns.unshift(previous);
    node._cleanup = () => {
        fns.splice(0).forEach(fn => {
            try {
                void fn();
            } catch (error) {
                console.error(source, error);
            }
        });
        disposeChildren(node);
    };
}

function stableHash(str: string): string {
    let hash = 0;
    for (let i = 0; i < str.length; i++) {
        hash = ((hash << 5) - hash) + str.charCodeAt(i);
        hash |= 0;
    }
    return Math.abs(hash).toString(36);
}

function deepFreeze<T>(obj: T): T {
    if (typeof obj !== 'object' || obj === null) return obj;
    Object.keys(obj).forEach(key => deepFreeze((obj as Record<string, unknown>)[key]));
    return Object.freeze(obj);
}

let activeScope: UltraCleanupFunction[] | null = null;

let tracker: Set<Set<(value: never) => void>> | null = null;

/**
 * Runs `fn` now and again whenever a state that it read changes.
 */
export function ultraEffect(fn: () => void): UltraCleanupFunction {
    let deps: NonNullable<typeof tracker> = new Set();
    let stopped = false;
    const run = (): void => {
        if (stopped) return;
        const previous = tracker;
        const next: NonNullable<typeof tracker> = tracker = new Set();
        try {
            fn();
        } catch (error) {
            console.error('ultraEffect:', error);
        } finally {
            tracker = previous;
        }
        // Keep existing entries in place: re-adding during a notify would revisit them.
        deps.forEach(dep => next.has(dep) || dep.delete(run));
        next.forEach(dep => dep.add(run));
        deps = next;
    };
    const stop = (): void => {
        stopped = true;
        deps.forEach(dep => dep.delete(run));
    };
    run();
    registerInScope(stop);
    return stop;
}

/**
 * Keeps the children of `parent` in step with `items`, reusing the node of each key.
 */
export function ultraList<T>(
    parent: Node,
    items: () => readonly T[],
    key: (item: T) => unknown,
    render: (item: T) => Node
): UltraCleanupFunction {
    let rows = new Map<unknown, ChildNode>();
    return ultraEffect(() => {
        const list = items();
        const next = new Map<unknown, ChildNode>();
        const outer = tracker;
        tracker = null;
        list.forEach(item => {
            const id = key(item);
            next.set(id, rows.get(id) ?? render(item) as ChildNode);
        });
        tracker = outer;
        rows.forEach((node, id) => {
            if (next.has(id)) return;
            ultraDispose(node);
            node.remove();
        });
        let cursor = parent.firstChild;
        next.forEach(node => {
            if (node === cursor) cursor = node.nextSibling;
            else parent.insertBefore(node, cursor);
        });
        rows = next;
    });
}

function registerInScope(unsub: UltraCleanupFunction): void {
    if (activeScope) activeScope.push(unsub);
}

/**
 * Runs `fn` inside an implicit owner scope: any `ultraState`/`ultraCompState` subscription
 * made synchronously during `fn`'s execution is auto-registered for disposal, so callers don't
 * need to manually collect and thread unsubscribe functions through a `cleanup` array.
 *
 * Only subscriptions made synchronously within `fn` are captured — anything subscribed after an
 * `await`, inside an event handler, or in a `setTimeout` runs with no active scope and still
 * needs explicit `cleanup`/`trigger` wiring.
 *
 * @param fn Function to run inside the scope. Its return value is passed through unchanged.
 * @returns A tuple of `fn`'s result and a disposer that unsubscribes everything registered during `fn`.
 */
export function ultraScope<T>(fn: () => T): [T, UltraCleanupFunction] {
    const prev = activeScope;
    const scope: UltraCleanupFunction[] = [];
    activeScope = scope;
    try {
        const result = fn();
        return [result, () => scope.forEach(unsub => {
            try {
                unsub();
            } catch (error) {
                console.error('ultraScope: cleanup:', error);
            }
        })];
    } finally {
        activeScope = prev;
    }
}

/**
 * A keyed selector, for "which row is selected". Without it, each change runs the
 * callback of every row. The selector reads `source` once per change and notifies
 * only the previous key and the new key.
 *
 * Call the result with a key to get a subscriber for that key, which fits the
 * `trigger` and `mode.subscriber` props. Its callback receives `true` when the key
 * is now the selected one. Like `ultraState`, it does not call on subscribe.
 *
 * @example
 * const [getSel, setSel] = ultraState(0);
 * const selected = ultraSelector(getSel);
 * UltraComponent({
 *     component: '<li></li>',
 *     trigger: [{
 *         subscriber: selected(id),
 *         triggerFunction: node => { node.classList.toggle('sel', getSel() === id); }
 *     }]
 * });
 *
 * @param source Returns the selected key. It can read any `ultraState` or store entry.
 * Keys are compared as `Map` keys.
 * @returns A function from a key to the subscriber of that key.
 */
export function ultraSelector<K>(
    source: () => K
): (key: K) => (fn: (selected: boolean) => void) => () => void {
    const keys = new Map<K, Set<(selected: boolean) => void>>();
    let current: K | undefined;

    const notify = (key: K | undefined): void => {
        keys.get(key as K)?.forEach(fn => {
            try {
                // Read `current` at call time: an earlier callback can change the selection.
                fn(Object.is(key, current));
            } catch (error) {
                console.error('ultraSelector: subscriber:', error);
            }
        });
    };

    ultraEffect(() => {
        const next = source();
        if (Object.is(next, current)) return;
        const previous = current;
        current = next;
        // The states that a callback reads must not become dependencies of the selector.
        const outer = tracker;
        tracker = null;
        notify(previous);
        notify(next);
        tracker = outer;
    });

    return key => fn => {
        let subscribers = keys.get(key);
        if (!subscribers) keys.set(key, subscribers = new Set());
        subscribers.add(fn);
        const unsubscribe = (): void => {
            // Drop an empty entry, so that removed rows do not stay in the map.
            if (subscribers.delete(fn) && !subscribers.size) keys.delete(key);
        };
        registerInScope(unsubscribe);
        return unsubscribe;
    };
}

/**
 * Returns a stateful getter, setter, and subscriber function for a given initial value.
 *
 * `subscribe` auto-registers its returned unsubscribe function with the active {@link ultraScope},
 * if any, so callers constructing state inside a scope don't need to manually collect and dispose it.
 * @param initialValue
 * @param freeze Optional parameter to freeze the state object. Default is false.
 * @returns
 */
export function ultraState<T>(initialValue: T, freeze = false): [
    () => T,
    (newValue: T) => void,
    (fn: (value: T) => void) => () => void
] {
    if (initialValue === undefined) {
        console.warn('ultraState: no initialValue');
    }

    let value = freeze ? deepFreeze(initialValue) : initialValue;

    const subscribers = new Set<(value: T) => void>();

    const setValue = (newValue: T): void => {
        if (typeof value !== 'object' && value === newValue) return;
        value = freeze ? deepFreeze(newValue) : newValue;
        subscribers.forEach(fn => {
            try {
                fn(value);
            } catch (error) {
                console.error('ultraState: subscriber:', error);
            }
        });
    };

    const subscribe = (fn: (value: T) => void): (() => void) => {
        subscribers.add(fn);
        const unsubscribe = (): void => { subscribers.delete(fn); };
        registerInScope(unsubscribe);
        return unsubscribe;
    };

    return [
        () => {
            tracker?.add(subscribers);
            return value;
        },
        setValue,
        subscribe
    ];
}

export function UltraContext<T>(
    initialValue: T,
    displayName?: string
): UltraContextReturn<T> {
    let owner: UltraLightElement | null = null;
    let assigned = false;
    displayName = (!displayName) ? 'context' : displayName;
    if (initialValue === undefined) {
        console.warn('UltraContext: no initialValue');
    }
    let value = initialValue;
    const subscribers = new Set<(value: T) => void>();
    function canReach(
        candidate?: UltraLightElement
    ): boolean {
        if (!owner) return true;
        if (!candidate) return false;
        if (!owner?.contains(candidate)) {
            console.warn('UltraContext: unreachable');
            return false;
        }else{
            return true;
        }
    };
    function getValue(
        candidate?: UltraLightElement
    ): T{
        if (!canReach(candidate)) return "undefined" as T;
        return value;
    }
    function setValue(
        newValue: T,
        candidate?: UltraLightElement,
    ): void {
        if (!canReach(candidate)) return;
        if (typeof value !== 'object' && value === newValue) return;
        value = newValue;
        subscribers.forEach(fn => {
            try {
                fn(value);
            } catch (error) {
                console.error('UltraContext: subscriber:', error);
            }
        });
    };
    function subscribe(
        fn: (value: T) => void,
        candidate?: UltraLightElement,
    ): (() => void){
        if (!canReach(candidate)) return () => {};
        subscribers.add(fn);
        return () => subscribers.delete(fn);
    };
    function own(
        newOwner: UltraLightElement
    ): void {
        if (assigned) {
            throw new Error(
                `UltraContext: "${displayName}" already has an owner: ${owner?.tagName || 'null'}`
            );
        }
        owner = newOwner;
        assigned = true;
    };
    return {
        set: setValue,
        get: getValue,
        subscribe,
        own
    };
}

export function ultraQueryParams(): Record<string, string> {
    const urlData = new URLSearchParams(window.location.search);
    const params: Record<string, string> = {};
    urlData.forEach((value, key) => {
        params[key] = value;
    });
    return params;
}

function matchRoute(routePath: string, currentPath: string): UltraRouteMatch {
    if (routePath === currentPath) {
        return { params: {}, matched: true };
    }

    if (routePath === '/*') {
        return { params: {}, matched: true, isWildcard: true };
    }

    const routeParts = routePath.split('/').filter(p => p);
    const pathParts = currentPath.split('/').filter(p => p);

    if (routeParts.length !== pathParts.length) {
        return { matched: false, params: {} };
    }

    const params: Record<string, string> = {};
    for (let i = 0; i < routeParts.length; i++) {
        if (routeParts[i]!.startsWith(':')) {
            let part = pathParts[i]!;
            try { part = decodeURIComponent(part); } catch { /* malformed escape: keep raw */ }
            params[routeParts[i]!.slice(1)] = part;
        } else if (routeParts[i] !== pathParts[i]) {
            return { matched: false, params: {} };
        }
    }

    return { params, matched: true };
}

/**
 * This functional component is used to create an SPA router.
 *
 * Each matched route's `component` function runs inside its own {@link ultraScope}, so any
 * `ultraState`/`ultraCompState` subscription made synchronously during construction is
 * automatically disposed on navigation away or when the router's `_cleanup` runs.
 * @param routes
 * @returns
 */

export function UltraRouter(
    ...routes: UltraRoute[]
): UltraLightDiv {
    
    const paths = routes.map(r => r.path);
    const duplicates = paths.filter((p, i) => paths.indexOf(p) !== i && p !== '/*');
    
    if (duplicates.length > 0) {
        console.warn('UltraRouter: duplicate routes:', duplicates.join(', '));
    }

    const container = document.createElement('div') as UltraLightDiv;
    container.classList.add('browser-router');

    let currentCleanup: UltraCleanupFunction | null = null;

    const renderRoute = (): void => {

        if (currentCleanup) {
            try {
                currentCleanup();
            } catch (error) {
                console.error('UltraRouter: cleanup:', error);
            }
        }

        const currentPath = window.location.pathname;

        let targetComponent: HTMLElement | Node | null = null;
        let scopeDispose: UltraCleanupFunction | null = null;

        for (const route of routes) {
            const match = matchRoute(route.path, currentPath);
            if (match.matched && !match.isWildcard) {
                const routeParams = match.params;
                const [component, dispose] = ultraScope(() => route.component(routeParams));
                targetComponent = parseHTMLString(component);
                scopeDispose = dispose;
                break;
            }
        }

        if (!targetComponent) {
            const wildcardRoute = routes.find(route => matchRoute(route.path, currentPath).isWildcard);
            if (wildcardRoute) {
                const [component, dispose] = ultraScope(() => wildcardRoute.component());
                targetComponent = parseHTMLString(component);
                scopeDispose = dispose;
            }
        }

        container.innerHTML = '';

        if (targetComponent) {
            container.appendChild(targetComponent);
        }

        const nodeCleanup = (targetComponent as UltraLightElement | null)?._cleanup;

        if (nodeCleanup || scopeDispose) {
            currentCleanup = () => {
                nodeCleanup?.();
                scopeDispose?.();
            };
        }
    };

    renderRoute();

    const handler = (): void => renderRoute();
    window.addEventListener('popstate', handler);

    const cleanup = (): void => {
        window.removeEventListener('popstate', handler);
    };

    container._cleanup = () => {
        if (cleanup) cleanup();
        if (currentCleanup) currentCleanup();
    };

    return container;
}

/**
 * @internal
 * Pushes `href` to the history and notifies the router, inside a view transition
 * when one is requested and supported. `source` prefixes the error message.
 */
function pushRoute(href: string, viewTransition: boolean, source: string): void {
    function navigate(): void {
        try {
            window.history.pushState({}, '', href);
            window.scrollTo({ top: 0, behavior: 'instant' });
            window.dispatchEvent(new PopStateEvent('popstate'));
        } catch (error) {
            console.error(`${source}: Navigation error:`, error);
        }
    }
    if (viewTransition && document.startViewTransition) {
        document.startViewTransition(navigate);
    } else {
        navigate();
    }
}

/**
 * Navigates to a new page within the UltraRouter context.
 * @param props
 * @param props.href The href of the link. It should be a relative path.
 * @param props.viewTransition When true, the navigation to the new page will happen using the viewtransition API.
 */
export function ultraNavigate({
    href,
    viewTransition = false
}:{
    href: string;
    viewTransition?: boolean;
}): void {
    if (!href) {
        console.warn('ultraNavigate: no href');
        return;
    }
    pushRoute(href, viewTransition, 'ultraNavigate');
}

/**
 * @internal
 * Returns a check for the disposal of the active {@link ultraScope}. Only deferred
 * work (`onMount`, `runOnMount`) needs it, so other elements do not allocate it.
 */
function watchScopeDisposal(): () => boolean {
    let disposed = false;
    registerInScope(() => {
        disposed = true;
    });
    return () => disposed;
}

/*
 * The wiring of listeners, mount callbacks and triggers is in separate functions.
 * A closure that lives as long as its node then holds only what it uses, and not
 * a scope context that it shares with the other props.
 */

/** @internal */
function wireListener(
    node: UltraLightElement,
    event: string,
    handler: EventListenerOrEventListenerObject,
    cleanupFunctions: UltraCleanupFunction[]
): void {
    node.addEventListener(event, handler);
    cleanupFunctions.push(() => node.removeEventListener(event, handler));
}

/** @internal */
function wireOnMount<T extends HTMLElement>(
    node: T & UltraLightElement,
    fn: NonNullable<UltraElementProps<T>['onMount']>[number],
    isDisposed: () => boolean,
    cleanupFunctions: UltraCleanupFunction[]
): void {
    requestAnimationFrame(() => {
        void (async () => {
            if (isDisposed()) return;
            try {
                const result = fn(node);
                const cleanupFn = result instanceof Promise ? await result : result;
                // Concise arrows return the assigned value, which is not a cleanup.
                if (typeof cleanupFn !== 'function') return;
                if (isDisposed()) {
                    void cleanupFn();
                } else {
                    cleanupFunctions.push(cleanupFn);
                }
            } catch (error) {
                console.error('onMount:', error);
            }
        })();
    });
}

/** @internal */
function wireTrigger<T extends HTMLElement>(
    node: T & UltraLightElement,
    { subscriber, triggerFunction, defer, runOnMount }: UltraTrigger<T>,
    isDisposed: (() => boolean) | undefined,
    cleanupFunctions: UltraCleanupFunction[]
): void {
    if (!subscriber || !triggerFunction) return;
    try {
        // Cleanup returned by a firing is torn down before the next
        // firing runs, and (via the push below) on component teardown
        // if one is still pending — shared across every subscriber on
        // this trigger entry, since they all share one triggerFunction call.
        let pendingCleanup: void | UltraCleanupFunction;

        const runTrigger = (): void => {
            if (typeof pendingCleanup === 'function') {
                try {
                    void pendingCleanup();
                } catch (error) {
                    console.error('trigger cleanup:', error);
                }
            }
            try {
                pendingCleanup = triggerFunction(node);
            } catch (error) {
                console.error('triggerFunction:', error);
            }
        };

        const callback = defer
            ? () => requestAnimationFrame(runTrigger)
            : runTrigger;

        for (const sub of Array.isArray(subscriber) ? subscriber : [subscriber]) {
            const unsubscribe = sub(callback);
            if (unsubscribe) cleanupFunctions.push(unsubscribe);
        }
        // Each entry runs in its own try/catch in setCleanup, so one
        // throwing unsubscribe does not skip the pending cleanup.
        cleanupFunctions.push(() => typeof pendingCleanup === 'function' ? pendingCleanup() : undefined);

        if (runOnMount) {
            // A run after teardown would leave a cleanup that nothing calls.
            let tornDown = false;
            cleanupFunctions.push(() => { tornDown = true; });
            requestAnimationFrame(() => {
                if (!isDisposed?.() && !tornDown) runTrigger();
            });
        }
    } catch (error) {
        console.error('trigger:', error);
    }
}

/**
 * Applies the shared {@link UltraElementProps} (event handlers, attributes, styles,
 * class names, triggers, mount callbacks, and cleanup functions) to `node`, pushing
 * every teardown it registers onto `cleanupFunctions`.
 *
 * Children are deliberately **not** handled here: `UltraComponent`, `UltraActivity`,
 * and `UltraLink` each append children slightly differently (e.g. `UltraActivity`
 * needs to track fragment children separately for its visibility targeting), so that
 * step stays local to each caller.
 *
 * This runs for every element, so an absent prop must not allocate anything.
 * @internal
 */
function applyUltraElementProps<T extends HTMLElement>(
    node: UltraLightElement,
    { eventHandler, attributes, styles, className, trigger, onMount, cleanup }: UltraElementProps<T>,
    cleanupFunctions: UltraCleanupFunction[]
): void {

    const element = node as T & UltraLightElement;
    // Registered before any subscription, so that disposal sets the flag first.
    const isDisposed = onMount?.length || trigger?.some(t => t.runOnMount)
        ? watchScopeDisposal()
        : undefined;

    if (eventHandler) {
        for (const event of Object.keys(eventHandler) as (keyof HTMLElementEventMap)[]) {
            const handler = eventHandler[event] as EventListenerOrEventListenerObject | undefined;
            if (handler) wireListener(node, event, handler, cleanupFunctions);
        }
    }

    if (attributes) {
        for (const key of Object.keys(attributes) as (keyof AllHTMLAttributes)[]) {
            try {
                node.setAttribute(key as string, attributes[key] as string);
            } catch (error) {
                console.error(`attribute ${String(key)}:`, error);
            }
        }
    }

    if (styles) {
        for (const key of Object.keys(styles)) {
            try {
                (node.style as unknown as Record<string, string>)[key] = styles[key as keyof CSSStyleDeclaration] as string;
            } catch (error) {
                console.error(`style ${key}:`, error);
            }
        }
    }

    if (className) {
        for (const cls of className) {
            try {
                if (cls) node.classList.add(cls);
            } catch (error) {
                console.error(`class ${cls}:`, error);
            }
        }
    }

    if (onMount) {
        for (const fn of onMount) wireOnMount<T>(element, fn, isDisposed!, cleanupFunctions);
    }

    if (trigger) {
        for (const t of trigger) wireTrigger<T>(element, t, isDisposed, cleanupFunctions);
    }

    if (cleanup) cleanupFunctions.push(...cleanup);

}

/**
 * This functional component is used to create a link element that works within
 * the UltraRouter context. Beyond navigation, it accepts the same shared
 * {@link UltraElementProps} as `UltraComponent`/`UltraActivity` (event handlers,
 * attributes, styles, triggers, onMount callbacks, cleanup), applied to the
 * underlying anchor element.
 */
export function UltraLink({
    href,
    children = [],
    viewTransition = false,
    className = [],
    eventHandler,
    attributes,
    styles,
    trigger,
    onMount,
    cleanup
}: {
    /**
     * The href of the link. It should be a relative path.
     */
    href: string;
    /**
     * When true, the link will be transitioned to the new page using the viewtransition API.
     * This is useful for transitioning between pages with animations.
     */
    viewTransition?: boolean;
} & UltraElementProps<HTMLAnchorElement>): UltraLightElement {
    if (!href) {
        console.warn('UltraLink: no href');
    }
    const link = document.createElement('a') as UltraLightAnchor;
    link.href = href;
    function clickHandler(
        e: MouseEvent
    ): void {
        if (e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || (link.target && link.target !== '_self') || link.origin !== window.location.origin) return;
        e.preventDefault();
        if (window.location.pathname === href) return;
        pushRoute(href, viewTransition, 'UltraLink');
    }
    const cleanupFunctions: UltraCleanupFunction[] = [];

    children.forEach(child => {
        if (!child) return;
        const childElement = toChild(child);
        if (childElement) {
            link.appendChild(childElement);
        }
    });
    className.forEach(sel => {
        if (!sel) return;
        link.classList.add(sel);
    });

    applyUltraElementProps(
        link,
        { eventHandler, attributes, styles, trigger, onMount, cleanup },
        cleanupFunctions
    );

    link.addEventListener('click', clickHandler);

    cleanupFunctions.push(() => link.removeEventListener('click', clickHandler));
    setCleanup(link, cleanupFunctions, 'UltraLink: cleanup:');
    return link;
}

/**
 * This functional component is used to create a fragment of HTML components. Useful 
 * when needing to render multiple elements at once. It accepts null values for conditional rendering.
 * @param children 
 * @returns 
 */
export function UltraFragment(
    ...children: (string | HTMLElement | Node | null)[]
): DocumentFragment {

    const fragment = document.createDocumentFragment();

    children.forEach(component => {
        if (!component) return;
        const element = parseHTMLString(component);
        if (element) {
            fragment.appendChild(element);
        }
    });

    return fragment;

}

/**
 * Safely replaces `parent`'s children with `newChildren`, the way the native
 * `Element.replaceChildren()` does — except any outgoing child that carries
 * an `_cleanup` (i.e. was itself built with `UltraComponent`/`UltraActivity`/
 * `UltraLink`, or has `_cleanup` set manually) has it invoked first, so event
 * listeners, trigger subscriptions, and `onMount`-returned cleanups don't
 * leak. Plain nodes without `_cleanup` are skipped, not touched.
 *
 * Prefer this over calling `parent.replaceChildren(...)` directly whenever
 * `parent` may contain `UltraLightElement` children — the native API gives
 * no hook into node removal, so nothing else in ultra-light.js can run that
 * cleanup on your behalf.
 * @param parent The element whose children are being replaced.
 * @param newChildren The new children (strings, `HTMLElement`s, or `Node`s;
 * `null`/`undefined` entries are skipped for conditional rendering).
 * @returns
 */
export function ultraReplaceChildren(
    parent: HTMLElement,
    ...newChildren: (string | HTMLElement | Node | null | undefined)[]
): void {

    const parsedChildren: (HTMLElement | Node)[] = [];
    newChildren.forEach(child => {
        if (!child) return;
        const element = parseHTMLString(child);
        if (element) parsedChildren.push(element);
    });

    // A Set keeps the keep-check O(1); skipped entirely when nothing is incoming.
    const incoming = parsedChildren.length ? new Set<Node>(parsedChildren) : null;
    parent.childNodes.forEach(outgoing => {
        if (incoming?.has(outgoing)) return;
        try {
            ultraDispose(outgoing);
        } catch (error) {
            console.error('ultraReplaceChildren: cleanup:', error);
        }
    });

    parent.replaceChildren(...parsedChildren);

}

/**
 * This functional component wraps one or more component factories in a
 * try/catch, rendering `fallback` instead if any factory throws. A single
 * factory's result is returned directly; multiple factories are combined
 * with {@link UltraFragment}. Synchronous only — a rejected promise from an
 * async factory is not caught.
 * @param props Object containing `factories` (a single factory or array of
 * factories) and `fallback` (receives the caught error, returns the
 * replacement element).
 * @returns
 */
export function UltraErrorBoundary({
    factories,
    fallback
}: UltraErrorBoundaryProps): UltraLightElement | DocumentFragment {

    try {
        if (!Array.isArray(factories)) {
            return factories();
        }
        return UltraFragment(...factories.map(factory => factory()));
    } catch (error) {
        return fallback(error);
    }

}

/**
 * This functional component is used to create a custom HTML element with event handlers, styles, children, triggers, and cleanup functions.
 * Only one parent component will be rendered per instance of this component.
 * @param props Object containing `component` plus the shared {@link UltraElementProps} (eventHandler, attributes, styles, className, children, trigger, onMount, cleanup).
 * @returns
 */
export function UltraComponent<
    C extends UltraRenderableElement = UltraRenderableElement,
    T extends HTMLElement = UltraElementOf<C>
>({
    component,
    eventHandler,
    attributes,
    styles,
    className,
    children,
    trigger,
    onMount,
    cleanup,
}: {
    /**
     * The parent component to be rendered. It accepts children in plain HTML.
     */
    component: C;
} & UltraElementProps<NoInfer<T>>): UltraLightElement {

    const node = parseHTMLString(component) as UltraLightElement;

    if (!node) {
        console.error('UltraComponent: no node');
        return document.createElement('div') as UltraLightElement;
    }

    const cleanupFunctions: UltraCleanupFunction[] = [];

    //add children

    if (children) {
        for (const child of children) {
            if (!child) continue;
            const childElement = toChild(child);
            if (childElement) {
                node.appendChild(childElement);
            }
        }
    }

    //add shared props: event handlers, attributes, styles, class names, onMount, triggers, cleanup

    applyUltraElementProps(
        node,
        { eventHandler, attributes, styles, className, trigger, onMount, cleanup },
        cleanupFunctions
    );

    //add cleanup function for node

    setCleanup(node, cleanupFunctions, 'UltraComponent: cleanup:');

    return node;

}

/**
 * This component is used to control the visibility of a component based on a state.
 * @param props Object containing `component`, `mode`, `type`, plus the shared {@link UltraElementProps} (eventHandler, attributes, styles, className, children, trigger, onMount, cleanup).
 * @returns
 */
export function UltraActivity<
    C extends UltraRenderableElement | UltraLightElement = UltraRenderableElement,
    T extends HTMLElement = UltraElementOf<C>
>({
    component,
    eventHandler,
    attributes,
    styles,
    className,
    children = [],
    mode,
    trigger,
    type = 'display',
    onMount,
    cleanup
}: {
    /**
     * The parent component to be rendered. It accepts children in plain HTML.
     */
    component: C;
    /**
     * Object containing the state and subscriber functions to control visibility.
     */
    mode: {
        /**
         * Returns a boolean value indicating whether the component should be visible or not.
         * @returns
         */
        state: () => boolean;
        /**
         * Stateful subscriber function(s) that indicate(s) when the state will be checked.
         */
        subscriber: ((fn: () => void) => () => void) | ((fn: () => void) => () => void)[];
    };
    /**
     * Type of activity (display or visibility). Default is 'display'.
     */
    type?: 'display' | 'visibility';
} & UltraElementProps<NoInfer<T>>): UltraLightElement {

    const supportedTypes = ['display', 'visibility'];

    if (!supportedTypes.includes(type)) {
        console.warn(`Activity: unknown type '${type}', using display`);
        type = 'display';
    }

    const element = parseHTMLString(component) as UltraLightElement;

    if (!element) {
        console.error('Activity: no element');
        return document.createElement('div') as UltraLightElement;
    }

    const childrenElements = children.filter(child => child !== null).map(child => parseHTMLString(child));

    const cleanupFunctions: UltraCleanupFunction[] = [];

    //add shared props: event handlers, attributes, styles, class names, onMount, triggers, cleanup
    //(applied before `update()` below so a typed activity's own display/visibility toggle wins over
    //any `styles.display`/`styles.visibility` the caller passed in)

    applyUltraElementProps(
        element,
        { eventHandler, attributes, styles, className, trigger, onMount, cleanup },
        cleanupFunctions
    );

    const fragmentChildren:(HTMLElement|Node)[] = []; //only used when the component is a fragment
    if (element.nodeType === 11 /* DOCUMENT_FRAGMENT_NODE */) {
        Array.from(element.childNodes).forEach(child => fragmentChildren.push(child));
    }
    childrenElements.forEach(childElement => {
        if (childElement) {
            if (element.nodeType === 11 /* DOCUMENT_FRAGMENT_NODE */) {
                fragmentChildren.push(childElement);
            }
            element.appendChild(childElement);
        }
    });

    const shown = new Map<HTMLElement, string>();

    const update = (): void => {
        try {
            const current = mode.state();
            const targets = (element.nodeType === 11 /* DOCUMENT_FRAGMENT_NODE */)
            ? fragmentChildren as HTMLElement[]
            : [element as HTMLElement];
            if (type === 'display') {
                targets.forEach(el => {
                    if (!shown.has(el)) shown.set(el, el.style.display);
                    el.style.display = current ? shown.get(el)! : 'none';
                });
            } else if (type === 'visibility') {
                targets.forEach(el => el.style.visibility = current ? 'visible' : 'hidden');
            }
        } catch (error) {
            console.error('Activity: update:', error);
        }
    };

    if (Array.isArray(mode.subscriber)) {
        mode.subscriber.forEach(subscriber => {
            const unsubscribe = subscriber(update);
            if (unsubscribe) {
                cleanupFunctions.push(unsubscribe);
            }
        });
    } else {
        const unsubscribe = mode.subscriber(update);
        if (unsubscribe) {
            cleanupFunctions.push(unsubscribe);
        }
    }

    update();

    setCleanup(element, cleanupFunctions, 'Activity: cleanup:');

    return element;

}

/** @internal The start of an unquoted `url()`. A quoted one holds a normal string. */
const CSS_URL = /url\(\s*(?=[^\s"'])/.source;

/** @internal Comments, strings and unquoted `url()`s, which can hold any character. */
const CSS_TEXT = /\/\*(?:(?!\*\/)[^])*(?:\*\/|$)|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'/.source
    + `|${CSS_URL}(?:\\\\[^]|[^\\\\)])*(?:\\)|$)`;

/**
 * @internal The rest of a statement, up to its `{`, `}` or `;`. Each part can match
 * in one way only (hence the `CSS_URL` guard), or a failed match takes exponential time.
 */
const CSS_REST = `(?:${CSS_TEXT}|\\\\[\\s\\S]|/(?!\\*)|(?!${CSS_URL})[^{};"'\\\\/])*`;

/**
 * @internal A class selector (group 1), or text to step over. Only a statement
 * that opens a block holds selectors, so a class must have a `{` ahead of it.
 * `@scope` is the only at-rule whose prelude holds class selectors to scope.
 */
const CSS_CLASS = new RegExp(
    `${CSS_TEXT}|@(?!scope)${CSS_REST}|\\\\.`
    + `|\\.(?!\\d)((?:\\\\(?:[\\da-f]{1,6}\\s?|.)|[\\w\\u0080-\\uffff-])+)(?=${CSS_REST}\\{)`,
    'gi'
);

/** @internal What has been injected into one `Document`, stored on it. */
type StyleDocument = Document & {
    _ultra?: { cache: Map<string, Record<string, string>>; last?: Element };
};

/**
 * @internal Adds one `<style>` per call: appending to a shared element makes the
 * browser parse all of it again. Each goes after the previous one, so the cascade
 * follows call order. The first has the id `ultra-styles`.
 */
function injectStyle(document: Document, sheets: NonNullable<StyleDocument['_ultra']>, css: string): void {
    const style = document.createElement('style');
    style.textContent = css;
    if (sheets.last?.isConnected) {
        sheets.last.after(style);
    } else {
        style.id = 'ultra-styles';
        document.head.appendChild(style);
    }
    sheets.last = style;
}

/**
 * Returns a map of class names and their corresponding hashed class names.
 * Alternative to css modules.
 * @param cssString A valid CSS context.
 * @returns 
 */
export function ultraStyles(
    cssString: string,
    document?: Document
): Record<string, string> {

    if (!document) document = window.document;
    
    if (!cssString || typeof cssString !== 'string') {
        console.warn('ultraStyles: invalid cssString');
        return {};
    }

    const hash = stableHash(cssString);

    const sheets = (document as StyleDocument)._ultra ||= { cache: new Map<string, Record<string, string>>() };

    const hit = sheets.cache.get(hash);
    if (hit) return hit;

    const classMap: Record<string, string> = {};

    // A single pass, so one name can never be replaced inside another.
    const scopedCSS = cssString.replace(CSS_CLASS, (token, name: string | undefined) => {
        if (!name) return token;
        // Keys are the unescaped names (`.md\:flex` is `md:flex`).
        const key = name.replace(/\\(?:([\da-f]{1,6})\s?|(.))/gi, (_match, hex: string | undefined, char: string) =>
            hex ? String.fromCodePoint(parseInt(hex, 16) % 0x110000 || 0xfffd) : char);
        classMap[key] = `${key}_${hash}`;
        return `${token}_${hash}`;
    });

    injectStyle(document, sheets, scopedCSS);

    sheets.cache.set(hash, classMap);

    return classMap;
}

/**
 * Returns a stateful object that contains ultraState getters, setters, and subscribers.
 * Useful for managing complex states, global contexts, or nested states. Accepts functions as values.
 * Functions are called with the state object as the first argument.
 * @param initialComp Initial composite state object.
 * @param freeze Optional parameter to freeze ALL the state objects. Default is false.
 * @returns 
 */
export function ultraCompState<T extends Record<string, unknown>>(
    initialComp: T,
    freeze = false
): UltraCompStateResult<T> {
    if (typeof initialComp !== 'object' || initialComp === null) {
        throw new Error('ultraCompState: initial value must be an object');
    }
    const comp: Record<string, unknown> = {};
    (Object.keys(initialComp) as (keyof T)[]).forEach(key => {
        if (typeof initialComp[key] === 'function') {
            const fn = initialComp[key] as (...args: unknown[]) => unknown;
            comp[key as string] = (...args: unknown[]) => fn(comp, ...args);
            return;
        }
        const [getValue, setValue, subscribeToValue] = ultraState(initialComp[key], freeze);
        comp[key as string] = {
            get: getValue,
            set: setValue,
            subscribe: subscribeToValue,
        };
    });
    return comp as UltraCompStateResult<T>;
}

export function ultraQuery() {

    const [cache, setCache, subscribeToCache] = ultraState<Record<string, unknown>>({});
    const [isFetching, setIsFetching, subscribeToFetching] = ultraState<boolean>(false);
    const [hasError, setHasError, subscribeToHasError] = ultraState<boolean>(false);
    const [error, setError, subscribeToError] = ultraState<unknown>(null);

    const timerMap = new Map<string, ReturnType<typeof setTimeout>>();
    const pendingMap = new Map<string, Promise<void>>();

    const invalidateCache = (key: string) => {
        const newCache = { ...cache() };
        delete newCache[key];
        setCache(newCache);
        if (timerMap.has(key)) {
            clearTimeout(timerMap.get(key));
            timerMap.delete(key);
        }
    };

    const addCache = (key: string, value: unknown, staleTime: number) => {
        if (timerMap.has(key)) {
            clearTimeout(timerMap.get(key));
        }
        setCache({ ...cache(), [key]: value });
        const timer = setTimeout(() => {
            invalidateCache(key);
        }, staleTime);
        timerMap.set(key, timer);
    };

    const fetch = async (
        key: string,
        fetcher: () => Promise<unknown>,
        staleTime: number = 5 * 60 * 1000
    ) => {
        if (Object.hasOwn(cache(), key)) {
            return {
                hasError,
                isFetching,
                data: cache()[key],
            };
        }

        if (pendingMap.has(key)) {
            await pendingMap.get(key);
            return {
                hasError,
                isFetching,
                data: cache()[key],
            };
        }

        setIsFetching(true);
        setHasError(false);
        setError(null);

        const pending: Promise<void> = (async () => {
            try {
                const data = await fetcher();
                addCache(key, data, staleTime);
            } catch (error) {
                setHasError(true);
                setError(error);
            } finally {
                setIsFetching(false);
                pendingMap.delete(key);
            }
        })();

        pendingMap.set(key, pending);
        await pending;

        return {
            hasError,
            isFetching,
            data: cache()[key],
        };
    };

    return {
        //states
        fetch,
        isFetching,
        hasError,
        error,
        //subscriber
        subscribeToFetching,
        subscribeToHasError,
        subscribeToError,
        subscribeToCache,
        //functions
        cache,
        invalidateCache,
    };

}

/**
 * Utility function to create a portal element outside of the application flow.
 * @param app A selector that identifies the application element.
 * @param portal A component to be ported to the application.
 */
export function ultraPortal(
    app: string | HTMLElement,
    portal: UltraRenderableElement
){  
    
    const $app = (typeof app === 'string') ? document.querySelector(app) : app;
    if (!$app) {
        throw new Error('UltraPortal: selector matched nothing');
    }

    const $portalElement = parseHTMLString(portal);
    if (!$portalElement) {
        throw new Error('UltraPortal: invalid element');
    }

    $app.after($portalElement);

}

function isValidCssObject(
    value: unknown
) {
    return (
        value !== null &&
        typeof value === 'object' &&
        !Array.isArray(value) &&
        Object.getPrototypeOf(value) === Object.prototype &&
        Object.keys(value).length > 0
    );
}

/**
 * Identity memo for `ultraStyles2`, keyed per Document then per object, so a
 * repeated call with the same object skips `JSON.stringify` + hashing.
 * Only frozen objects are memoized: a mutable object could change between
 * calls and would otherwise return stale class names.
 * @internal
 */
const styleIdentityCache = new WeakMap<Document, WeakMap<object, Record<string, string>>>();

export function ultraStyles2<T extends Record<string, CSSProperties>>(
    cssObject: T,
    document: Document = window.document
): Record<keyof T, string> {

    if (!isValidCssObject(cssObject)) {
        console.warn('ultraStyles2: invalid cssObject');
        return {} as Record<keyof T, string>;
    }

    const memoizable = Object.isFrozen(cssObject);
    if (memoizable) {
        const hit = styleIdentityCache.get(document)?.get(cssObject);
        if (hit) return hit as Record<keyof T, string>;
    }

    const sheets = (document as StyleDocument)._ultra ||= { cache: new Map<string, Record<string, string>>() };

    const returnable: Record<string, string> = {};
    const hash = stableHash(JSON.stringify(cssObject));

    const remember = (result: Record<string, string>): void => {
        if (!memoizable) return;
        let perDoc = styleIdentityCache.get(document);
        if (!perDoc) styleIdentityCache.set(document, perDoc = new WeakMap());
        perDoc.set(cssObject, result);
    };

    const cached = sheets.cache.get(hash);
    if (cached) {
        remember(cached);
        return cached as Record<keyof T, string>;
    }

    let cssString = '';

    for (const selector of Object.keys(cssObject)) {
        const className = `${selector}_${hash}`;
        returnable[selector] = className;
        cssString += `.${className}{`;
        const styles = cssObject[selector];
        for (const prop in styles) {
            const value = styles[prop as keyof CSSProperties];
            if (value === undefined || value === null) continue;
            const kebabProp = prop.replace(/[A-Z]/g, m => `-${m.toLowerCase()}`)
            cssString += `${kebabProp}:${String(value)};`;
        }
        cssString += `}\n`;
    }

    injectStyle(document, sheets, cssString);

    sheets.cache.set(hash, returnable);
    remember(returnable);

    return returnable as Record<keyof T, string>;

}