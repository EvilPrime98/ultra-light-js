import type { ESLint, Linter } from 'eslint';

/** Name of a rule in the plugin, without the `ultra-light/` prefix. */
export type UltraLightRuleName =
    | 'named-trigger-function'
    | 'trigger-requires-on-mount'
    | 'paint-returns-nothing'
    | 'no-query-selector'
    | 'no-data-attributes'
    | 'no-async-paint'
    | 'trigger-subscribes-read-state'
    | 'no-binding-helpers'
    | 'no-dom-write-in-handler'
    | 'pure-paint'
    | 'no-event-delegation'
    | 'no-module-state'
    | 'setters-as-callbacks'
    | 'no-nested-components'
    | 'no-late-subscribe'
    | 'query-getters-called'
    | 'no-async-error-boundary'
    | 'no-plain-text-children'
    | 'no-native-replace-children'
    | 'no-double-own'
    | 'no-manual-dom'
    | 'paint-naming'
    | 'dollar-node-names'
    | 'module-level-styles'
    | 'no-store-writes'
    | 'listener-needs-cleanup'
    | 'button-has-type'
    | 'no-state-read-in-jsx'
    | 'no-react-props'
    | 'no-markup-string-in-jsx';

/**
 * ESLint flat-config plugin for the ultra-light-js component idiom.
 *
 * @example
 * ```js
 * import ultraLight from 'ultra-light-js/eslint';
 *
 * export default [{ files: ['src/**\/*.{js,ts,jsx,tsx}'], ...ultraLight.configs.recommended }];
 * ```
 */
declare const plugin: ESLint.Plugin & {
    meta: { name: string; version: string; namespace: 'ultra-light' };
    rules: Record<UltraLightRuleName, NonNullable<ESLint.Plugin['rules']>[string]>;
    configs: { recommended: Linter.Config };
};

export default plugin;
