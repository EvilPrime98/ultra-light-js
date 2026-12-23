/**
 * Lint rules for the controlled-component idiom of ultra-light-js.
 * Dependency-free; runs as an ESLint flat-config plugin or an oxlint JS plugin.
 * Rules only report in files that import from 'ultra-light-js' or from the
 * project's `utils/ultra` wrapper, and in `.jsx` / `.tsx` files that use no
 * other JSX framework.
 * JSX rules assume the automatic runtime of ultra-light-js 1.8.0+.
 */

import { createRequire } from 'node:module';

// The plugin ships with the library, so ESLint's cache must see the library's
// version: a hardcoded one would not move on release.
const { version } = createRequire(import.meta.url)('../package.json');

const WRAPPERS = new Set([
  'TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression',
  'TSTypeAssertion', 'ChainExpression', 'ParenthesizedExpression',
]);
const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const SYNC_CALLBACKS = new Set(['map', 'flatMap', 'forEach', 'filter', 'some', 'every', 'find', 'findIndex', 'reduce', 'sort']);
const CONTROL_TAG = /<(button|input|select|textarea)\b/i;
const LIBRARY = /^ultra-light-js(\/|$)/;
// The project's short aliases: `U` (UltraComponent) and `A` (UltraActivity).
const WRAPPER = /(^|\/)utils\/ultra(\.[jt]s)?$/;
const STATE_FILE = /(store|context|state)s?([./\\-]|$)/i;
const STORE_SOURCE = /(^|\/)stores?\/|\.store(\.[jt]s)?$/;
const JSX_FILE = /\.[jt]sx$/i;
const OTHER_JSX = /^(react|react-dom|preact|solid-js|vue|@builder\.io\/qwik)(\/|$)/;
const JSX_PRAGMA = /@jsxImportSource\s+(\S+)/;

const unwrap = (node) => {
  while (node && WRAPPERS.has(node.type)) node = node.expression;
  return node;
};
const isFunction = (node) => Boolean(node) && FUNCTIONS.has(node.type);
const keyName = (property) => {
  if (property?.type !== 'Property' || property.computed) return null;
  return property.key.type === 'Identifier' ? property.key.name : String(property.key.value);
};
const prop = (object, name) => object?.properties?.find((p) => keyName(p) === name);
const calleeName = (node) => (node?.type === 'CallExpression' && node.callee.type === 'Identifier' ? node.callee.name : null);
const methodName = (node) => {
  const callee = node?.type === 'CallExpression' ? unwrap(node.callee) : null;
  return callee?.type === 'MemberExpression' && !callee.computed ? callee.property.name : null;
};
const enclosingFunction = (node) => {
  for (let at = node.parent; at; at = at.parent) if (isFunction(at)) return at;
  return null;
};
const staticText = (node) => {
  if (node?.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node?.type === 'TemplateLiteral') return node.quasis.map((q) => q.value.raw).join(' ');
  return null;
};
const isHtml = (text) => text !== null && text.trimStart().startsWith('<');

const imports = (program) => program.body.filter((s) => s.type === 'ImportDeclaration');

const usesLibrary = (context) => {
  const sources = imports(context.sourceCode.ast).map((s) => s.source.value);
  if (sources.some((from) => LIBRARY.test(from) || WRAPPER.test(from))) return true;
  // With `jsxImportSource` set in the build config, a JSX file needs no import.
  if (!JSX_FILE.test(context.filename) || sources.some((from) => OTHER_JSX.test(from))) return false;
  const pragma = context.sourceCode.getText().match(JSX_PRAGMA)?.[1];
  return !pragma || LIBRARY.test(pragma);
};

const jsxName = ({ name }) => {
  if (name.type === 'JSXIdentifier') return name.name;
  return name.type === 'JSXNamespacedName' ? `${name.namespace.name}:${name.name.name}` : null;
};
const isIntrinsic = (opening) => /^[a-z]/.test(jsxName(opening) ?? '');
const attribute = (opening, name) => opening.attributes.find((a) => a.type === 'JSXAttribute' && jsxName(a) === name);
const attributeValue = (entry) => (entry?.value?.type === 'JSXExpressionContainer' ? entry.value.expression : entry?.value ?? null);
const hasSpread = (opening) => opening.attributes.some((a) => a.type === 'JSXSpreadAttribute');

const builderNames = (program) => {
  const names = new Map();
  for (const statement of imports(program)) {
    const from = statement.source.value;
    const known = LIBRARY.test(from)
      ? { UltraComponent: 'UltraComponent', UltraActivity: 'UltraActivity', UltraLink: 'UltraLink' }
      : WRAPPER.test(from) ? { U: 'UltraComponent', A: 'UltraActivity' } : null;
    if (!known) continue;
    for (const specifier of statement.specifiers) {
      const builder = known[specifier.imported?.name];
      if (builder) names.set(specifier.local.name, builder);
    }
  }
  return names;
};

