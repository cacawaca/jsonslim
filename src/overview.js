import { Obj, stringify } from './parse.js';
import { describe, shape } from './shape.js';
import { sample } from './sample.js';

const MAX_ARRAYS = 5;

/** The default view: the shape, then a few real items of the largest arrays. */
export function overview(root, { items = 2, maxString = 120, maxKeys = 40 } = {}) {
  let text = `Shape:\n${describe(shape(root), { maxKeys })}\n`;
  const arrays = outerArrays(root).sort((a, b) => b.value.length - a.value.length);
  for (const { path, value } of items > 0 ? arrays.slice(0, MAX_ARRAYS) : []) {
    const { value: kept } = sample(value, { items, maxString });
    text += `\n${kept.length} of ${value.length.toLocaleString('en-US')} real items of ${path || 'the root array'}:\n${kept.map((v) => stringify(v)).join('\n')}\n`;
  }
  if (arrays.length > MAX_ARRAYS && items > 0) text += `\n(${arrays.length - MAX_ARRAYS} smaller arrays not sampled)\n`;
  return text;
}

function outerArrays(value, path = '', found = []) {
  if (Array.isArray(value)) {
    if (value.some((v) => v !== null && typeof v === 'object')) found.push({ path, value });
  } else if (value instanceof Obj) value.keys.forEach((k, i) => outerArrays(value.values[i], path ? `${path}.${k}` : k, found));
  return found;
}
