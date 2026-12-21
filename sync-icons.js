#!/usr/bin/env node
/**
 * Sync Font Awesome SVG files into icons/{brands,regular,solid}.json.
 * Usage:
 *   node sync-icons.js                         # sync all SVGs
 *   node sync-icons.js svgs/brands/11ty.svg    # sync one SVG
 *   node sync-icons.js svgs/brands             # sync one family
 *   node sync-icons.js --metadata icon-meta.json
 *
 * Optional metadata format:
 * { "brands": { "42-group": { "label": "42.group", "unicode": "e080",
 *   "categories": ["others"], "ranking": "", "keywords": ["innosoft"] } } }
 * Metadata overrides existing values. SVGs alone do not contain reliable
 * Font Awesome Unicode, category, ranking or official label metadata.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const families = ['brands', 'regular', 'solid'];
const root = process.cwd();
const svgRoot = path.join(root, 'svgs');
const jsonRoot = path.join(root, 'icons');

function usageError(message) {
  console.error(`Error: ${message}`);
  process.exit(1);
}
function readJSON(filename) {
  try { return JSON.parse(fs.readFileSync(filename, 'utf8')); }
  catch (error) { usageError(`Cannot read ${filename}: ${error.message}`); }
}
function escapeRegExp(text) { return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function titleCaseName(name) {
  return name.split('-').filter(Boolean).map(word =>
    /^\d+$/.test(word) ? word : word.charAt(0).toUpperCase() + word.slice(1)
  ).join(' ');
}
function componentName(name) {
  const words = name.split(/[^a-zA-Z0-9]+/).filter(Boolean);
  return 'Icon' + words.map(w => w[0].toUpperCase() + w.slice(1)).join('');
}
function toJSX(svg) {
  // Font Awesome SVGs normally contain svg/path tags. Convert XML attribute names
  // to React's JSX spelling while leaving aria-* and data-* attributes intact.
  let result = svg.replace(/<!--[\s\S]*?-->/g, '').trim();
  result = result.replace(/\s([\w:-]+)=("[^"]*"|'[^']*')/g, (full, key, value) => {
    if (key === 'class') key = 'className';
    else if (key === 'for') key = 'htmlFor';
    else if (key === 'xml:space') key = 'xmlSpace';
    else if (key === 'xmlns:xlink') key = 'xmlnsXlink';
    else if (key === 'xlink:href') key = 'xlinkHref';
    else if (!/^(aria-|data-)/.test(key))
      key = key.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    return ` ${key}=${value}`;
  });
  // JSX requires empty XML elements to be self-closing.
  result = result.replace(/<(path|rect|circle|ellipse|line|polyline|polygon|stop|use)(\b[^>]*?)><\/\1>/g, '<$1$2 />');
  return result.replace(/^<svg\b/, '<svg {...props}');
}
function buildIcon(filename, family, old = {}, meta = {}) {
  const name = path.basename(filename, '.svg');
  const source = fs.readFileSync(filename, 'utf8').replace(/^\uFEFF/, '').trim();
  if (!/^<svg\b/i.test(source) || !/<\/svg>\s*$/i.test(source))
    throw new Error(`Not a valid standalone SVG: ${filename}`);

  const cleanSvg = source.replace(/<!--[\s\S]*?-->/g, '').replace(/>\s+</g, '><').trim();
  const jsxSvg = toJSX(cleanSvg);
  const component = componentName(name);
  const prefix = family === 'brands' ? 'fa-brands' : family === 'regular' ? 'fa-regular' : 'fa-solid';
  const iconClass = `${prefix} fa-${name}`;
  const label = meta.label ?? old.label ?? titleCaseName(name);
  const unicode = meta.unicode ?? old.unicode ?? '';
  const categories = meta.categories ?? old.categories ?? ['others'];
  const ranking = meta.ranking ?? old.ranking ?? '';
  const normalized = v => String(v).toLowerCase().replace(/[-_:]+/g, ' ').replace(/\s+/g, ' ').trim();
  const keywords = [
    normalized(name), normalized(label), family, normalized(unicode),
    normalized(iconClass), normalized(`i:${family}:${name}`),
    ...(old.keywords ?? []), ...(meta.keywords ?? [])
  ].filter(Boolean);
  const uniqueKeywords = [...new Set(keywords)];

  return {
    name, label, objectID: `i:${family}:${name}`, unicode, ranking, family,
    categories, class: iconClass,
    html: `<i class="${iconClass}"></i>`,
    react: `<FontAwesomeIcon icon="${iconClass}" />`,
    vue: `<font-awesome-icon icon="${iconClass}" />`,
    svg: cleanSvg,
    base64: `data:image/svg+xml;base64,${Buffer.from(source, 'utf8').toString('base64')}`,
    keywords: uniqueKeywords,
    tsx: `import type { SVGProps } from "react";\n\nexport function ${component}(props: SVGProps<SVGSVGElement>) {\n  return (\n    ${jsxSvg}\n  );\n}`,
    jsx: `export function ${component}(props) {\n  return (\n    ${jsxSvg}\n  );\n}`
  };
}

function listSVGs(target) {
  if (!fs.existsSync(target)) usageError(`Path does not exist: ${target}`);
  if (fs.statSync(target).isFile()) {
    if (path.extname(target).toLowerCase() !== '.svg') usageError('Input file must be .svg');
    return [target];
  }
  return fs.readdirSync(target, { withFileTypes: true }).flatMap(d =>
    d.isDirectory() ? listSVGs(path.join(target, d.name)) :
    d.isFile() && d.name.toLowerCase().endsWith('.svg') ? [path.join(target, d.name)] : []
  );
}

function main() {
  const args = process.argv.slice(2);
  const metaIndex = args.indexOf('--metadata');
  let metadata = {};
  if (metaIndex !== -1) {
    if (!args[metaIndex + 1]) usageError('--metadata requires a JSON filename');
    metadata = readJSON(path.resolve(root, args[metaIndex + 1]));
    args.splice(metaIndex, 2);
  }
  if (args.length > 1) usageError('Provide at most one SVG path or directory');
  const input = path.resolve(root, args[0] || 'svgs');
  const files = listSVGs(input);
  const groups = new Map(families.map(f => [f, []]));
  for (const file of files) {
    const family = path.basename(path.dirname(file));
    if (!groups.has(family)) usageError(`SVG must be inside a brands, regular or solid directory: ${file}`);
    groups.get(family).push(file);
  }

  for (const [family, svgFiles] of groups) {
    if (!svgFiles.length) continue;
    const jsonPath = path.join(jsonRoot, `${family}.json`);
    if (!fs.existsSync(jsonPath)) usageError(`Missing JSON destination: ${jsonPath}`);
    const parsed = readJSON(jsonPath);
    const entries = Array.isArray(parsed) ? parsed : parsed && Array.isArray(parsed.icons) ? parsed.icons : null;
    if (!entries) usageError(`${jsonPath} must be an array or an object with an icons array`);
    let updated = 0, added = 0;
    for (const file of svgFiles.sort()) {
      const name = path.basename(file, '.svg');
      const index = entries.findIndex(icon => icon && (icon.name === name || icon.objectID === `i:${family}:${name}`));
      const previous = index >= 0 ? entries[index] : {};
      const next = buildIcon(file, family, previous, metadata[family]?.[name] ?? {});
      if (index >= 0) { entries[index] = next; updated++; }
      else { entries.push(next); added++; }
    }
    // Write only after all SVGs for a family have been parsed successfully.
    const temp = `${jsonPath}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(parsed, null, 2) + '\n');
    fs.renameSync(temp, jsonPath);
    console.log(`${family}: ${updated} replaced, ${added} added -> ${path.relative(root, jsonPath)}`);
  }
  if (!files.length) console.log('No SVG files found.');
}
try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; }
