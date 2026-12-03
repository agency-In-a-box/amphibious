/**
 * Apple-design guards: motion, materials, touch and type rules that must not regress.
 */

import { describe, expect, it } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import {
  animatedSelectors,
  generate,
  generatePages,
  OUTPUT,
  OUTPUT_PAGES,
} from '../scripts/generate-reduced-motion.js';

const CSS_DIR = join(import.meta.dir, '../src/css');
const read = (path: string) => readFileSync(path, 'utf8');

function cssFiles(dir = CSS_DIR): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return cssFiles(full);
    return entry.name.endsWith('.css') ? [full] : [];
  });
}

const name = (file: string) => relative(CSS_DIR, file).split(sep).join('/');

describe('reduced motion', () => {
  it('the generated stylesheet is current (run: bun run generate:reduced-motion)', () => {
    expect(read(OUTPUT)).toBe(generate());
  });

  it('the generated pages stylesheet is current (run: bun run generate:reduced-motion)', () => {
    expect(read(OUTPUT_PAGES)).toBe(generatePages());
  });

  it('every stylesheet that animates is covered, by itself or by the generated file', () => {
    const generated = read(OUTPUT) + read(OUTPUT_PAGES);
    const uncovered = cssFiles()
      .filter((file) => file !== OUTPUT)
      .filter((file) => {
        const css = read(file);
        const animates = animatedSelectors(css).length > 0;
        return (
          animates &&
          !css.includes('prefers-reduced-motion') &&
          !generated.includes(`source: ${name(file)} */`) &&
          !generated.includes(`source: src/css/${name(file)} */`)
        );
      })
      .map(name);
    expect(uncovered).toEqual([]);
  });

  it('shortens durations instead of using animation: none', () => {
    // `animation: none` would strand fill-mode animations in their starting state
    expect(read(OUTPUT)).not.toMatch(/animation:\s*none/);
    expect(read(OUTPUT)).toContain('animation-duration: 0.01ms');
  });

  it('the primary button press has a reduced-motion variant without movement', () => {
    const css = read(join(CSS_DIR, 'atoms/buttons.css'));
    expect(css).toMatch(/&:active:not\(:disabled[^)]*\)\s*\{\s*transform:\s*scale\(0\.97\)/);
    expect(css).toMatch(/prefers-reduced-motion[\s\S]*:active[\s\S]*transform:\s*none/);
  });
});

describe('transitions', () => {
  it('no library stylesheet transitions `all` (it animates layout properties too)', () => {
    const offenders = cssFiles()
      .filter((file) => file !== OUTPUT)
      .filter((file) =>
        /transition(-property)?\s*:\s*all\b/.test(read(file).replace(/\/\*[\s\S]*?\*\//g, '')),
      )
      .map(name);
    expect(offenders).toEqual([]);
  });
});

describe('materials', () => {
  it('every stylesheet with backdrop-filter handles prefers-reduced-transparency', () => {
    const missing = cssFiles()
      .filter((file) => /backdrop-filter\s*:\s*(?!none)/.test(read(file)))
      .filter((file) => !read(file).includes('prefers-reduced-transparency'))
      .map(name);
    expect(missing).toEqual([]);
  });
});

describe('touch targets', () => {
  const touch = read(join(CSS_DIR, 'accessibility/touch-targets.css'));

  it('buttons and icon buttons are at least 44px on coarse pointers', () => {
    expect(touch).toContain('(pointer: coarse)');
    expect(touch).toMatch(/\.aiab-btn[\s\S]*min-height:\s*44px/);
    expect(touch).toMatch(/\.aiab-icon-button[\s\S]*min-width:\s*44px/);
  });

  it('is imported after the stylesheets that reset button heights', () => {
    const lib = read(join(CSS_DIR, 'main-lib.css'));
    const at = (file: string) => lib.indexOf(file);
    expect(at('accessibility/touch-targets.css')).toBeGreaterThan(at('forms-qa-fixes.css'));
    expect(at('accessibility/reduced-motion.css')).toBeGreaterThan(at('forms-qa-fixes.css'));
  });
});

describe('typography', () => {
  const tokens = read(join(CSS_DIR, 'tokens/design-tokens.css'));
  const type = read(join(CSS_DIR, 'typography.css'));

  it('large headings are tracked and leaded tighter than body text', () => {
    for (const token of [
      'tracking-display',
      'tracking-title',
      'tracking-heading',
      'leading-display',
      'leading-title',
      'leading-heading',
    ]) {
      expect(tokens).toContain(`--${token}:`);
    }
    for (const tag of ['h1', 'h2', 'h3']) {
      const rule = type.match(new RegExp(`\\n${tag} \\{[^}]*\\}`))?.[0] ?? '';
      expect(rule).toContain('letter-spacing: var(--tracking-');
      expect(rule).toContain('line-height: var(--leading-');
    }
  });

  it('look-alike heading classes carry the same tracking and leading as their tag', () => {
    for (const n of ['1', '2', '3']) {
      const rule = type.match(new RegExp(`\\n\\.aiab-h${n} \\{[^}]*\\}`))?.[0] ?? '';
      expect(rule).toContain('letter-spacing: var(--tracking-');
      expect(rule).toContain('line-height: var(--leading-');
    }
  });

  it('asks the font for optical sizing', () => {
    expect(type).toMatch(/html\s*\{[^}]*font-optical-sizing:\s*auto/);
  });
});
