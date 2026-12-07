# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**Amphibious 2.0** - A modern CSS framework and component library built with Vite 7, TypeScript, and Atomic Design principles. Evolution of the original A.mphibio.us responsive framework.

### Core Principles
- **Semantic HTML purist** - Clean, standards-compliant markup
- **No hacks allowed** - Best practices only, no code bloat
- **TypeScript strict mode** - Properly typed, no implicit any
- **Minimal classes** - Lean templates, efficient CSS

## Development Commands

```bash
# Core Development
bun run dev              # Dev server on port 2960
bun run build            # Production build (library mode)
bun run build:site       # Build documentation site (Vite multi-page build -> dist-site/)
bun run qa:site          # Crawl dist-site; fails on broken CSS/JS/links/anchors/icons
bun run generate:icons   # Regenerate src/js/icon-set.generated.ts (also runs on every build)
bun run preview          # Preview production build

# Code Quality
bun run lint             # Run Biome linter
bun run lint:fix         # Auto-fix linting issues
bun run generate:reduced-motion  # Regenerate accessibility/reduced-motion.css after adding or changing a transition/animation (a test fails if it is stale)
bun run format           # Format code with Biome
bun run typecheck        # TypeScript type checking

# Testing
bun test                 # Run tests with happy-dom
bun test --watch         # Watch mode

# Utility Scripts
bun run fix:grid         # Fix grid system issues
bun run fix:docs         # Fix documentation paths
bun run fix:images       # Update image placeholders
```

## Architecture

### CSS Structure (Atomic Design)
```
src/css/
├── tokens/
│   ├── design-tokens.css  # Colors, spacing, typography, shadows
│   └── breakpoints.css    # @custom-media responsive breakpoints
├── atoms/               # Basic elements (buttons, badges, icons)
├── molecules/           # Simple combinations (alerts, tooltips)
├── organisms/           # Complex components (cards, modals, forms)
├── pages/              # Page-specific fixes and overrides (docs site only)
├── main-lib.css        # Library entry point (npm package — excludes pages/)
├── pages.css           # Aggregates all pages/*.css imports
└── main.css            # Dev entry point (imports main-lib.css + pages.css)
```

### Namespace Isolation
All CSS classes use `.aiab-` prefix to prevent conflicts with agency frameworks (Bootstrap, Tailwind, etc.):
- `.container` → `.aiab-container`, `.btn` → `.aiab-btn`, `.col-N` → `.aiab-col-N`
- Transformation script: `scripts/add-aiab-namespace.js`
- **Important**: Never apply `.aiab-` prefix to JS DOM properties/methods (`.focus()`, `.disabled`, `.input`, etc.)

### Responsive Breakpoints (@custom-media)
All responsive breakpoints are defined as `@custom-media` tokens in `src/css/tokens/breakpoints.css`, compiled by PostCSS at build time:
- `--bp-xs-down` (max-width: 480px) — Phone portrait
- `--bp-sm-down` (max-width: 640px) — Phone landscape
- `--bp-md-down` (max-width: 768px) — Tablet portrait
- `--bp-lg-down` (max-width: 1024px) — Tablet landscape
- `--bp-md-up` (min-width: 768px) — Tablet and up
- `--bp-lg-up` (min-width: 1024px) — Desktop and up
- `--bp-md-only` (min-width: 768px) and (max-width: 1024px) — Tablet only

Usage: `@media (--bp-sm-down) { ... }` — never use hardcoded pixel values.

### Component System
- **Grid**: 16-column flexbox system with `.aiab-col-N` classes (defined in `grid-modern.css`)
- **Responsive**: Mobile-first with @custom-media breakpoint tokens
- **Dark Mode**: CSS custom properties with localStorage persistence
- **Icons**: inline SVGs generated at build time from `lucide-static` (no CDN). Pages use `data-lucide="name"` and load `src/js/icons-lightweight.ts`; unknown names fail the build (see Icons below)
- **Navigation**: Scroll-aware header with `.is-scrolled` state (rAF-throttled)