function helpers(context) {
  const source = context.sourceCode;
  const text = (node) => source.getText(unwrap(node)).replace(/\?\./g, '.').replace(/!/g, '');

  const variable = (identifier) => {
    for (let scope = source.getScope(identifier); scope; scope = scope.upper) {
      const found = scope.set.get(identifier.name);
      if (found) return found;
    }
    return null;
  };

  const definition = (identifier) => {
    const def = variable(identifier)?.defs[0];
    if (!def) return null;
    if (def.type === 'FunctionName') return def.node;
    return def.type === 'Variable' && def.node.id.type === 'Identifier' ? unwrap(def.node.init) : null;
  };

  const resolveFunction = (node) => {
    const expression = unwrap(node);
    if (isFunction(expression)) return expression;
    if (expression?.type !== 'Identifier') return null;
    const found = definition(expression);
    return isFunction(found) ? found : null;
  };

  const stateSlot = (identifier) => {
    if (identifier?.type !== 'Identifier') return null;
    const def = variable(identifier)?.defs[0];
    const declarator = def?.type === 'Variable' ? def.node : null;
    if (declarator?.id.type !== 'ArrayPattern' || calleeName(unwrap(declarator.init)) !== 'ultraState') return null;
    const index = declarator.id.elements.findIndex((e) => e?.name === identifier.name);
    if (index < 0) return null;
    return { slot: ['get', 'set', 'subscribe'][index], subscribe: declarator.id.elements[2]?.name };
  };

  const walk = (fn, visit) => {
    const step = (node) => {
      if (isFunction(node) && node !== fn && !SYNC_CALLBACKS.has(methodName(node.parent))) return;
      visit(node);
      for (const key of source.visitorKeys[node.type] ?? []) {
        for (const child of [node[key]].flat()) if (child?.type) step(child);
      }
    };
    step(fn);
  };

  const builders = builderNames(source.ast);
  const builderOf = (node) => builders.get(calleeName(unwrap(node))) ?? null;

  const addSubscribers = (raw, target) => {
    let expression = unwrap(raw);
    if (expression?.type === 'Identifier') {
      const found = definition(expression);
      if (found?.type === 'ArrayExpression') expression = found;
    }
    if (expression?.type === 'ArrayExpression') expression.elements.forEach((e) => addSubscribers(e, target));
    else if (expression?.type === 'Identifier' || expression?.type === 'MemberExpression') target.subscribed.add(text(expression));
    else target.unknown = true;
  };

  const stateRead = (call) => {
    if (call.type !== 'CallExpression' || call.arguments.length) return null;
    const callee = unwrap(call.callee);
    if (methodName(call) === 'get') return { subscribe: `${text(callee.object)}.subscribe` };
    const state = stateSlot(callee);
    return state?.slot === 'get' ? { subscribe: state.subscribe } : null;
  };

  return { text, variable, definition, resolveFunction, stateSlot, walk, builderOf, addSubscribers, stateRead };
}

function rule(type, description, message, create, schema = []) {
  return {
    meta: { type, docs: { description }, schema, messages: { default: message } },
    create(context) {
      if (!usesLibrary(context)) return {};
      const report = (node, data) => context.report({ node, messageId: 'default', data });
      return create(context, report, helpers(context));
    },
  };
}

const onPaint = (h, check) => {
  const seen = new Set();
  return {
    Property(node) {
      if (keyName(node) !== 'triggerFunction') return;
      const fn = h.resolveFunction(node.value);
      if (!fn || seen.has(fn)) return;
      seen.add(fn);
      check(fn, node);
    },
  };
};

const onHandler = (h, check) => {
  const wire = (raw) => {
    const value = unwrap(raw);
    // `click: handler` or a wrapper such as `click: on(handler)`.
    for (const candidate of value?.type === 'CallExpression' ? value.arguments : [value]) {
      const fn = h.resolveFunction(candidate);
      if (fn) check(fn);
    }
  };
  const wireAll = (object) => {
    if (object?.type !== 'ObjectExpression') return;
    for (const entry of object.properties) if (entry.type === 'Property') wire(entry.value);
  };
  return {
    Property(node) {
      if (keyName(node) === 'eventHandler') wireAll(node.value);
    },
    JSXAttribute(node) {
      const name = jsxName(node);
      if (name === 'eventHandler') wireAll(attributeValue(node));
      // On a component, `onX` is a callback prop rather than a DOM listener.
      else if (/^on[A-Z]/.test(name ?? '') && name !== 'onMount' && isIntrinsic(node.parent)) wire(attributeValue(node));
    },
  };
};

const onMarkup = (report, pattern) => {
  const check = (node) => {
    const text = staticText(node);
    if (isHtml(text) && pattern.test(text)) report(node);
  };
  return { Literal: check, TemplateLiteral: check };
};

const runsOnMount = (entry) => unwrap(prop(entry, 'runOnMount')?.value)?.value === true;

const namedTriggerFunction = rule('suggestion', 'triggerFunction is a named function',
  'Name this function and pass it to both `trigger` and `onMount`, or set `runOnMount: true`.',
  (context, report) => ({
    Property(node) {
      // With `runOnMount` the function is wired once, so it needs no name to be shared.
      if (keyName(node) !== 'triggerFunction' || runsOnMount(node.parent)) return;
      if (isFunction(unwrap(node.value))) report(node.value);
    },
  }));

