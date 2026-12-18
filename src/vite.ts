/**
 * Vite plugin that extracts static `ultraStyles` calls into virtual CSS modules.
 *
 * The plugin runs after Vite's own TypeScript/JSX transform, so it only has to
 * understand plain JavaScript.
 */
import { createHash } from 'node:crypto';
import { SourceMap, type SourceMapPayload } from 'node:module';
import { normalizePath, preprocessCSS, type Plugin, type ResolvedConfig, type Rollup } from 'vite';

/** @internal ESTree node, read structurally: the parser's own types are not a dependency. */
interface Node {
    type: string;
    start: number;
    end: number;
    [key: string]: unknown;
}

/** @internal */
type Binding =
    | { kind: 'const'; init: Node; scope: Scope }
    | { kind: 'ultraStyles' | 'namespace' | 'opaque' };

/** @internal */
interface Scope {
    parent: Scope | null;
    isFunction: boolean;
    bindings: Map<string, Binding>;
}

/** @internal */
interface Position {
    line: number;
    column: number;
}

/** @internal */
interface SourceMapData {
    version: 3;
    sources: string[];
    sourcesContent: string[];
    names: string[];
    mappings: string;
}

/** @internal */
interface VirtualModule {
    css: string;
    map: SourceMapData;
}

const PACKAGE_NAME = 'ultra-light-js';
const VIRTUAL_ID = /\/ultra-[a-z0-9-]+\.module\.css$/;
const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function isNode(value: unknown): value is Node {
    return typeof value === 'object' && value !== null && typeof (value as Node).type === 'string';
}

/** Names bound by a declaration pattern (identifier or destructuring). */
function patternNames(pattern: unknown): string[] {
    if (!isNode(pattern)) return [];
    switch (pattern.type) {
        case 'Identifier': return [pattern.name as string];
        case 'ObjectPattern': return (pattern.properties as Node[])
            .flatMap(p => patternNames(p.type === 'RestElement' ? p.argument : p.value));
        case 'ArrayPattern': return (pattern.elements as unknown[]).flatMap(patternNames);
        case 'RestElement': return patternNames(pattern.argument);
        case 'AssignmentPattern': return patternNames(pattern.left);
        default: return [];
    }
}

function declare(scope: Scope, pattern: unknown): void {
    patternNames(pattern).forEach(name => scope.bindings.set(name, { kind: 'opaque' }));
}

function lookup(scope: Scope | null, name: string): Binding | undefined {
    for (; scope; scope = scope.parent) {
        const binding = scope.bindings.get(name);
        if (binding) return binding;
    }
    return undefined;
}

/**
 * Walks the program, builds lexical scopes and records every call. The caller
 * resolves the calls after the walk, so hoisted and later declarations are known.
 */