### JavaScript/TypeScript Modules
All component modules are TypeScript (`.ts`):
```
src/js/
├── navigation.ts          # Mobile nav and dropdowns
├── modal.ts              # Modal dialogs with focus trapping
├── tabs.ts               # Tab components with ARIA
├── carousel.ts           # Splide.js wrapper
├── smooth-scroll.ts      # Anchor scrolling
├── forms.ts              # Form validation and file uploads
├── tooltip.ts            # Tooltips with smart positioning
├── accordion.ts          # Accordion panels
├── dropdown.ts           # Dropdown menus
├── dropdown-enhanced.ts  # Enhanced dropdowns with search
├── toast.ts              # Toast notifications (global Escape dismiss)
├── color-picker.ts       # Color picker component
├── datepicker-enhanced.ts # Date picker
├── data-table.ts         # Data tables with sorting/pagination
├── file-upload-enhanced.ts # File upload with progress
├── search-bar-enhanced.ts # Search with suggestions
├── range-slider.ts       # Range slider input
├── timeline.ts           # Timeline component
├── form-builder.ts       # Drag-and-drop form builder
├── component-registry.ts # Auto-init component registry
├── dark-mode-toggle.ts   # Dark mode toggle button
└── icons.ts              # Lucide icon management
```

### Utilities
```
src/utils/
├── sanitize.ts        # DOMPurify wrapper (sanitizeHTML, escapeHTML, setInnerHTML, isSafeURL)
└── focus-trap.ts      # Shared focus trapping for modals and dialogs
```

## Build Configuration

### Vite Configs
- `vite.config.js` - Library build (default)
- `vite.config.app.js` - Application development
- `vite.config.docs.js` - Documentation site

### Documentation site (`bun run build:site`)
- `vite.config.docs.js` is a real Vite multi-page build. Inputs are `index.html`, `sitemap.html`, `404.html` and every HTML file under `docs/`, `examples/` and `demos/`, except `_archive/` folders. Output goes to `dist-site/` (Netlify `publish`) and mirrors source paths, so URLs don't change.
- Pages reference source directly (`/src/css/main.css`, `/src/index.ts`, `/src/js/*.ts` as `type="module"`); Vite bundles it. There is no copy-and-regex step. Non-module `<script src>` tags are not bundled and ship broken, so always use `type="module"`.
- Page-level CSS goes through PostCSS. `@csstools/postcss-global-data` loads `tokens/breakpoints.css` so `@media (--bp-*)` compiles in standalone stylesheets; the library build and site build share `postcss.config.js`.
- `scripts/postcss-theme-scope.js` rewrites every `@media (prefers-color-scheme: dark)` rule so it defers to `<html data-theme="light">` and also applies for an explicit `data-theme="dark"` on a light OS (via `:where()`, no added specificity). `test/theme-cascade.test.ts` and `test/icons.test.ts` cover it.
- **Navigation**: `includes/navigation.html` is the only copy. Pages carry `<!-- Navigation Include -->`; `scripts/vite-plugin-nav.js` injects it at build/dev time. Never paste the nav into a page. Nav anchors are short (`/docs/foundation.html#grid`); section IDs must match.
- **Skip link**: every page needs an `id="main-content"` target (the `<main>`, or the first `<h1>` when a page has no `<main>`).
- **Legacy pages**: the 2013 pages (`pea.rs`, classic/green themes, `docs/tests/fluid`) depend on `a.mphibio.us` assets that no longer exist, so they live in `_archive/` folders and are not built.