const triggerRequiresOnMount = rule('problem', 'every trigger paints on mount',
  'Triggers do not fire on mount: set `runOnMount: true`, or also run `{{name}}` from `onMount`.',
  (context, report, h) => {
    const check = (trigger, mount) => {
      if (trigger?.type !== 'ArrayExpression') return;
      if (mount && mount.type !== 'ArrayExpression') return;
      const mounted = mount?.elements.filter(Boolean) ?? [];
      if (mounted.some((e) => e.type === 'SpreadElement' || unwrap(e).type === 'CallExpression')) return;

      for (const entry of trigger.elements) {
        const wired = prop(entry, 'triggerFunction');
        if (!wired || runsOnMount(entry)) continue;
        const target = unwrap(wired.value);
        if (isFunction(target)) {
          if (!mounted.length) report(wired, { name: 'the same function' });
          continue;
        }
        const name = h.text(target);
        const runsTarget = mounted.some((element) => {
          if (h.text(element) === name) return true;
          const fn = h.resolveFunction(element);
          let calls = false;
          if (fn) h.walk(fn, (n) => { if (n.type === 'CallExpression' && h.text(n.callee) === name) calls = true; });
          return calls;
        });
        if (!runsTarget) report(wired, { name });
      }
    };
    return {
      ObjectExpression(props) {
        if (props.properties.some((p) => p.type === 'SpreadElement')) return;
        check(prop(props, 'trigger')?.value, prop(props, 'onMount')?.value);
      },
      JSXOpeningElement(node) {
        if (hasSpread(node)) return;
        check(attributeValue(attribute(node, 'trigger')), attributeValue(attribute(node, 'onMount')));
      },
    };
  });

const paintReturnsNothing = rule('problem', 'paint has a block body and returns nothing or a cleanup function',
  '{{why}} A returned value is reserved for cleanup.',
  (context, report, h) => onPaint(h, (fn) => {
    if (fn.body.type !== 'BlockStatement') {
      report(fn.body, { why: 'Use a block body.' });
      return;
    }
    h.walk(fn, (node) => {
      if (node.type !== 'ReturnStatement' || !node.argument || enclosingFunction(node) !== fn) return;
      const value = unwrap(node.argument);
      if (h.resolveFunction(value) || value.name === 'undefined') return;
      if (value.type === 'Identifier' && /clean|dispose|unsub|teardown|^(off|stop)/i.test(value.name)) return;
      report(node, { why: 'Return nothing, or an explicit cleanup function.' });
    });
  }));

const noQuerySelector = rule('suggestion', 'no querySelector wiring',
  'Keep a reference to the node, or wire it through its own props, instead of querying for it.',
  (context, report) => {
    const allow = new Set(context.options[0]?.allow ?? ['#app', '#root', 'app', 'root', 'body', 'head']);
    return {
      CallExpression(node) {
        if (!/^(querySelector(All)?|getElementById|getElementsBy\w+)$/.test(methodName(node) ?? '')) return;
        if (allow.has(staticText(node.arguments[0]))) return;
        report(node);
      },
    };
  }, [{ type: 'object', properties: { allow: { type: 'array', items: { type: 'string' } } }, additionalProperties: false }]);

const noDataAttributes = rule('suggestion', 'no data-* hooks',
  'Do not use data-* hooks; give the node its own props and state.',
  (context, report) => ({
    ...onMarkup(report, /<[^>]*\sdata-[\w-]+/),
    MemberExpression(node) {
      if (!node.computed && node.property.name === 'dataset') report(node);
    },
    Property(node) {
      if (keyName(node) !== 'attributes' || node.value.type !== 'ObjectExpression') return;
      for (const entry of node.value.properties) if (keyName(entry)?.startsWith('data-')) report(entry);
    },
    JSXAttribute(node) {
      if (jsxName(node)?.startsWith('data-')) report(node);
    },
  }));

const noAsyncPaint = rule('suggestion', 'prefer resource() over async paint',
  'Async trigger function: model the data as state (`resource`) so loading and errors are explicit.',
  (context, report, h) => onPaint(h, (fn, node) => { if (fn.async) report(node); }));

const triggerSubscribesReadState = rule('problem', 'paint and mode.state subscribe to every state they read',
  '`{{read}}` is read here but `{{subscribe}}` is not among the subscribers, so the node goes stale.',
  (context, report, h) => {
    const missing = (subscribed, read, needed) => {
      if (needed && !subscribed.has(needed)) report(read, { read: h.text(read), subscribe: needed });
    };

    const checkReads = (fn, subscribed) => h.walk(fn, (call) => {
      const read = h.stateRead(call);
      if (read) missing(subscribed, call, read.subscribe);
    });

    const checkMode = (mode) => {
      if (mode?.type !== 'ObjectExpression') return;
      const state = unwrap(prop(mode, 'state')?.value);
      const target = { subscribed: new Set(), unknown: false };
      h.addSubscribers(prop(mode, 'subscriber')?.value, target);
      if (!state || target.unknown) return;
      const fn = h.resolveFunction(state);
      if (fn) checkReads(fn, target.subscribed);
      else {
        const getter = h.stateSlot(state);
        if (getter?.slot === 'get') missing(target.subscribed, state, getter.subscribe);
      }
    };

    const checkTriggers = (trigger) => {
      if (trigger?.type !== 'ArrayExpression') return;
      const paints = new Map();
      for (const entry of trigger.elements) {
        const fn = h.resolveFunction(prop(entry, 'triggerFunction')?.value);
        if (!fn) continue;
        const paint = paints.get(fn) ?? { subscribed: new Set(), unknown: false };
        paints.set(fn, paint);
        h.addSubscribers(prop(entry, 'subscriber')?.value, paint);
      }
      for (const [fn, { subscribed, unknown }] of paints) if (!unknown) checkReads(fn, subscribed);
    };

    return {
      Property(node) {
        if (keyName(node) === 'mode') checkMode(node.value);
        if (keyName(node) === 'trigger') checkTriggers(node.value);
      },
      JSXAttribute(node) {
        if (jsxName(node) === 'mode') checkMode(attributeValue(node));
        if (jsxName(node) === 'trigger') checkTriggers(attributeValue(node));
      },
    };
  });