function collectCalls(program: Node): { node: Node; scope: Scope }[] {
    const calls: { node: Node; scope: Scope }[] = [];

    function visit(node: Node, scope: Scope): void {
        let inner = scope;
        const open = (isFunction: boolean): Scope =>
            (inner = { parent: scope, isFunction, bindings: new Map() });

        switch (node.type) {
            case 'ImportDeclaration': {
                const fromUltra = (node.source as Node).value === PACKAGE_NAME;
                for (const spec of node.specifiers as Node[]) {
                    const local = (spec.local as Node).name as string;
                    const imported = spec.imported as Node | undefined;
                    let kind: 'ultraStyles' | 'namespace' | 'opaque' = 'opaque';
                    if (fromUltra && spec.type === 'ImportNamespaceSpecifier') kind = 'namespace';
                    else if (fromUltra && (imported?.name ?? imported?.value) === 'ultraStyles') kind = 'ultraStyles';
                    scope.bindings.set(local, { kind });
                }
                return;
            }
            case 'VariableDeclaration': {
                let target = scope;
                while (node.kind === 'var' && !target.isFunction && target.parent) target = target.parent;
                for (const declarator of node.declarations as Node[]) {
                    const id = declarator.id as Node;
                    if (node.kind === 'const' && id.type === 'Identifier' && isNode(declarator.init)) {
                        target.bindings.set(id.name as string, { kind: 'const', init: declarator.init, scope: target });
                    } else {
                        declare(target, id);
                    }
                }
                break;
            }
            case 'FunctionDeclaration':
            case 'FunctionExpression':
            case 'ArrowFunctionExpression':
                if (node.type === 'FunctionDeclaration') declare(scope, node.id);
                open(true);
                if (node.type === 'FunctionExpression') declare(inner, node.id);
                (node.params as Node[]).forEach(param => declare(inner, param));
                break;
            case 'ClassDeclaration':
                declare(scope, node.id);
                break;
            case 'ClassExpression':
                declare(open(false), node.id);
                break;
            case 'CatchClause':
                declare(open(false), node.param);
                break;
            case 'BlockStatement':
            case 'ForStatement':
            case 'ForInStatement':
            case 'ForOfStatement':
            case 'SwitchStatement':
                open(false);
                break;
            case 'StaticBlock':
                open(true);
                break;
            case 'CallExpression':
                calls.push({ node, scope });
                break;
        }

        for (const value of Object.values(node)) {
            for (const child of Array.isArray(value) ? value : [value]) {
                if (isNode(child)) visit(child, inner);
            }
        }
    }

    visit(program, { parent: null, isFunction: true, bindings: new Map() });
    return calls;
}

function isUltraStylesCall(call: Node, scope: Scope): boolean {
    const callee = call.callee as Node;
    if (callee.type === 'Identifier') {
        return lookup(scope, callee.name as string)?.kind === 'ultraStyles';
    }
    if (callee.type !== 'MemberExpression') return false;
    const object = callee.object as Node;
    const property = callee.property as Node;
    const propertyName = callee.computed ? property.value : property.name;
    return object.type === 'Identifier'
        && lookup(scope, object.name as string)?.kind === 'namespace'
        && propertyName === 'ultraStyles';
}

/**
 * Resolves an expression to a string or number without running code.
 * `origin` is the literal that holds the text, used for CSS source maps.
 */
function evaluate(
    node: Node,
    scope: Scope,
    seen = new Set<Node>()
): { value: string | number; origin: Node } | undefined {
    if (node.type === 'Literal') {
        const { value } = node;
        return typeof value === 'string' || typeof value === 'number' ? { value, origin: node } : undefined;
    }
    if (node.type === 'UnaryExpression' && node.operator === '-') {
        const result = evaluate(node.argument as Node, scope, seen);
        return typeof result?.value === 'number' ? { value: -result.value, origin: node } : undefined;
    }
    if (node.type === 'TemplateLiteral') {
        const expressions = node.expressions as Node[];
        let text = '';
        for (const [i, quasi] of (node.quasis as Node[]).entries()) {
            text += (quasi.value as { cooked: string }).cooked;
            const expression = expressions[i];
            if (!expression) continue;
            const result = evaluate(expression, scope, seen);
            if (!result) return undefined;
            text += String(result.value);
        }
        return { value: text, origin: node };
    }
    if (node.type === 'Identifier') {
        const binding = lookup(scope, node.name as string);
        if (binding?.kind !== 'const' || seen.has(binding.init)) return undefined;
        // `seen` tracks only the current chain, so one expression can use a const twice.
        seen.add(binding.init);
        const result = evaluate(binding.init, binding.scope, seen);
        seen.delete(binding.init);
        return result;
    }
    return undefined;
}