### Icons
- `scripts/generate-icons.js` writes `src/js/icon-set.generated.ts` from `src/icons/core-icons.json`, `src/icons/demo-icons.json` (names built in JS), every `data-lucide` name found in deployable HTML and `src/**/*.ts`, and `lucide-static`. Brand marks Lucide dropped live in `src/icons/brands/`. An unknown name throws.
- Commit the regenerated file; `test/icons-generated.test.ts` fails if it is stale.
- `src/js/icons.ts` still exports `Icon`/`EcommerceIcons`, but its `createIcons` is a no-op mock; use `icons-lightweight.ts`.
- `data-lucide` is an icon name, not a CSS class: namespace scripts must not prefix it. Hydration maps `icon--xs|filled|warning` modifier classes to the `aiab-icon--*` classes the CSS defines; use `iconMarkup(name)` for innerHTML templates, never emoji.
- `src/amp.ts` defines `window.amp` (createModal, createTooltip, createNavigation, refreshIcons, ...), used by the docs and examples. Every deployable page imports `/src/index.ts` + `/src/css/pages.css` so it and the nav behaviour are present.
- `Navigation` takes `(element?, options?)`; `Navigation.create()` replaces an existing instance on that element.
- `Sidebar` (`src/js/sidebar.ts`) and `Steps` (`src/js/steps.ts`) enhance `.aiab-sidebar` / `.aiab-steps` markup; the sidebar auto-initialises and attaches to `el._sidebar`. Demo pages must import components in a `type="module"` script, never rely on inline classic scripts seeing module globals.
- `qa:site` also fails on leaked files (`.md`, backups, `-broken.html`, `_archive/`, internal notes) in the output.
- **No horizontal scroll at 375px.** Grids use `minmax(min(Npx, 100%), 1fr)` (never a bare `minmax(Npx, 1fr)` over ~300px), a `1fr` column next to a fixed sidebar is `minmax(0, 1fr)` with `min-width: 0` on the content, flex rows that can run long use `flex-wrap: wrap`, and tables go inside `.aiab-table-wrapper` (scrolls inside itself). Measure pages at 375px before shipping.
- Bare `<button>` is unstyled (zero-specificity reset); button looks are opt-in via `.aiab-btn`.

### Output Structure (library, `bun run build`)
```
dist/
├── amphibious.es.js    # ES module
├── amphibious.umd.js   # UMD module
├── amphibious.css      # Compiled CSS
└── index.d.ts          # TypeScript declarations
```

## CI/CD Pipeline

GitHub Actions workflow runs on push/PR:
1. **Lint & Format** - Biome checks
2. **Type Check** - TypeScript validation
3. **Tests** - Bun test suite
4. **Build** - Production build with size check (2MB limit)
5. **Site QA** - `build:site` then `qa:site` crawls the built site (allow-list: `scripts/qa-site.allowlist.json`)
6. **Security** - Vulnerability scanning