const noBindingHelpers = rule('suggestion', 'no bind/merge/mountWhen wrappers',
  'Write `trigger` and `onMount` out at the call site instead of returning them from a helper.',
  (context, report) => {
    const check = (value) => {
      const object = unwrap(value);
      if (object?.type !== 'ObjectExpression') return;
      // A bare `onMount` can be an ordinary option; require the wiring shape.
      const trigger = prop(object, 'trigger');
      const mount = prop(object, 'onMount');
      if (trigger?.value.type === 'ArrayExpression' || mount?.value.type === 'ArrayExpression') report(object);
    };
    return {
      ReturnStatement(node) { check(node.argument); },
      'ArrowFunctionExpression > ObjectExpression.body': check,
    };
  });

const noDomWriteInHandler = rule('suggestion', 'DOM mutations live only in paint',
  'DOM write in an event handler: call a setter and let `paint` update the node.',
  (context, report, h) => onHandler(h, (fn) => h.walk(fn, (node) => {
    if (node.type === 'AssignmentExpression' && node.left.type === 'MemberExpression') {
      const target = h.text(node.left);
      if (/\.(textContent|innerHTML|innerText|className|disabled|hidden)$|\.style\.\w+$/.test(target)) report(node);
    }
    if (node.type !== 'CallExpression') return;
    const method = methodName(node);
    const classChange = /^(add|remove|toggle|replace)$/.test(method ?? '') && /classList$/.test(h.text(unwrap(node.callee).object));
    if (classChange || calleeName(node) === 'ultraReplaceChildren'
      || /^(setAttribute|removeAttribute|toggleAttribute|appendChild|replaceChildren|insertAdjacentHTML)$/.test(method ?? '')) report(node);
  })));

const purePaint = rule('problem', 'paint reads state and writes the node, nothing else',
  'Do not set state from a trigger function; do it in an event handler.',
  (context, report, h) => onPaint(h, (fn) => h.walk(fn, (node) => {
    if (node.type === 'CallExpression' && h.stateSlot(unwrap(node.callee))?.slot === 'set') report(node);
  })));

const noEventDelegation = rule('suggestion', 'each control has its own eventHandler',
  '{{why}}',
  (context, report, h) => {
    const nested = (node, value) => {
      const html = staticText(unwrap(value))?.trim();
      if (html && isHtml(html) && html.slice(1).search(CONTROL_TAG) >= 0) {
        report(node, { why: 'Control nested in an HTML string: build it as its own component.' });
      }
    };
    return {
    ...onHandler(h, (fn) => {
      const event = fn.params[0]?.name;
      if (!event) return;
      h.walk(fn, (node) => {
        if (!/^(closest|matches)$/.test(methodName(node) ?? '')) return;
        const receiver = unwrap(unwrap(node.callee).object);
        if (receiver?.type === 'MemberExpression' && receiver.property.name === 'target' && receiver.object.name === event) {
          report(node, { why: 'Delegated handler: give each control its own `eventHandler`.' });
        }
      });
    }),
    'Property:exit'(node) {
      if (keyName(node) === 'component') nested(node, node.value);
    },
    'JSXAttribute:exit'(node) {
      if (jsxName(node) === 'component') nested(node, attributeValue(node));
    },
    };
  });

const noModuleState = rule('suggestion', 'components own their state',
  'Module-level state: declare it inside the component, or move shared state to a store file.',
  (context, report) => {
    const allowed = context.options[0]?.allowFiles ? new RegExp(context.options[0].allowFiles, 'i') : STATE_FILE;
    if (allowed.test(context.filename)) return {};
    return {
      CallExpression(node) {
        if (calleeName(node) === 'ultraState' && !enclosingFunction(node)) report(node);
      },
    };
  }, [{ type: 'object', properties: { allowFiles: { type: 'string' } }, additionalProperties: false }]);

const settersAsCallbacks = rule('suggestion', 'props are { get, subscribe } pairs and onX callbacks',
  'Pass setter `{{name}}` as an `onX` callback, or in a `{ get, set, subscribe }` value prop.',
  (context, report, h) => {
    const isComponent = (name) => Boolean(name) && /^[A-Z]\w*[a-z]/.test(name) && !name.startsWith('Ultra');
    const check = (entries) => {
      // A two-way value prop, the same shape as a store entry.
      if (['get', 'subscribe'].every((required) => entries.some(([, key]) => key === required))) return;
      for (const [node, key, raw] of entries) {
        const value = unwrap(raw);
        if (!key || /^on[A-Z]/.test(key)) continue;
        if (h.stateSlot(value)?.slot === 'set') report(node, { name: value.name });
      }
    };
    return {
      CallExpression(node) {
        const props = node.arguments[0];
        if (!isComponent(calleeName(node)) || props?.type !== 'ObjectExpression') return;
        check(props.properties.map((entry) => [entry, keyName(entry), entry.value]));
      },
      JSXOpeningElement(node) {
        if (!isComponent(jsxName(node))) return;
        check(node.attributes.filter((a) => a.type === 'JSXAttribute')
          .map((entry) => [entry, jsxName(entry), attributeValue(entry)]));
      },
    };
  });

