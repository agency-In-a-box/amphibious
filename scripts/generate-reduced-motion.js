/**
 * Generates src/css/accessibility/reduced-motion.css.
 *
 * Every stylesheet that animates (transition / animation) must respect
 * `prefers-reduced-motion`. Files that already carry their own
 * `@media (prefers-reduced-motion: reduce)` block are left alone; for every
 * other file this lists the selectors that animate and shortens their motion
 * to near-instant.
 *
 * Durations are shortened rather than removed (`animation: none` would leave
 * elements that rely on an animation's final frame, such as fade-ins with
 * `animation-fill-mode: forwards`, stuck in their starting state).
 *
 *   bun scripts/generate-reduced-motion.js           write the file
 *   bun scripts/generate-reduced-motion.js --check   exit 1 if it is stale
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CSS_DIR = join(ROOT, 'src/css');
export const OUTPUT = join(CSS_DIR, 'accessibility/reduced-motion.css');
// src/css/pages is part of the docs site: handled by the pages file (it loads last)
const PAGES_DIR = join(CSS_DIR, 'pages');

const MOTION_PROP = /^(transition|animation)(-|$)/;
const OWN_HANDLING = /prefers-reduced-motion/;

function cssFiles(dir = CSS_DIR) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return full === PAGES_DIR ? [] : cssFiles(full);
    return entry.name.endsWith('.css') && full !== OUTPUT ? [full] : [];
  });
}

/** Resolve a rule's full selector list, expanding native CSS nesting inside out. */
function resolveSelectors(rule) {
  let selectors = rule.selectors.map((s) => s.trim());
  for (let node = rule.parent; node && node.type !== 'root'; node = node.parent) {
    if (node.type !== 'rule') continue;
    const parents = node.selectors.map((s) => s.trim());
    selectors = parents.flatMap((p) =>
      selectors.map((c) => (c.includes('&') ? c.replaceAll('&', p) : `${p} ${c}`)),
    );
  }
  return selectors;
}

function inIgnoredContainer(rule) {
  for (let node = rule.parent; node && node.type !== 'root'; node = node.parent) {
    if (node.type !== 'atrule') continue;
    if (/keyframes$/i.test(node.name)) return true;
    if (node.name === 'media' && /\bprint\b/i.test(node.params)) return true;
  }
  return false;
}

/**
 * Selectors a stylesheet already handles in its own `prefers-reduced-motion` blocks.
 * A blanket `*` rule does not count: it has zero specificity, so any later
 * `.component { transition: ... }` still wins over it.
 */
export function ownReducedSelectors(css) {
  const covered = new Map();
  postcss.parse(css).walkAtRules('media', (atRule) => {
    if (!/prefers-reduced-motion\s*:\s*reduce/i.test(atRule.params)) return;
    atRule.walkRules((rule) => {
      const kinds = motionKinds(rule);
      for (const sel of resolveSelectors(rule)) {
        covered.set(sel, new Set([...(covered.get(sel) ?? []), ...kinds]));
      }
    });
  });
  return covered;
}

/** Animated selectors of a stylesheet that its own reduced-motion blocks do not cover. */
export function uncoveredSelectors(css) {
  const animated = animatedKinds(css);
  const own = OWN_HANDLING.test(css) ? ownReducedSelectors(css) : new Map();
  return [...animated]
    .filter(([sel, needed]) => {
      const have = own.get(sel);
      return !have || [...needed].some((kind) => !have.has(kind));
    })
    .map(([sel]) => sel);
}

/** Selectors in one stylesheet that declare motion. */
/** Which kinds of motion (transition / animation) a rule declares. */
function motionKinds(rule) {
  const kinds = new Set();
  rule.each((child) => {
    if (child.type !== 'decl') return;
    const m = MOTION_PROP.exec(child.prop);
    if (m) kinds.add(m[1]);
  });
  return kinds;
}

/** Selector -> kinds of motion it declares, for one stylesheet. */
export function animatedKinds(css) {
  const found = new Map();
  postcss.parse(css).walkRules((rule) => {
    if (inIgnoredContainer(rule)) return;
    const kinds = motionKinds(rule);
    if (!kinds.size) return;
    for (const sel of resolveSelectors(rule)) {
      found.set(sel, new Set([...(found.get(sel) ?? []), ...kinds]));
    }
  });
  return found;
}