### Common CI Fixes
- Replace `-webkit-min-device-pixel-ratio` with `min-resolution: 2dppx`
- Use lowercase hex colors (#ed8b00 not #ED8B00)
- Ensure proper CSS selector syntax (no comma before @media)
- Biome schema version must match CI runner (currently 2.3.11)
- `noUnknownMediaFeatureName` and `noUnknownAtRules` are off in biome.json for PostCSS @custom-media support
- Run `bun run format` before committing to avoid formatting drift

## Dark Mode Implementation

### Toggle System
- Button: Top-right 48px circular (sun/moon icons)
- Shortcut: ⌘+Shift+D (Mac) or Ctrl+Shift+D (PC)
- Storage: `localStorage['amphibious-theme']`
- Attribute: `<html data-theme="light|dark">`

### CSS Architecture
```css
/* Default light mode */
:root:not([data-theme="dark"]) { }

/* System preference dark */
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) { }
}

/* User selected dark */
[data-theme="dark"] { }
```

## Testing Strategy

### Setup
- Test runner: Bun with happy-dom
- Setup file: `test/setup.ts` (DOM globals, scroll mocks, getBoundingClientRect)
- Pattern: `test/*.test.ts` files
- Run: `bun test` (453 pass, 1 pre-existing fail, 921 assertions across 18 files)
- Note: Bun 1.2.11 may segfault when running all files via glob — specify files individually if needed

### Test Files (18 total)
| File | Module | Tests |
|------|--------|-------|
| `components.test.ts` | CSS inventory + DOM structure | 58 |
| `modal.test.ts` | Modal lifecycle, ARIA, focus trapping, ModalManager | 44 |
| `tooltip.test.ts` | Tooltip triggers, positioning, keyboard, EcommerceTooltips | 42 |
| `forms.test.ts` | Validation, ARIA, character counters | 29 |
| `carousel.test.ts` | DOM scaffolding, Splide mock, data attributes | 24 |
| `tabs.test.ts` | Tab switching, keyboard nav, ARIA | 20 |
| `theme-cascade.test.ts` | Theme layer precedence | 16 |
| `smooth-scroll.test.ts` | Anchor scrolling, hash nav | 15 |
| `navigation.test.ts` | Mobile menu, dropdowns | 9 |
| `cascade.test.ts` | CSS @layer ordering | 7 |
| `accordion.test.ts` | Accordion panels | ~20 |
| `dropdown.test.ts` | Dropdown menus | ~20 |
| `toast.test.ts` | Toast notifications | ~20 |
| `color-picker.test.ts` | Color picker component | ~20 |
| `datepicker.test.ts` | Date picker component | ~20 |
| `data-table.test.ts` | Data tables | ~20 |
| `file-upload.test.ts` | File upload | ~20 |
| `search-bar.test.ts` | Search with suggestions | ~20 |

## Component Development

### Creating Components
1. Follow Atomic Design hierarchy
2. Use CSS custom properties for theming
3. Include ARIA attributes for accessibility
4. Support keyboard navigation
5. Test in both light/dark modes

### Naming Conventions
- CSS classes: `.aiab-component-name`, `.component-part` (internal parts don't need prefix)
- CSS files: `atoms/component.css`
- TypeScript: `src/js/component.ts`
- Tests: `test/component.test.ts`

## Important Files

### Entry Points
- `src/index.ts` - Main library entry
- `src/css/main.css` - CSS imports orchestration
- `docs/index.html` - Documentation homepage

### Configuration
- `biome.json` - Linting and formatting rules
- `tsconfig.json` - TypeScript configuration
- `.github/workflows/ci.yml` - CI/CD pipeline

### Scripts
- `scripts/build-site.js` - Documentation builder
- `scripts/fix-*.ts` - Various fix utilities

## NPM Package

### Published Package
```json
{
  "name": "@agency-in-a-box/amphibious",
  "version": "2.4.0",
  "exports": {
    ".": "./dist/amphibious.js",
    "./css": "./dist/amphibious.css",
    "./theme": "./dist/theme.css"
  }
}
```

## Knowledge Base

Extended documentation available at:
`/Users/clivemoore/Documents/dockets/claude-project-knowledge-system/amphibious_knowledge/`

## Security

All custom renderer injection points use DOMPurify sanitization:
- `sanitizeHTML()` — for HTML content (tooltips, modals, dropdowns, carousel icons)
- `escapeHTML()` — for plain text interpolation (Modal.alert/confirm, EcommerceTooltips)
- `setInnerHTML()` — safe innerHTML wrapper used by Modal
- Injection points documented with `@security` JSDoc tags

## Current Focus Areas

1. Public open-source release readiness
2. Community contribution readiness and marketing
3. @layer CSS architecture (low priority)

## Known Issues

- **Grid file naming**: Grid CSS lives in `grid-modern.css` (not `grid.css`), navigation in `navigation-unified.css` (not `organisms/navigation.css`)
- **Bun 1.2.11 segfault**: `bun test` (glob mode) may segfault with many files — run test files in batches of ~10
- **Datepicker test**: 1 pre-existing fail in "should navigate to previous month" — date-sensitive bug from JS→TS conversion