const noNestedComponents = rule('suggestion', 'a child never reaches into its parent closure',
  'Component `{{name}}` is declared inside another component: move it out and pass props.',
  (context, report) => {
    const componentName = (fn) => {
      const name = fn.id?.name ?? (fn.parent?.type === 'VariableDeclarator' ? fn.parent.id.name : null);
      return name && /^[A-Z]\w*[a-z]/.test(name) ? name : null;
    };
    const check = (node) => {
      const name = componentName(node);
      if (!name) return;
      for (let at = enclosingFunction(node); at; at = enclosingFunction(at)) {
        if (componentName(at)) { report(node, { name }); return; }
      }
    };
    return { FunctionDeclaration: check, FunctionExpression: check, ArrowFunctionExpression: check };
  });

const noLateSubscribe = rule('problem', 'no untracked subscriptions outside ultraScope',
  'This subscription is not auto-cleaned: keep the unsubscribe function, or use `trigger`.',
  (context, report, h) => {
    const calls = [];
    const awaits = [];
    const handlers = new Set();
    return {
      ...onHandler(h, (fn) => handlers.add(fn)),
      AwaitExpression(node) { awaits.push(node); },
      CallExpression(node) {
        if (node.parent.type !== 'ExpressionStatement') return;
        if (methodName(node) === 'subscribe' || h.stateSlot(unwrap(node.callee))?.slot === 'subscribe') calls.push(node);
      },
      'Program:exit'() {
        for (const call of calls) {
          const own = enclosingFunction(call);
          let late = awaits.some((a) => enclosingFunction(a) === own && a.range[1] <= call.range[0]);
          for (let fn = own; fn && !late; fn = enclosingFunction(fn)) {
            const outer = fn.parent;
            late = handlers.has(fn)
              || /^(setTimeout|setInterval|requestAnimationFrame|queueMicrotask)$/.test(calleeName(outer) ?? '')
              || /^(then|catch|finally|addEventListener)$/.test(methodName(outer) ?? '');
          }
          if (late) report(call);
        }
      },
    };
  });

const queryGettersCalled = rule('problem', 'ultraQuery getters are called',
  '`{{name}}` is a getter: call it.',
  (context, report, h) => {
    const GETTERS = new Set(['isFetching', 'hasError', 'error', 'cache']);
    const usedAsValue = (node) => {
      const parent = node.parent;
      if (/^(IfStatement|ConditionalExpression|WhileStatement)$/.test(parent.type)) return parent.test === node;
      if (parent.type === 'UnaryExpression') return parent.operator === '!';
      if (parent.type === 'JSXExpressionContainer') return true;
      return /^(LogicalExpression|BinaryExpression|TemplateLiteral)$/.test(parent.type);
    };
    const isQuery = (node) => calleeName(unwrap(node)) === 'ultraQuery';
    return {
      MemberExpression(node) {
        if (node.computed || !GETTERS.has(node.property.name) || node.object.type !== 'Identifier') return;
        if (isQuery(h.definition(node.object)) && usedAsValue(node)) report(node, { name: node.property.name });
      },
      Identifier(node) {
        if (!GETTERS.has(node.name) || !usedAsValue(node)) return;
        const def = h.variable(node)?.defs[0];
        if (def?.type === 'Variable' && def.node.id.type === 'ObjectPattern' && isQuery(def.node.init)) report(node, { name: node.name });
      },
    };
  });

const noAsyncErrorBoundary = rule('problem', 'UltraErrorBoundary only catches synchronous errors',
  'UltraErrorBoundary does not catch rejections from async factories.',
  (context, report, h) => {
    const check = (raw) => {
      const factories = unwrap(raw);
      const list = factories?.type === 'ArrayExpression' ? factories.elements : [factories];
      for (const entry of list) if (entry && h.resolveFunction(entry)?.async) report(entry);
    };
    return {
      CallExpression(node) {
        if (calleeName(node) === 'UltraErrorBoundary') check(prop(node.arguments[0], 'factories')?.value);
      },
      JSXOpeningElement(node) {
        if (jsxName(node) === 'UltraErrorBoundary') check(attributeValue(attribute(node, 'factories')));
      },
    };
  });

