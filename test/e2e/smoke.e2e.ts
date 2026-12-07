import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { expect, type Page, test } from '@playwright/test';

const SITE = join(import.meta.dirname, '../../dist-site');
const AXE = join(import.meta.dirname, '../../node_modules/axe-core/axe.min.js');

/** Every published page as a URL path, e.g. /docs/form.html -> /docs/form. */
function publishedPages(dir = SITE): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'assets' ? [] : publishedPages(full);
    if (!entry.name.endsWith('.html')) return [];
    const path = `/${relative(SITE, full).split(sep).join('/')}`
      .replace(/\/index\.html$/, '/')
      .replace(/\.html$/, '');
    return [path];
  });
}

const pages = publishedPages().sort();

/** Collect everything a visitor would experience as "broken" while a page loads. */
function watch(page: Page) {
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(`console.error: ${message.text()}`);
  });
  page.on('requestfailed', (request) =>
    problems.push(`request failed: ${request.url()} (${request.failure()?.errorText})`),
  );
  page.on('response', (response) => {
    if (response.status() >= 400 && response.request().resourceType() !== 'document') {
      problems.push(`${response.status()}: ${response.url()}`);
    }
  });
  return problems;
}

test.describe('every published page', () => {
  for (const path of pages) {
    test(`${path} loads without errors`, async ({ page }) => {
      const problems = watch(page);
      const response = await page.goto(path, { waitUntil: 'networkidle' });
      // Opening /404 directly is a normal 200 (only unknown URLs get a 404 status)
      expect(response?.status()).toBe(200);
      await page.waitForTimeout(300);
      expect(problems, problems.join('\n')).toEqual([]);
    });

    for (const { label, font } of [
      { label: '', font: '' },
      { label: ' with a wide font', font: 'Menlo, Courier New, monospace' },
    ]) {
      test(`${path} fits a 375px screen${label}`, async ({ page }) => {
        if (font) {
          // A wide stand-in font: Linux CI renders text wider than a Mac, so a layout
          // that only just fits locally can overflow there.
          await page.addInitScript((family) => {
            document.addEventListener('DOMContentLoaded', () => {
              const style = document.createElement('style');
              style.textContent = `* { font-family: ${family} !important; }`;
              document.head.appendChild(style);
            });
          }, font);
        }
        await page.setViewportSize({ width: 375, height: 800 });
        await page.goto(path, { waitUntil: 'networkidle' });
        const { scrollWidth, innerWidth, offenders } = await page.evaluate(() => {
          const width = window.innerWidth;
          const clipped = (el: Element) => {
            for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
              if (getComputedStyle(a).overflowX !== 'visible') return true;
            }
            return false;
          };
          const wide = [...document.querySelectorAll('body *')].filter((el) => {
            const style = getComputedStyle(el);
            if (style.position === 'fixed' || style.display === 'none') return false;
            const box = el.getBoundingClientRect();
            return box.width > 0 && box.right > width + 0.5 && !clipped(el);
          });
          // Outermost offenders only, described so a failure points at the element
          const offenders = wide
            .filter((el) => !wide.includes(el.parentElement as Element))
            .slice(0, 5)
            .map((el) => {
              const cls = String((el as HTMLElement).className)
                .trim()
                .split(/\s+/)
                .slice(0, 2)
                .join('.');
              return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${cls ? `.${cls}` : ''} right=${Math.round(el.getBoundingClientRect().right)}`;
            });
          return {
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: width,
            offenders,
          };
        });
        expect(
          scrollWidth,
          `scrollWidth ${scrollWidth} > viewport ${innerWidth}; wide elements: ${offenders.join(' | ')}`,
        ).toBeLessThanOrEqual(innerWidth);
      });
    }
  }
});

test.describe('behaviour', () => {
  test('every page has a title, description, language and canonical URL', async ({ page }) => {
    const problems: string[] = [];
    for (const path of pages.filter((p) => p !== '/404')) {
      await page.goto(path);
      const meta = await page.evaluate(() => ({
        title: document.title,
        description:
          document.querySelector('meta[name=description]')?.getAttribute('content') ?? '',
        lang: document.documentElement.lang,
        canonical: document.querySelector('link[rel=canonical]')?.getAttribute('href') ?? '',
        ogTitle: document.querySelector('meta[property="og:title"]')?.getAttribute('content') ?? '',
      }));
      if (!meta.title) problems.push(`${path}: no <title>`);
      if (!meta.description) problems.push(`${path}: no meta description`);
      if (!meta.lang) problems.push(`${path}: no lang`);
      if (!/^https:\/\/[^/]+\//.test(meta.canonical))
        problems.push(`${path}: no absolute canonical`);
      if (!meta.ogTitle) problems.push(`${path}: no og:title`);
    }
    expect(problems, problems.join('\n')).toEqual([]);
  });

  test('every page has one <main> holding the skip-link target', async ({ page }) => {
    // Component fragments with a top-level sidebar and no page body
    const fragments = new Set([
      '/examples/modern-filter-system',
      '/examples/workilo-filter-system',
    ]);
    const problems: string[] = [];
    for (const path of pages.filter((p) => p !== '/404' && !fragments.has(p))) {
      await page.goto(path);
      const { mains, target } = await page.evaluate(() => ({
        mains: document.querySelectorAll('main').length,
        target: document.getElementById('main-content')?.closest('main')
          ? 'in-main'
          : document.getElementById('main-content')
            ? 'outside'
            : 'missing',
      }));
      if (mains !== 1) problems.push(`${path}: ${mains} <main> elements`);
      if (target !== 'in-main') problems.push(`${path}: #main-content ${target}`);
    }
    expect(problems, problems.join('\n')).toEqual([]);
  });

  test('headings never skip a level', async ({ page }) => {
    const problems: string[] = [];
    for (const path of pages.filter((p) => p !== '/404')) {
      await page.goto(path);
      const skips = await page.evaluate(() => {
        const out: string[] = [];
        let prev = 0;
        for (const h of document.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
          const level = Number(h.tagName[1]);
          if (prev && level > prev + 1)
            out.push(`h${prev} -> h${level} "${(h.textContent || '').trim().slice(0, 40)}"`);
          prev = level;
        }
        return out;
      });
      for (const s of skips) problems.push(`${path}: ${s}`);
    }
    expect(problems, problems.join('\n')).toEqual([]);
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`text meets WCAG AA colour contrast in ${theme} mode`, async ({ browser }) => {
      test.setTimeout(240_000);
      const context = await browser.newContext({ colorScheme: theme });
      await context.addInitScript((t) => {
        try {
          localStorage.setItem('amphibious-theme', t);
        } catch {}
      }, theme);
      const page = await context.newPage();
      const problems: string[] = [];
      for (const path of pages.filter((p) => p !== '/404')) {
        await page.goto(path, { waitUntil: 'networkidle' });
        await page.addScriptTag({ path: AXE });
        const failures = await page.evaluate(async () => {
          // biome-ignore lint/suspicious/noExplicitAny: axe is injected at runtime
          const axe = (window as any).axe;
          const { violations } = await axe.run(document, { runOnly: ['color-contrast'] });
          return violations.flatMap(
            (v: { nodes: { target: string[]; any: { message: string }[] }[] }) =>
              v.nodes.map((n) => `${n.target.join(' ')}: ${n.any[0]?.message.split('.')[0]}`),
          );
        });
        for (const f of failures) problems.push(`${path} ${f}`);
      }
      await context.close();
      expect(problems, problems.join('\n')).toEqual([]);
    });
  }

  test('nothing animates visibly when the visitor asks for reduced motion', async ({ browser }) => {
    test.setTimeout(240_000);
    const context = await browser.newContext({ reducedMotion: 'reduce' });
    const page = await context.newPage();
    const problems: string[] = [];
    for (const path of pages.filter((p) => p !== '/404')) {
      await page.goto(path, { waitUntil: 'networkidle' });
      const still = await page.evaluate(() => {
        const longest = (value: string) =>
          Math.max(
            ...value
              .split(',')
              .map((v) => Number.parseFloat(v) * (v.trim().endsWith('ms') ? 0.001 : 1)),
          );
        const out: string[] = [];
        for (const el of document.querySelectorAll('*')) {
          const cs = getComputedStyle(el);
          const t = cs.transitionProperty === 'none' ? 0 : longest(cs.transitionDuration);
          const a = cs.animationName === 'none' ? 0 : longest(cs.animationDuration);
          // Spinners deliberately keep one slow turn so loading stays visible
          if ((t > 0.01 || a > 0.01) && !/spinner/.test(String(el.className))) {
            out.push(
              `${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} (transition ${t}s, animation ${a}s)`,
            );
          }
        }
        return out;
      });
      for (const s of new Set(still)) problems.push(`${path}: ${s}`);
    }
    await context.close();
    expect(problems, problems.join('\n')).toEqual([]);
  });

  test('the form builder demo loads a sample, switches tabs and loads a template', async ({
    page,
  }) => {
    const errors = watch(page);
    await page.goto('/examples/form-builder-demo');
    const fields = page.locator('.aiab-form-builder-canvas .aiab-form-field');
    await expect(fields).toHaveCount(0);

    await page.getByRole('button', { name: 'Load Sample' }).click();
    await expect(fields).not.toHaveCount(0);

    await page.locator('button.demo-tab[data-tab="templates"]').click();
    await expect(page.locator('#templates')).toBeVisible();
    await page.locator('.template-btn').first().click();
    await expect(page.locator('#builder')).toBeVisible();
    await expect(fields).not.toHaveCount(0);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('no element transitions `all` (it animates layout properties too)', async ({ page }) => {
    test.setTimeout(240_000);
    const problems: string[] = [];
    for (const path of pages.filter((p) => p !== '/404')) {
      await page.goto(path, { waitUntil: 'networkidle' });
      const offenders = await page.evaluate(() =>
        [...document.querySelectorAll('*')]
          .filter((el) => {
            const cs = getComputedStyle(el);
            return (
              cs.transitionProperty
                .split(',')
                .map((x) => x.trim())
                .includes('all') && Number.parseFloat(cs.transitionDuration) > 0
            );
          })
          .map(
            (el) => `${el.tagName.toLowerCase()}.${String(el.className).trim().split(/\s+/)[0]}`,
          ),
      );
      for (const o of new Set(offenders)) problems.push(`${path}: ${o}`);
    }
    expect(problems, problems.join('\n')).toEqual([]);
  });

  test('the range slider handle is visible and follows a mouse drag', async ({ page }) => {
    const errors = watch(page);
    await page.goto('/examples/advanced-components-demo');
    const handle = page.locator('.aiab-range-slider-handle').first();
    await handle.scrollIntoViewIfNeeded();
    const box = await handle.boundingBox();
    expect(box?.width, 'handle has no size: its CSS is not applied').toBeGreaterThan(8);
    const value = () =>
      page.evaluate(() => Number((document.getElementById('slider1') as HTMLInputElement).value));
    const before = await value();
    const x = (box?.x ?? 0) + (box?.width ?? 0) / 2;
    const y = (box?.y ?? 0) + (box?.height ?? 0) / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 120, y + 300, { steps: 8 }); // leaves the handle: capture keeps tracking
    await page.mouse.up();
    expect(await value()).toBeGreaterThan(before);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('the colour spectrum follows a finger', async ({ browser }) => {
    const context = await browser.newContext({
      hasTouch: true,
      viewport: { width: 1000, height: 900 },
    });
    const page = await context.newPage();
    const errors = watch(page);
    await page.goto('/examples/advanced-components-demo');
    await page.evaluate(() =>
      (
        document.querySelector('.aiab-color-trigger, .aiab-color-picker-trigger') as HTMLElement
      ).click(),
    );
    const spectrum = page.locator('.aiab-color-spectrum:visible').first();
    const box = await spectrum.boundingBox();
    if (!box) throw new Error('spectrum not visible');
    const cdp = await context.newCDPSession(page);
    const touch = (type: string, px: number, py: number) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x: px, y: py }],
      });
    const cursor = () =>
      page.evaluate(
        () => (document.querySelector('.aiab-spectrum-cursor') as HTMLElement).style.left,
      );
    const before = await cursor();
    await touch('touchStart', box.x + 10, box.y + 10);
    await touch('touchMove', box.x + box.width / 2, box.y + box.height / 2);
    await touch('touchMove', box.x + box.width - 10, box.y + box.height - 10);
    await touch('touchEnd', 0, 0);
    expect(await cursor()).not.toBe(before);
    expect(errors, errors.join('\n')).toEqual([]);
    await context.close();
  });

  test('robots.txt and sitemap.xml are published and list the pages', async ({ request }) => {
    const robots = await request.get('/robots.txt');
    expect(robots.status()).toBe(200);
    expect(await robots.text()).toContain('Sitemap:');
    const sitemap = await request.get('/sitemap.xml');
    expect(sitemap.status()).toBe(200);
    const xml = await sitemap.text();
    expect(xml).toContain('<loc>');
    expect(xml).not.toContain('/404');
    expect((xml.match(/<loc>/g) ?? []).length).toBe(pages.filter((p) => p !== '/404').length);
  });

  test('the homepage shows the package version', async ({ page }) => {
    const { version } = JSON.parse(readFileSync(join(SITE, '../package.json'), 'utf8'));
    await page.goto('/');
    await expect(page.locator('h1')).toContainText(version);
  });

  test('unknown URLs get the branded 404 with a 404 status', async ({ page }) => {
    const response = await page.goto('/this-page-does-not-exist');
    expect(response?.status()).toBe(404);
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Report a broken link' })).toBeVisible();
  });

  test('window.amp is available on the demo pages', async ({ page }) => {
    await page.goto('/examples/modal');
    expect(await page.evaluate(() => typeof (window as { amp?: unknown }).amp)).toBe('object');
  });

  test('the mobile menu opens and a dropdown expands on tap', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await page.goto('/docs/foundation');
    const nav = page.locator('nav.aiab-site-nav');
    await nav.locator('.aiab-nav-toggle').click();
    await expect(nav).toHaveClass(/aiab-menu-open/);
    const item = nav.locator('#main-nav > li', { has: page.locator(':scope > ul') }).first();
    await item.locator(':scope > a').click();
    await expect(item).toHaveClass(/aiab-is-expanded/);
  });

  test('dropdown menus are visible on hover and not clipped', async ({ page }) => {
    await page.goto('/examples/navigation-showcase');
    const trigger = page.locator('#dropdownDemoNav > ul > li:has(> ul) > a').first();
    await trigger.scrollIntoViewIfNeeded();
    await trigger.hover();
    const menu = trigger.locator('xpath=following-sibling::ul[1]');
    await expect(menu).toBeVisible();
    expect(await menu.evaluate((el) => getComputedStyle(el).listStyleType)).toBe('none');
  });

  test('the sidebar demo collapses and expands', async ({ page }) => {
    await page.goto('/examples/sidebar-demo');
    await page.evaluate(() => (window as unknown as { collapseSidebar(): void }).collapseSidebar());
    await expect(page.locator('#main-sidebar')).toHaveClass(/aiab-sidebar--collapsed/);
    await page.evaluate(() => (window as unknown as { expandSidebar(): void }).expandSidebar());
    await expect(page.locator('#main-sidebar')).not.toHaveClass(/aiab-sidebar--collapsed/);
  });
});