/** Wraps animation names in `global()` so CSS modules leaves the reference unhashed. */
function globalizeAnimation(value: string): string {
    // The pattern matches strings, comments and functions (with one level of
    // nesting) first. This skips their contents.
    return value.replace(
        /("[^"]*"|'[^']*'|\/\*[\s\S]*?\*\/|[\w-]+\((?:[^()]|\([^()]*\))*\))|![\w-]+|(?<![\w.#-])(-?[a-zA-Z_\u0080-\uFFFF][\w\u0080-\uFFFF-]*|--[\w-]+)/g,
        (match, _skipped: string | undefined, name: string | undefined) => name ? `global(${name})` : match
    );
}

function globalizeIds(selector: string): string {
    let depth = 0;
    return selector.replace(
        /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\*[\s\S]*?\*\/|\\.)|([[\]])|#(?:\\.|[\w\u0080-\uFFFF-])+/g,
        (match, skipped: string | undefined, bracket: string | undefined) => {
            if (bracket) depth += bracket === '[' ? 1 : -1;
            return skipped || bracket || depth > 0 ? match : `:global(${match})`;
        }
    );
}

/**
 * The runtime `ultraStyles` only scopes class names. CSS modules also scopes
 * ids, `@keyframes` names and animation references. This function marks them global.
 */