const noPlainTextChildren = rule('problem', 'plain strings are not silently dropped or shown as markup',
  '{{why}}',
  (context, report, h) => {
    // `keepsText`: UltraComponent and UltraLink turn a plain string into a text node.
    const check = (node, keepsText) => {
      if (!node) return;
      const first = node.type === 'TemplateLiteral' ? node.quasis[0].value.raw : staticText(node);
      // A template that starts with `${}` has unknown content.
      if (first === null || (node.type === 'TemplateLiteral' && !first.trim() && node.expressions.length)) return;
      if (isHtml(first)) return;
      if (!keepsText) report(node, { why: 'Plain text is silently dropped: wrap it in a tag, or set `textContent`.' });
      else if (/<[a-z]/i.test(staticText(node))) report(node, { why: 'Text before a tag makes the whole string visible text: start it with a tag.' });
    };
    return {
      CallExpression(node) {
        const name = calleeName(node);
        if (name === 'UltraFragment') node.arguments.forEach((child) => check(child, false));
        if (name === 'ultraReplaceChildren') node.arguments.slice(1).forEach((child) => check(child, false));
        const builder = h.builderOf(node);
        if (!builder) return;
        const children = prop(node.arguments[0], 'children')?.value;
        if (children?.type !== 'ArrayExpression') return;
        children.elements.forEach((child) => check(child, builder !== 'UltraActivity'));
      },
    };
  });

const noNativeReplaceChildren = rule('suggestion', 'no replaceChildren or innerHTML writes',
  '{{why}}',
  (context, report) => ({
    CallExpression(node) {
      if (methodName(node) === 'replaceChildren') {
        report(node, { why: 'Use `ultraReplaceChildren` so `_cleanup` runs on the outgoing nodes.' });
      }
    },
    AssignmentExpression(node) {
      if (/^(inner|outer)HTML$/.test(node.left.property?.name ?? '')) {
        report(node, { why: 'Set `textContent` for text and use `ultraReplaceChildren` for markup: assigning HTML skips `_cleanup` and parses user data.' });
      }
    },
  }));