export function animatedSelectors(css) {
  return [...animatedKinds(css).keys()];
}

const RULE_BODY =
  '    transition-duration: 0.01ms;\n    transition-delay: 0s;\n    animation-duration: 0.01ms;\n    animation-delay: 0s;\n    animation-iteration-count: 1;';

/**
 * `html ` raises each selector's specificity by one element, so these rules beat the
 * original at equal specificity wherever the page's own stylesheet loads. Selectors that
 * already start with html/:root are left as they are.
 */
const bump = (sel) => (/^(html|:root)\b/.test(sel) ? sel : `html ${sel}`);

function render(sections, header) {
  const body = sections
    .map(
      ({ name, selectors }) =>
        `  /* source: ${name} */\n  ${selectors.map(bump).join(',\n  ')} {\n${RULE_BODY}\n  }`,
    )
    .join('\n\n');
  return `${header}\n\n@media (prefers-reduced-motion: reduce) {\n${body}\n}\n`;
}

/** Library stylesheets (src/css). */
export function generate() {
  const sections = [];
  for (const file of cssFiles().sort()) {
    const css = readFileSync(file, 'utf8');
    const selectors = uncoveredSelectors(css);
    if (!selectors.length) continue;
    sections.push({ name: relative(CSS_DIR, file).split(sep).join('/'), selectors });
  }
  return render(
    sections,
    `/**
 * Reduced motion for stylesheets without their own handling.
 * GENERATED by scripts/generate-reduced-motion.js. Do not edit by hand;
 * run \`bun run generate:reduced-motion\` after changing any transition.
 *
 * Durations are shortened to near-zero (not \`none\`) so elements that depend
 * on an animation's final frame still end up in their final state.
 */`,
  );
}

// ---- documentation / demo pages (docs, examples, demos, root pages) ----

export const OUTPUT_PAGES = join(CSS_DIR, 'pages/reduced-motion-pages.css');
const PAGE_ROOTS = ['docs', 'examples', 'demos'];
const SKIP_DIRS = new Set(['node_modules', '_archive', 'dist', 'dist-site', '.git']);

function pageSources() {
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (SKIP_DIRS.has(entry.name)) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(css|html)$/.test(entry.name) && full !== OUTPUT_PAGES) files.push(full);
    }
  };
  for (const dir of PAGE_ROOTS) walk(join(ROOT, dir));
  walk(PAGES_DIR);
  for (const entry of readdirSync(ROOT, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith('.html')) files.push(join(ROOT, entry.name));
  }
  return files.sort();
}

/** The CSS a page source contributes: the file itself, or the <style> blocks of an HTML page. */
function pageCss(file) {
  const text = readFileSync(file, 'utf8');
  if (file.endsWith('.css')) return text;
  return [...text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join('\n');
}

/** Page stylesheets and inline <style> blocks. */
export function generatePages() {
  const sections = [];
  for (const file of pageSources()) {
    const css = pageCss(file);
    if (!css.trim()) continue;
    let selectors = [];
    try {
      selectors = uncoveredSelectors(css);
    } catch {
      continue; // an unparseable <style> block (template markers etc.) contributes nothing
    }
    if (!selectors.length) continue;
    sections.push({ name: relative(ROOT, file).split(sep).join('/'), selectors });
  }
  return render(
    sections,
    `/**
 * Reduced motion for the documentation and demo pages (their own stylesheets and
 * inline <style> blocks). Part of the docs site only, not the library build.
 * GENERATED by scripts/generate-reduced-motion.js. Do not edit by hand;
 * run \`bun run generate:reduced-motion\` after changing any transition.
 */`,
  );
}

if (import.meta.main) {
  const targets = [
    [OUTPUT, generate()],
    [OUTPUT_PAGES, generatePages()],
  ];
  if (process.argv.includes('--check')) {
    let stale = false;
    for (const [file, next] of targets) {
      let current = '';
      try {
        current = readFileSync(file, 'utf8');
      } catch {}
      if (current !== next) {
        console.error(`${relative(ROOT, file)} is stale. Run: bun run generate:reduced-motion`);
        stale = true;
      }
    }
    if (stale) process.exit(1);
    console.log('reduced-motion files are up to date');
  } else {
    for (const [file, next] of targets) {
      writeFileSync(file, next);
      console.log(`wrote ${relative(ROOT, file)}`);
    }
  }
}
