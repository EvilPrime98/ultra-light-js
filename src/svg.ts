/** @internal SVG namespace URI. */
export const SVG_NS = 'http://www.w3.org/2000/svg';

/** @internal Tag names that are created in the SVG namespace. */
export const SVG_EXCLUSIVE_TAGS = new Set([
    'svg', 'circle', 'ellipse', 'line', 'polygon', 'polyline', 'rect', 'path', 'g',
    'defs', 'symbol', 'use', 'marker', 'clipPath', 'mask', 'pattern', 'title', 'text', 'tspan',
    'linearGradient', 'radialGradient', 'meshGradient', 'stop', 'hatch', 'hatchpath',
    'animate', 'animateMotion', 'animateTransform', 'set', 'animateColor', 'mpath',
    'filter', 'feBlend', 'feColorMatrix', 'feComponentTransfer', 'feComposite',
    'feConvolveMatrix', 'feDiffuseLighting', 'feDisplacementMap', 'feDistantLight',
    'feDropShadow', 'feFlood', 'feFuncA', 'feFuncB', 'feFuncG', 'feFuncR',
    'feGaussianBlur', 'feImage', 'feMerge', 'feMergeNode', 'feMorphology',
    'feOffset', 'fePointLight', 'feSpecularLighting', 'feSpotLight', 'feTile',
    'feTurbulence', 'view', 'font', 'glyph', 'missing-glyph', 'vkern', 'hkern',
    'color-profile', 'switch', 'cursor', 'image',
    'desc', 'foreignObject', 'metadata', 'textPath'
]);