function keepNonClassNamesGlobal(css: string): string {
    // Comments, strings, escapes and url() may contain `{`, `}` or `;`.
    const token = /\/\*[\s\S]*?(?:\*\/|$)|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|url\(\s*[^"')\s][^)]*\)|\\[\s\S]|[{};]/gi;
    let output = '';
    let last = 0;

    const flush = (end: number, delimiter: string): void => {
        const statement = css.slice(last, end);
        const [, lead = '', body = ''] = /^((?:\s|\/\*[\s\S]*?\*\/)*)([\s\S]*)$/.exec(statement) ?? [];
        let rewritten = body;
        if (delimiter === '{') {
            if (/^@[\w-]*keyframes\s/i.test(body)) {
                rewritten = body.replace(/^(\S+\s+)([^\s"'(:]+)(\s*)$/, '$1:global($2)$3');
            } else if (!body.startsWith('@') || /^@scope\b/i.test(body)) {
                rewritten = globalizeIds(body);
            }
        } else {
            rewritten = body.replace(
                /^((?:-[a-z]+-)?animation(?:-name)?\s*:)([\s\S]*)$/i,
                (_match, prop: string, value: string) => prop + globalizeAnimation(value)
            );
        }
        output += lead + rewritten + delimiter;
        last = end + delimiter.length;
    };

    for (const match of css.matchAll(token)) {
        if ('{};'.includes(match[0])) flush(match.index, match[0]);
    }
    flush(css.length, '');
    return output;
}

/** Relative `url()` targets, without query or hash. */
function relativeUrls(css: string): string[] {
    const urls: string[] = [];
    const pattern = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/gi;
    for (const match of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(pattern)) {
        const url = match[1] ?? match[2] ?? match[3] ?? '';
        // Skips `/absolute`, `#fragment` and anything with a scheme (`https:`, `data:`).
        if (url && !/^(?:[/#]|[a-z][a-z0-9+.-]*:)/i.test(url)) urls.push(url.replace(/[?#].*$/, ''));
    }
    return urls;
}

function encodeVlq(value: number): string {
    let rest = value < 0 ? (-value << 1) | 1 : value << 1;
    let output = '';
    do {
        const digit = rest & 31;
        rest >>>= 5;
        output += BASE64[rest > 0 ? digit | 32 : digit];
    } while (rest > 0);
    return output;
}

/** Encodes `[generatedColumn, originalLine, originalColumn]` segments per generated line. */
function encodeMappings(lines: [number, number, number][][]): string {
    let previousLine = 0;
    let previousColumn = 0;
    return lines.map(segments => {
        let previousGenerated = 0;
        return segments.map(([generated, line, column]) => {
            const encoded = encodeVlq(generated - previousGenerated) + encodeVlq(0)
                + encodeVlq(line - previousLine) + encodeVlq(column - previousColumn);
            previousGenerated = generated;
            previousLine = line;
            previousColumn = column;
            return encoded;
        }).join(',');
    }).join(';');
}

/** Returns a lookup from a position in the transformed code to the original source. */
function originalPositions(map: SourceMapPayload): (position: Position) => Position {
    const sourceMap = new SourceMap(map);
    return position => {
        const entry = sourceMap.findEntry(position.line, position.column);
        return 'originalLine' in entry ? { line: entry.originalLine, column: entry.originalColumn } : position;
    };
}

function positionAt(code: string, offset: number): Position {
    const before = code.slice(0, offset).split('\n');
    return { line: before.length - 1, column: before[before.length - 1]!.length };
}

/**
 * Applies the replacements and appends `footer`. Replacements keep the line
 * count, so the map only has to track columns.
 */
function rewrite(
    code: string,
    replacements: { start: number; end: number; text: string }[],
    footer: string,
    source: string
): { code: string; map: SourceMapData } {
    const lines: [number, number, number][][] = [[]];
    let output = '';
    let generatedColumn = 0;
    const original: Position = { line: 0, column: 0 };
    let last = 0;

    const emit = (text: string, replaced?: string): void => {
        const mark = (): void => {
            lines[lines.length - 1]!.push([generatedColumn, original.line, original.column]);
        };
        if (replaced !== undefined) mark();
        for (const part of text.match(/\n|\w+|[^\w\n]+/g) ?? []) {
            if (part === '\n') {
                lines.push([]);
                generatedColumn = 0;
            } else {
                if (replaced === undefined) mark();
                generatedColumn += part.length;
            }
            if (replaced !== undefined) continue;
            if (part === '\n') {
                original.line++;
                original.column = 0;
            } else {
                original.column += part.length;
            }
        }
        if (replaced !== undefined) {
            const end = positionAt(replaced, replaced.length);
            original.column = end.line ? end.column : original.column + end.column;
            original.line += end.line;
        }
        output += text;
    };

    for (const { start, end, text } of [...replacements].sort((a, b) => a.start - b.start)) {
        const replaced = code.slice(start, end);
        emit(code.slice(last, start));
        emit(text + '\n'.repeat(replaced.split('\n').length - 1), replaced);
        last = end;
    }
    emit(code.slice(last));

    return {
        code: `${output}\n${footer}`,
        map: { version: 3, sources: [source], sourcesContent: [code], names: [], mappings: encodeMappings(lines) },
    };
}

/**
 * Extracts static `ultraStyles` calls imported from `ultra-light-js` into
 * virtual CSS modules. Their CSS then goes through Vite's CSS pipeline, and the
 * runtime does not inject it. A call that the plugin cannot resolve statically
 * stays on the runtime path, and the plugin reports a warning.
 *
 * @returns The plugins to add to `plugins` in the Vite config.
 */
export function ultraStylesPlugin(): Plugin[] {
    let config: ResolvedConfig;
    /** Config with default CSS modules settings, used to list the original class names. */
    let namesConfig: ResolvedConfig;
    let keysConfig: ResolvedConfig;
    /** Whether the CSS module's own export map is keyed by the original class names. */
    let exportsOriginals = false;
    const modules = new Map<string, VirtualModule>();
    /** Export map of each processed virtual module, as Vite's `getJSON` reports it. */
    const exported = new Map<string, object>();

    const withModules = (options: object): ResolvedConfig =>
        ({ ...config, css: { ...config.css, modules: options } });

    /** The key Vite exports a class under, which `localsConvention` may change. */
    async function exportedKey(name: string): Promise<string> {
        const options = config.css.modules || {};
        const convention = options.localsConvention;
        const keepsOriginal = typeof convention !== 'function' && !convention?.endsWith('Only');
        if (keepsOriginal) return name;
        const selector = name.replace(/[^\w\u0080-\uFFFF-]/g, '\\$&').replace(/^\d/, '\\3$& ');
        const probe = await preprocessCSS(`.${selector}{}`, `${config.root}/ultra-probe.module.css`, keysConfig);
        return Object.keys(probe.modules ?? {})[0] ?? name;
    }

    /**
     * Lists the original class names. When the export map has them, the module is
     * loaded here and Vite reuses that result, so its CSS is processed only once.
     * Other settings rename or drop keys, which needs a second pass with defaults.
     */
    async function classNames(css: string, id: string, context: Rollup.PluginContext): Promise<string[]> {
        if (!exportsOriginals) return Object.keys((await preprocessCSS(css, id, namesConfig)).modules ?? {});
        if (!exported.has(id)) await context.load({ id });
        return Object.keys(exported.get(id) ?? {});
    }

    /** Lists `[originalName, exportedKey]` pairs for every class in the CSS. */
    async function classKeys(css: string, id: string, context: Rollup.PluginContext): Promise<[string, string][]> {
        const names = await classNames(css, id, context);
        const keys = await Promise.all(names
            .map(async (name): Promise<[string, string]> => [name, await exportedKey(name)]));
        if (new Set(keys.map(([, key]) => key)).size !== keys.length) {
            throw new Error('two class names collide under css.modules.localsConvention');
        }
        return keys;
    }

    const extract: Plugin = {
        name: 'ultra-light-js:styles',

        configResolved(resolved) {
            config = resolved;
            namesConfig = withModules({});
            if (resolved.css.modules === false) return;
            const options = resolved.css.modules ||= {};
            exportsOriginals = !options.localsConvention && !options.globalModulePaths
                && options.scopeBehaviour !== 'global';
            const { getJSON } = options;
            // The user's callback does not see the virtual modules.
            options.getJSON = (file, json, output) => {
                if (modules.has(file)) exported.set(file, json);
                else getJSON?.(file, json, output);
            };
            keysConfig = withModules({ ...options, getJSON: undefined });
        },

        resolveId(source) {
            const [path = '', query] = source.split('?');
            if (!VIRTUAL_ID.test(path)) return null;
            // The dev server requests modules by URL: root-relative or `/@fs/`.
            const file = path.startsWith('/@fs/') ? path.slice(4).replace(/^\/(?=[a-zA-Z]:)/, '') : path;
            const id = [file, `${config.root}${file}`].find(candidate => modules.has(candidate));
            if (!id) return null;
            return query === undefined ? id : `${id}?${query}`;
        },

        load(id) {
            const module = modules.get(id.split('?')[0]!);
            return module ? { code: module.css, map: module.map } : null;
        },

        async transform(code, id) {
            if (modules.has(id.split('?')[0]!)) return null;
            if (!code.includes(PACKAGE_NAME) || !code.includes('ultraStyles')) return null;

            let program: Node;
            try {
                program = this.parse(code) as unknown as Node;
            } catch {
                return null; // Not JavaScript.
            }

            const calls = collectCalls(program).filter(({ node, scope }) => isUltraStylesCall(node, scope));
            if (!calls.length) return null;

            const file = normalizePath(id.split('?')[0]!);
            const sourceMap = this.getCombinedSourcemap();
            const toOriginal = originalPositions(sourceMap as unknown as SourceMapPayload);
            const original = sourceMap.sourcesContent?.[0] ?? code;
            const replacements: { start: number; end: number; text: string }[] = [];
            const imports = new Map<string, number>();
            let footer = '';

            for (const { node, scope } of calls) {
                const position = toOriginal(positionAt(code, node.start));
                const location = `${file}:${position.line + 1}`;
                const skip = (reason: string): void =>
                    this.warn(`${location}: ultraStyles call left on the runtime path: ${reason}.`);

                const args = node.arguments as Node[];
                if (config.css.transformer === 'lightningcss') {
                    skip("css.transformer 'lightningcss' is not supported");
                    continue;
                }
                if (config.css.modules === false) {
                    skip('css.modules is disabled');
                    continue;
                }
                if (args.length !== 1) {
                    skip(args.length ? 'it passes a document argument' : 'it has no CSS argument');
                    continue;
                }
                const result = evaluate(args[0]!, scope);
                if (typeof result?.value !== 'string' || !result.value) {
                    skip('the CSS is not a static, non-empty string');
                    continue;
                }
                const css = result.value;
                if (/@import\s+(?!(?:url\(\s*)?["']?(?:https?:)?\/\/)/i.test(css)) {
                    skip('@import of a local file would be inlined and scoped');
                    continue;
                }

                // Identical CSS shares one module. Relative url() resolves from the
                // module's folder, so only files in one source folder share such CSS.
                const urls = relativeUrls(css);
                const folder = urls.length ? file.slice(0, file.lastIndexOf('/')) : config.root;
                const scoped = keepNonClassNamesGlobal(css);
                const hash = createHash('sha256').update(css).digest('hex').slice(0, 16);
                const moduleId = `${folder}/ultra-${hash}.module.css`;

                if (!modules.has(moduleId)) {
                    const first = toOriginal(positionAt(code, result.origin.start));
                    const last = toOriginal(positionAt(code, result.origin.end)).line;
                    const mappings = scoped.split('\n').map((_, i): [number, number, number][] => [[
                        0,
                        Math.min(first.line + i, Math.max(first.line, last)),
                        i ? 0 : first.column,
                    ]]);
                    modules.set(moduleId, {
                        css: scoped,
                        map: {
                            version: 3,
                            sources: [file],
                            sourcesContent: [original],
                            names: [],
                            mappings: encodeMappings(mappings),
                        },
                    });
                }

                let keys: [string, string][];
                try {
                    keys = await classKeys(scoped, moduleId, this);
                } catch (error) {
                    skip(`the CSS could not be processed (${error instanceof Error ? error.message : String(error)})`);
                    continue;
                }

                // Vite only warns about a missing url() target, so check it here.
                if (config.command === 'build') {
                    for (const url of urls) {
                        const found = await this.resolve(url.startsWith('.') ? url : `./${url}`, moduleId)
                            ?? await this.resolve(url, moduleId);
                        if (!found) this.error(`${location}: url(${url}) points to a missing file.`);
                    }
                }

                let index = imports.get(moduleId);
                if (index === undefined) {
                    index = imports.size;
                    imports.set(moduleId, index);
                    // `[name]` or `[name, exportedKey]`, so each name is written once.
                    const entries = keys.map(([name, key]) => JSON.stringify(name === key ? [name] : [name, key]));
                    // JavaScript hoists imports and function declarations, so the
                    // appended code does not change any line number of the module.
                    // The cache returns one instance, as the runtime does.
                    footer += `import __ultraCss${index} from ${JSON.stringify(moduleId)};\n`
                        + `var __ultraMap${index};\n`
                        + `function __ultraStyles${index}() { return __ultraMap${index} ||= `
                        + `__ultraPick(__ultraCss${index}, [${entries.join(', ')}]); }\n`;
                }
                replacements.push({ start: node.start, end: node.end, text: `__ultraStyles${index}()` });
            }

            if (!replacements.length) return null;
            // Maps each original class name to the name the CSS module exports.
            footer += 'function __ultraPick(css, names) { return Object.fromEntries('
                + 'names.map(([name, key = name]) => [name, css[key] ?? name])); }\n';
            return rewrite(code, replacements, footer, file);
        },
    };

    // Vite drops a CSS module whose exports are unused (id-only CSS, ignored
    // result). The runtime always injects, so keep these modules. This runs
    // after Vite's CSS plugins, which would otherwise override the flag.
    const keep: Plugin = {
        name: 'ultra-light-js:styles-keep',
        enforce: 'post',
        transform(code, id) {
            return modules.has(id.split('?')[0]!)
                ? { code, map: null, moduleSideEffects: 'no-treeshake' }
                : null;
        },
    };

    return [extract, keep];
}