const noManualDom = rule('suggestion', 'no hand-built DOM',
  'Use JSX, a template string or `UltraComponent`, and place it with `children` or `ultraReplaceChildren`.',
  (context, report, h) => {
    // `append` also exists on data containers, which are not DOM nodes.
    const isDataContainer = (node) => {
      if (/(searchParams|headers|formData|params)$/i.test(h.text(node))) return true;
      const value = node.type === 'Identifier' ? h.definition(node) : node;
      return value?.type === 'NewExpression' && /^(FormData|URLSearchParams|Headers)$/.test(value.callee.name ?? '');
    };
    const isMountRoot = (node) => {
      if (/^document\.(body|head)$/.test(h.text(node))) return true;
      const value = node.type === 'Identifier' ? h.definition(node) : node;
      if (!/^(querySelector|getElementById)$/.test(methodName(value) ?? '')) return false;
      return /^(#?(app|root)|body|head)$/.test(staticText(value.arguments[0]) ?? '');
    };
    return {
      CallExpression(node) {
        const method = methodName(node);
        if (!method) return;
        const receiver = unwrap(unwrap(node.callee).object);
        const creates = /^create(Element|ElementNS|TextNode|DocumentFragment)$/.test(method)
          && /(^|\.)(document|ownerDocument)$/i.test(h.text(receiver));
        const inserts = /^(append|prepend|appendChild|insertBefore|insertAdjacentElement|insertAdjacentHTML)$/.test(method)
          && !isDataContainer(receiver) && !isMountRoot(receiver);
        if (creates || inserts) report(node);
      },
    };
  });

const noDoubleOwn = rule('problem', 'UltraContext.own() runs once',
  '`{{name}}.own()` is already called in this function; the second call throws.',
  (context, report, h) => {
    const seen = new Map();
    return {
      CallExpression(node) {
        const object = methodName(node) === 'own' ? unwrap(node.callee).object : null;
        if (object?.type !== 'Identifier' || calleeName(h.definition(object)) !== 'UltraContext') return;
        const scope = enclosingFunction(node);
        const names = seen.get(scope) ?? new Set();
        if (names.has(object.name)) report(node, { name: object.name });
        seen.set(scope, names.add(object.name));
      },
    };
  });

const paintNaming = rule('suggestion', 'trigger functions are named paintX',
  'Name this trigger function `paint…` (or `mount…` when it builds a subtree once).',
  (context, report) => ({
    Property(node) {
      if (keyName(node) !== 'triggerFunction') return;
      const value = unwrap(node.value);
      const name = value.type === 'Identifier' ? value.name
        : value.type === 'MemberExpression' && !value.computed ? value.property.name : null;
      if (name && !/^(paint|mount)([A-Z0-9_]|$)/.test(name)) report(node.value);
    },
  }));

const dollarNodeNames = rule('suggestion', 'DOM node names start with $',
  '`{{name}}` holds a DOM node: call it `${{name}}`.',
  (context, report, h) => {
    const seen = new Set();
    const check = (raw) => {
      const fn = h.resolveFunction(raw);
      if (!fn || seen.has(fn)) return;
      seen.add(fn);
      const [param] = fn.params;
      if (param?.type === 'Identifier' && !param.name.startsWith('$')) report(param, { name: param.name });
    };
    const checkMounts = (value) => {
      if (value?.type === 'ArrayExpression') value.elements.forEach(check);
    };
    const buildsNode = (init) => {
      const node = unwrap(init);
      if (node.type !== 'JSXElement') return Boolean(h.builderOf(node));
      const opening = node.openingElement;
      return isIntrinsic(opening) || /^Ultra(Component|Activity|Link)$/.test(jsxName(opening) ?? '');
    };
    return {
      Property(node) {
        if (keyName(node) === 'triggerFunction') check(node.value);
        if (keyName(node) === 'onMount') checkMounts(node.value);
      },
      JSXAttribute(node) {
        if (jsxName(node) === 'onMount') checkMounts(attributeValue(node));
      },
      VariableDeclarator(node) {
        if (node.id.type === 'Identifier' && !node.id.name.startsWith('$') && node.init && buildsNode(node.init)) {
          report(node.id, { name: node.id.name });
        }
      },
    };
  });

const moduleLevelStyles = rule('suggestion', 'ultraStyles runs once, at module level',
  'Declare `{{name}}` styles at module level, not inside a function.',
  (context, report) => ({
    CallExpression(node) {
      const name = calleeName(node);
      if (/^ultraStyles2?$/.test(name ?? '') && enclosingFunction(node)) report(node, { name });
    },
  }));

const noStoreWrites = rule('suggestion', 'only store methods write store state',
  '`{{write}}` writes store state from outside the store: add a store method and call that.',
  (context, report, h) => {
    if (STATE_FILE.test(context.filename)) return {};
    const fromStore = (identifier) => {
      const def = identifier?.type === 'Identifier' ? h.variable(identifier)?.defs[0] : null;
      return def?.type === 'ImportBinding' && STORE_SOURCE.test(def.parent.source.value);
    };
    return {
      CallExpression(node) {
        const callee = unwrap(node.callee);
        let writes = callee.type === 'Identifier' && /^set[A-Z]/.test(callee.name) && fromStore(callee);
        if (methodName(node) === 'set') {
          let root = unwrap(callee.object);
          while (root?.type === 'MemberExpression') root = unwrap(root.object);
          writes = fromStore(root);
        }
        if (writes) report(node, { write: h.text(callee) });
      },
    };
  });

const listenerNeedsCleanup = rule('problem', 'window and document listeners are removed',
  'Nothing removes this `{{target}}` listener: register it from `onMount` and return a function that calls `removeEventListener`.',
  (context, report, h) => {
    const added = [];
    const removed = new Set();
    const key = (node) => `${h.text(unwrap(node.callee).object)}:${node.arguments[0] ? h.text(node.arguments[0]) : ''}`;
    return {
      CallExpression(node) {
        const method = methodName(node);
        if (method !== 'addEventListener' && method !== 'removeEventListener') return;
        const target = h.text(unwrap(node.callee).object);
        if (target !== 'window' && target !== 'document') return;
        if (method === 'removeEventListener') { removed.add(key(node)); return; }
        // Module-level listeners live as long as the page does.
        if (!enclosingFunction(node)) return;
        const options = unwrap(node.arguments[2]);
        if (prop(options, 'once') || prop(options, 'signal')) return;
        added.push([node, target]);
      },
      'Program:exit'() {
        for (const [node, target] of added) if (!removed.has(key(node))) report(node, { target });
      },
    };
  });

const buttonHasType = rule('problem', 'buttons declare their type',
  'Add `type="button"` (or `type="submit"`): a button inside a form submits it by default.',
  (context, report) => ({
    ...onMarkup(report, /<button\b(?![^>]*\stype\s*=)[^>]*>/i),
    JSXOpeningElement(node) {
      if (jsxName(node) === 'button' && !attribute(node, 'type') && !hasSpread(node)) report(node);
    },
  }));

const noStateReadInJsx = rule('problem', 'JSX is evaluated once, so a state read in it goes stale',
  '`{{read}}` is evaluated once: paint it from a `trigger` and `onMount` (for a deliberate one-time read, assign it to a `const` first).',
  (context, report, h) => ({
    CallExpression(call) {
      const read = h.stateRead(call);
      if (!read) return;
      let at = call;
      while (at.parent && at.parent.type !== 'JSXExpressionContainer') {
        at = at.parent;
        // Handlers, paints and factories run later, so they read the current value.
        if (isFunction(at) && !SYNC_CALLBACKS.has(methodName(at.parent))) return;
      }
      const holder = at.parent?.parent;
      if (!holder) return;
      let opening = holder.openingElement;
      if (holder.type === 'JSXAttribute') {
        if (/^(on[A-Z].*|trigger|cleanup|mode|factories|routes)$/.test(jsxName(holder) ?? '')) return;
        opening = holder.parent;
      }
      // An initial value that a trigger on the same element keeps current.
      const trigger = opening && attributeValue(attribute(opening, 'trigger'));
      if (trigger) {
        const target = { subscribed: new Set(), unknown: false };
        if (trigger.type === 'ArrayExpression') {
          for (const entry of trigger.elements) h.addSubscribers(prop(entry, 'subscriber')?.value, target);
        } else target.unknown = true;
        if (target.unknown || target.subscribed.has(read.subscribe)) return;
      }
      report(call, { read: h.text(call) });
    },
  }));

/** Props that compile and then do nothing, with the replacement. */
const DEAD_PROPS = {
  ref: 'JSX returns the node itself: keep it in a `const`.',
  dangerouslySetInnerHTML: 'Build the children as JSX, or call `ultraReplaceChildren` with markup.',
  innerHTML: 'Build the children as JSX, or call `ultraReplaceChildren` with markup.',
  textContent: 'Pass the text as a child, or set it from a paint.',
  innerText: 'Pass the text as a child, or set it from a paint.',
  defaultValue: 'Use `value`: it only sets the initial value.',
  defaultChecked: 'Use `checked`: it only sets the initial value.',
  onDoubleClick: 'The DOM event is `dblclick`: use `onDblclick`.',
};
// SVG attribute names are case-sensitive.
const SVG_CAMEL_CASE = /^(stroke(Width|Linecap|Linejoin|Miterlimit|Dasharray|Dashoffset|Opacity)|fill(Rule|Opacity)|clip(Rule|Path)|stop(Color|Opacity)|textAnchor|dominantBaseline)$/;

const noReactProps = rule('problem', 'props are DOM attributes and events, not React props',
  '`{{name}}` has no effect. {{fix}}',
  (context, report) => ({
    JSXAttribute(node) {
      // Components define their own props, and custom elements their own attributes.
      if (!isIntrinsic(node.parent) || jsxName(node.parent).includes('-')) return;
      const name = jsxName(node) ?? '';
      if (Object.hasOwn(DEAD_PROPS, name)) report(node, { name, fix: DEAD_PROPS[name] });
      else if (SVG_CAMEL_CASE.test(name)) {
        const dashed = name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
        report(node, { name, fix: `Use \`${dashed}\`.` });
      }
    },
  }));

const noMarkupStringInJsx = rule('problem', 'strings in JSX are text, never HTML',
  'This markup is inserted as visible text: write it as JSX.',
  (context, report, h) => {
    const check = (raw) => {
      const node = unwrap(raw);
      if (!node) return;
      if (/^\s*<[a-z][\w-]*[\s/>]/i.test(staticText(node) ?? '')) report(node);
      else if (node.type === 'ConditionalExpression') [node.consequent, node.alternate].forEach(check);
      else if (node.type === 'LogicalExpression') check(node.right);
      else if (node.type === 'ArrayExpression') node.elements.forEach(check);
      else if (/^(map|flatMap)$/.test(methodName(node) ?? '')) {
        const fn = h.resolveFunction(node.arguments[0]);
        if (!fn) return;
        if (fn.body.type !== 'BlockStatement') check(fn.body);
        else h.walk(fn, (n) => { if (n.type === 'ReturnStatement' && enclosingFunction(n) === fn) check(n.argument); });
      }
    };
    return {
      JSXExpressionContainer(node) {
        if (node.parent.type !== 'JSXAttribute') check(node.expression);
      },
    };
  });

// [rule, recommended severity]: 'error' for reliable bug detectors, 'warn' for heuristics.
const table = {
  'named-trigger-function': [namedTriggerFunction, 'error'],
  'trigger-requires-on-mount': [triggerRequiresOnMount, 'warn'],
  'paint-returns-nothing': [paintReturnsNothing, 'error'],
  'no-query-selector': [noQuerySelector, 'error'],
  'no-data-attributes': [noDataAttributes, 'error'],
  'no-async-paint': [noAsyncPaint, 'warn'],
  'trigger-subscribes-read-state': [triggerSubscribesReadState, 'warn'],
  'no-binding-helpers': [noBindingHelpers, 'warn'],
  'no-dom-write-in-handler': [noDomWriteInHandler, 'warn'],
  'pure-paint': [purePaint, 'warn'],
  'no-event-delegation': [noEventDelegation, 'warn'],
  'no-module-state': [noModuleState, 'warn'],
  'setters-as-callbacks': [settersAsCallbacks, 'warn'],
  'no-nested-components': [noNestedComponents, 'warn'],
  'no-late-subscribe': [noLateSubscribe, 'error'],
  'query-getters-called': [queryGettersCalled, 'error'],
  'no-async-error-boundary': [noAsyncErrorBoundary, 'error'],
  'no-plain-text-children': [noPlainTextChildren, 'error'],
  'no-native-replace-children': [noNativeReplaceChildren, 'warn'],
  'no-double-own': [noDoubleOwn, 'error'],
  'no-manual-dom': [noManualDom, 'warn'],
  'paint-naming': [paintNaming, 'warn'],
  'dollar-node-names': [dollarNodeNames, 'warn'],
  'module-level-styles': [moduleLevelStyles, 'warn'],
  'no-store-writes': [noStoreWrites, 'warn'],
  'listener-needs-cleanup': [listenerNeedsCleanup, 'warn'],
  'button-has-type': [buttonHasType, 'warn'],
  'no-state-read-in-jsx': [noStateReadInJsx, 'warn'],
  'no-react-props': [noReactProps, 'error'],
  'no-markup-string-in-jsx': [noMarkupStringInJsx, 'error'],
};

const plugin = {
  meta: { name: 'eslint-plugin-ultra-light', version, namespace: 'ultra-light' },
  rules: Object.fromEntries(Object.entries(table).map(([name, [definition]]) => [name, definition])),
  configs: {},
};

plugin.configs.recommended = {
  name: 'ultra-light/recommended',
  plugins: { 'ultra-light': plugin },
  rules: Object.fromEntries(Object.entries(table).map(([name, [, severity]]) => [`ultra-light/${name}`, severity])),
};

export default plugin;
