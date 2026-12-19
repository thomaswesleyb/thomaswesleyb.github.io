# Spike: Make the Site Crawlable and Indexable

| | |
|---|---|
| **Status** | WP-0, 2, 3, 4, 5, 6 done; WP-7 pending deploy (see §0) |
| **Date** | 2026-10-07 |
| **Branch** | `crawling` |
| **Timebox** | 1 session (investigation complete; implementation not started) |
| **Audience** | Implementing agents and the site owner |

This document gives the findings, the decision, and the ordered work packages (WPs). An
implementing agent should read §1–§5 for context, then do §6 in order. Each WP has its own
acceptance criteria. Items that need the owner's input are in §8. Don't guess those.

---

## 0. Implementation Status (updated 2026-11-12)

| WP | State | Notes |
|---|---|---|
| WP-0 | Done | `scripts/check-crawlable.mjs`. Mutation-tested: catches a missing h1, an empty shell, duplicate title/description, a wrong canonical, sitemap/route drift, an unflattened route, a 404 without noindex, and missing JSON-LD |
| WP-1 | Skipped | WP-3 shipped instead |
| WP-2 | Done | React 19.3, React Router 8.4, Vite 8.3, TypeScript 6.0 (typescript-eslint caps TS at <6.1). Pixel-identical to production |
| WP-3 | Done | `src/root.tsx`, `src/routes.ts`, `react-router.config.ts` (`appDirectory: 'src'`), `scripts/flatten-html.mjs`. §4.3 verified on the live host: `/x` serves `x.html` with 200, a directory 301s. **Finding:** the prerenderer renders at `/about/` (trailing slash), so `Navbar` uses `NavLink` (not `end` except for `/`), because an exact `pathname ===` check renders the wrong active state |
| WP-4 | Done | React 19 native head tags; `react-helmet-async` removed |
| WP-5 | Done | Person JSON-LD with `alternateName` (Wesley Bailey, Thomas Wesley Bailey, Thomas W. Bailey); homepage title `T. Wesley Bailey \| Technical Geopolitical Intelligence Analyst` and the name as `<h1>` (visual output unchanged); `og:image` is a generated text card (`public/og-image.png`, source `scripts/og-image.html`) with `twitter:card=summary_large_image`. The checker now requires `og:image` and `og:image:alt`. Owner chose to stay on `github.io` (§8 Q5) |
| WP-6 | Done | Single workflow: build + check on every PR/push, deploy + `scripts/smoke-test-deploy.sh` on main. `configure-pages`/`upload-pages-artifact`/`deploy-pages` are left on their working v3/v4 pins; newer majors exist (v6/v5/v5), so bump them in a separate PR |
| WP-7 | Pending deploy | Do it after this branch is deployed and the smoke test passes. No custom domain, so Search Console uses `https://thomaswesleyb.github.io/` |

Remaining non-SEO follow-ups: two build-time-only advisories (`braces`, `postcss-selector-parser`)
that need Tailwind 3 → 4. Production dependencies have 0 advisories.

---

## 1. Problem Statement

The site (`https://thomaswesleyb.github.io`) is a client-rendered React SPA on GitHub Pages.
Search engines and link-preview bots can't reliably discover, fetch, or understand its pages.
The likely result is that a search for "T. Wesley Bailey" doesn't return the About, Work, or
Experience pages, and shared links show generic previews.

**Goal:** every public route returns `200 OK` with complete, route-specific HTML: content,
`<title>`, description, canonical, Open Graph, and structured data. That HTML must exist
before any JavaScript runs, while the current React UX stays as it is.

---

## 2. Evidence (measured 2026-10-07)

### 2.1 Live HTTP status per route

```
$ curl -s -o /dev/null -w "%{http_code}" https://thomaswesleyb.github.io<path>
/              200   (1935 B, empty app shell)
/about         404   (506 B, public/404.html)
/work          404
/experience    404
/contact       404
/sitemap.xml   200
/robots.txt    200
```

**This is the main defect.** GitHub Pages has no file for `/about`, so it serves
`public/404.html` with status **404**. That file runs a JS redirect to `/?path=/about`, and
`index.html` then rewrites the URL with `history.replaceState`. Browsers end up on the right
page. Crawlers do not:

- Googlebot treats a 404 response as "page does not exist" and drops it from the index. It
  does not render JavaScript on error responses to look for content. All four sitemap
  entries other than `/` therefore point to 404s, which hurts trust in the sitemap.
- Bing, DuckDuckGo (via Bing), LinkedIn, Slack, iMessage, X, Discord, and most LLM crawlers
  either don't run JS or don't follow JS redirects. They get an empty 404.

### 2.2 Build output contains no content

`npm run build` (Vite 6.0.3) emits one HTML file:

```
dist/index.html        1.94 kB   <div id="root"></div> + generic meta
dist/assets/index-*.js 17 kB
dist/assets/vendor-*.js 193 kB
```

Even the homepage's crawlable HTML has no `<h1>`, no body text, no internal links, and no
canonical. Per-route `<title>`/description/canonical exist only after `react-helmet-async`
runs in the browser (`src/components/MetaTags.tsx`).

### 2.3 Other SEO gaps found during review

| # | Finding | Location |
|---|---|---|
| G1 | No `og:image`, `og:site_name`, or `twitter:card`, so link previews have no image | `index.html`, `MetaTags.tsx` |
| G2 | No JSON-LD `Person` structured data, which is the main signal for a personal-name query | none |
| G3 | Homepage `<h1>` does not contain the owner's name. The name only appears in a `<p>` | `src/pages/Home.tsx:13-16` |
| G4 | Homepage title renders as `Home \| T. Wesley Bailey`. "Home" is wasted title space | `Home.tsx:7`, `MetaTags.tsx:13` |
| G5 | No real 404 page. Unknown URLs redirect to `/` and render an empty `<main>` (soft 404) | `App.tsx` has no `*` route |
| G6 | `sitemap.xml` is hand-maintained, has no `<lastmod>`, and nothing checks it against the routes | `public/sitemap.xml` |
| G7 | No Search Console / Bing Webmaster verification, so there's no way to observe indexing | none |

### 2.4 Root cause

Two architecture decisions together cause the problem (see `docs/overhaul.md` §5.14 and §7):

1. **Rendering:** all HTML is produced at runtime in the browser.
2. **Hosting:** GitHub Pages is a static file server with no rewrite rules. The only SPA
   fallback it offers is `404.html`, which is always served with status 404.

Adding meta tags (what the overhaul did) can't fix this. The fix is to **emit a real HTML
file per route at build time**.

---

## 3. Constraints

- **Hosting stays GitHub Pages** (free, already wired up in `.github/workflows/gh-pages.yml`).
  It has no server runtime, no rewrites, and no custom headers.
- **The visual design and UX stay the same.** This is a rendering and metadata change, not a redesign.
- **The Contact form keeps working.** It's client-side `fetch` to Formspree, which is
  compatible with pre-rendering because it hydrates normally.
- The owner's global standards apply: few dependencies, pinned exact versions, latest stable
  versions looked up at implementation time, replace-don't-deprecate, and guardrails first.

---

## 4. Options Evaluated

| Option | How | Fixes 404s | Content in HTML | New deps | Code we own | Verdict |
|---|---|---|---|---|---|---|
| **A. React Router framework mode, `ssr:false` + `prerender`** | First-party build-time pre-render of each route to static HTML. Hydrates into the same SPA | ✅ | ✅ | `@react-router/dev` (same vendor as current router) | Minimal, config only | **Chosen** |
| B. `vite-react-ssg` | Third-party SSG wrapper around React Router | ✅ | ✅ | `vite-react-ssg` (pre-1.0, v0.9.2, single maintainer) | Low | Rejected: pre-1.0 third-party dependency on the critical build path when the router vendor already ships this feature |
| C. Custom pre-render script | Vite SSR build + `renderToString` per route + write files (Vite's documented pattern) | ✅ | ✅ | None | ~100–150 lines of build code + Helmet SSR extraction | Viable fallback if A is blocked. We'd have to maintain it |
| D. Headless-browser snapshot (Puppeteer / `react-snap`) | Load each route in Chromium at build time and save the DOM | ✅ | ✅ | Chromium (~150 MB) in CI; `react-snap` is unmaintained | Medium | Rejected: heavy, flaky, large attack surface |
| E. Re-platform (Astro, Next static export) | Rewrite on a content-first framework | ✅ | ✅ | Whole new framework | Rewrite | Rejected: too much for 5 pages |
| F. Copy `index.html` to each route path at build time | Post-build step writes `about.html` etc. | ✅ | ❌ (still empty shell) | None | ~15 lines | **Optional stopgap only** (WP-1). Fixes status codes. Google indexes after JS render. Non-JS crawlers still see nothing |
| G. Do nothing, rely on Googlebot's JS rendering | none | ❌ | ❌ | none | none | Rejected: the 404 status stops rendering before it starts |

### 4.1 Decision: Option A

React Router framework mode with `ssr: false` and `prerender` is the router vendor's
documented approach for static hosts ("Pre-rendering with `ssr:false`",
reactrouter.com/how-to/pre-rendering). It:

- writes one HTML file per route with fully rendered content and head tags,
- hydrates into the same client app, so navigation, the mobile menu, and the Contact form
  behave as they do now,
- **lets us delete code**: `public/404.html`'s redirect, the `?path=` script in
  `index.html`, `react-helmet-async`, and `main.tsx`'s manual `createRoot`,
- fails the build on unsupported exports (`action`/`headers`), so static-host mistakes show
  up at build time.

**Cost:** it needs a platform upgrade. React Router 8.x (current: 8.4.0) requires
`react`/`react-dom >= 19.2.7`, `vite ^7 || ^8`, and Node `>= 22.22.0`. The site is on React
18.3 / Vite 6.0 / RR 7.0.2, so the upgrade is needed either way. Splitting it into its own WP
(WP-2) keeps the risk contained.

**Fallback:** if WP-3 runs into an issue that can't be fixed within the session (for example
a Tailwind/PostCSS incompatibility with the RR Vite plugin), switch to **Option C** and keep
WP-0's acceptance checks unchanged. They don't depend on the implementation.

### 4.2 Decision: metadata via React 19 native tags

React 19 hoists `<title>`, `<meta>`, and `<link>` rendered anywhere in the tree into
`<head>`, including during pre-render. RR's docs recommend this over the `meta` route export.
Rewrite `MetaTags.tsx` to render those elements directly instead of wrapping them in
`<Helmet>`. **The `MetaTags` props stay the same, so page files don't change**, and
`react-helmet-async` is removed. WP-0's checker confirms the tags end up in the static
`<head>`. If they don't, switch to the RR `meta` export plus `<Meta/>`/`<Links/>` in `root.tsx`.

### 4.3 Decision: URL shape (trailing slash)

The current canonical URLs, sitemap, and `<Link>`s use **no trailing slash** (`/about`). RR's
pre-render writes `about/index.html`. GitHub Pages answers `/about` for a directory with a
**301 to `/about/`**, which would conflict with the canonical. **Verify this first in WP-3.**
If the 301 happens, add a post-build step that flattens `build/client/<route>/index.html` to
`build/client/<route>.html`, which Pages serves at `/about` with a 200. Don't move the
canonical to trailing-slash form. Keeping existing URLs stable is cheaper than changing every
reference.

---

## 5. Target Architecture

```
app/
  root.tsx            <html>/<head>/<body> shell: Navbar, <Outlet/>, Footer, <Scripts/>,
                      fonts, favicon, theme-color, site-wide defaults
  routes.ts           route config: index → Home, about, work, experience, contact, * → NotFound
  routes/             (or keep src/pages/ and point routes.ts at them, which is less churn)
react-router.config.ts  { ssr: false, prerender: [ "/", "/about", "/work", "/experience", "/contact" ] }
build/client/         deploy artifact (replaces dist/)
  index.html          fully rendered Home
  about.html          fully rendered About   (after flatten step, if needed)
  ...
  404.html            rendered NotFound page with <meta name="robots" content="noindex">
  sitemap.xml, robots.txt, favicon.svg, assets/
```

Keep `src/pages/*` and `src/components/*` where they are. Point `routes.ts` at the existing
page modules with the `appDirectory` config, or move them. Pick whichever leaves the smaller
diff. Don't do both.

---

## 6. Work Packages (do in order; one PR per WP unless noted)

Before adding any dependency, check its current stable version (`npm view <pkg> version`)
and pin an exact version (no `^`/`~`).

### WP-0: Guardrails first (crawlability checker)

Write the test before the fix. Add `scripts/check-crawlable.mjs`, a Node script with no
dependencies, run as `npm run check:crawlable -- <buildDir>`. For every `<loc>` in
`<buildDir>/sitemap.xml`, it must assert:

1. A static file exists that GitHub Pages would serve with a 200 for that path (`/` →
   `index.html`, `/about` → `about.html`, or `about/index.html` if WP-3 keeps directories).
2. The file contains a non-empty `<h1>` and at least 200 characters of visible body text
   outside `<script>`. (Rejects the empty shell.)
3. `<title>` exists and is **unique** across all routes.
4. `<meta name="description">` exists and is unique, 50–160 chars.
5. `<link rel="canonical">` equals the sitemap `<loc>` exactly.
6. `og:title`, `og:description`, `og:url` (= canonical), `og:type` exist.
   (`og:image` and `twitter:card` are added to the check in WP-5.)
7. The set of sitemap URLs equals the set of pre-rendered routes in both directions, so the
   sitemap can't drift from the router (G6).

Also check that `404.html` exists and contains `noindex`.

Use simple regex/string checks on the HTML. It's our own build output, so a parser
dependency isn't justified.

**Acceptance:** run against the current `dist/`, the script **fails** on items 1–5, and its
messages name the route and the missing item. Commit it with a note in the PR description
that it is expected to fail until WP-3. Wire it into CI in WP-6, not here.

### WP-1: Stopgap (optional; skip if WP-2/3 ship within ~a week)

Option F: a small Vite plugin in `vite.config.ts` (`closeBundle` hook) that copies
`dist/index.html` to `dist/<route>.html` for each non-root route. This fixes the 404 status
on its own. Google will then render JS and index the pages. Delete it in WP-3 (replace, don't
deprecate).

**Acceptance:** after deploy, `curl -o /dev/null -w '%{http_code}'` on every sitemap URL
returns `200`.

### WP-2: Platform upgrade (no behavior change)

Upgrade, still in library mode, so each step can be checked on its own:

- `react`, `react-dom`, `@types/react`, `@types/react-dom` → 19.x latest
- `vite` → 8.x latest, `@vitejs/plugin-react` → latest compatible
- `react-router-dom` → replace with `react-router` 8.x (v7+ merged the packages; import
  `BrowserRouter`, `Link`, etc. from `react-router`)
- `typescript` → latest compatible with `@react-router/dev` (peer: `^5.1 || ^6 || ^7`)
- Add `"engines": { "node": ">=22.22.0" }`. Set `node-version` in the workflow to match.
- Remove `build.rollupOptions.output.manualChunks` from `vite.config.ts`. Vite 8 uses
  Rolldown, and the option is unnecessary once the RR plugin owns chunking in WP-3.

Check React 19 breaking changes that affect this code: `react-helmet-async@3.0.0` needs to
work on React 19 until WP-4 removes it. If it doesn't, combine WP-2 and WP-4.

**Acceptance:** `npm run build` and `npm run lint` pass with zero warnings. `npm run preview`
renders all 5 routes identically to production (compare screenshots at 1280px and 400px).
The Contact form submits.

### WP-3: Framework mode + pre-rendering

1. Add `@react-router/dev` (pinned). Replace `@vitejs/plugin-react` with `reactRouter()` from
   `@react-router/dev/vite` in `vite.config.ts`.
2. Add `react-router.config.ts`: `ssr: false`, `prerender` = explicit list of the five paths
   (explicit is better than `true` because it is the same list the sitemap check compares
   against).
3. Add `app/root.tsx`. Move `index.html`'s head contents (charset, viewport, theme-color,
   font preconnects/stylesheet, favicon) and the `Navbar`/`<main>`/`Footer` layout from
   `App.tsx` into it. Import `src/styles/index.css` there.
4. Add `app/routes.ts` mapping paths to the existing page modules. Add a `*` route to a new
   `NotFound` page.
5. **Delete:** `index.html`, `src/main.tsx`, `src/App.tsx`, `public/404.html` (the redirect
   hack), and the `?path=` script.
6. Change `build` script to `react-router build`. Update `tsconfig` includes for `app/` and
   `.react-router/types`. Add `.react-router/` to `.gitignore`.
7. **Verify the URL shape (§4.3).** Find out how GitHub Pages serves `/about` when only
   `about/index.html` exists. Check against a Pages deployment or a published GitHub Pages
   docs statement, not a guess. If it 301s, add the flatten step (post-build Node script, run
   in the `build` npm script).
8. Make sure `build/client/404.html` contains the rendered NotFound page. If RR doesn't emit
   it, generate it by pre-rendering a `/404` path and renaming it in the same post-build
   script. Don't keep any redirect JS in it.
9. Make sure `Footer`'s `new Date().getFullYear()` doesn't cause a hydration mismatch
   warning. (It's fixed at build time. If a build from last year is viewed after Jan 1,
   React warns.) Pass `suppressHydrationWarning` on that element, or render the year at
   build time only.

**Acceptance:** `npm run check:crawlable -- build/client` **passes** items 1–7 (excluding
og:image/twitter:card). The browser console shows no hydration warnings on any route.
Client-side navigation between routes doesn't do a full page reload. The mobile menu and
Contact form work. `view-source:` on `/work` shows the work cards' text.

### WP-4: Metadata rewrite

1. Rewrite `src/components/MetaTags.tsx` to render React 19 native `<title>`, `<meta>`, and
   `<link rel="canonical">` (§4.2). Keep its props. Remove `react-helmet-async` and
   `HelmetProvider`.
2. Move site-wide defaults (`og:type`, `og:site_name`, `author`, `theme-color`) into
   `root.tsx` once. Per-page tags come only from `MetaTags`. Check the built HTML for
   **duplicate** `<title>` or `description` tags. A duplicate is a failure.
3. Add a check to WP-0's script: exactly one `<title>` and one `meta[name=description]` per page.

Do this in the same PR as WP-3 if helmet breaks during WP-3.

**Acceptance:** WP-0 checks pass. `react-helmet-async` is gone from `package.json` and the lockfile.

### WP-5: Rich results and social previews (needs owner input, §8)

1. JSON-LD `Person` on the homepage (in `Home.tsx`, as
   `<script type="application/ld+json">`): `name`, `alternateName` (name variants from
   the owner), `url`, `jobTitle`, `description`, `alumniOf` (JHU SAIS, Sewanee),
   `worksFor`/`affiliation` (CSIS), `knowsLanguage`, `sameAs` (LinkedIn, GitHub). Use only
   facts already on the site. Don't invent claims.
2. `og:image` (1200×630 PNG/JPG in `public/`, absolute URL), `og:image:alt`,
   `twitter:card=summary_large_image`. Site-wide default in `root.tsx`. Pages may override.
3. Homepage title and H1 (G3/G4): pass the title so that it renders as
   `T. Wesley Bailey | Technical Geopolitical Intelligence Analyst` instead of
   `Home | T. Wesley Bailey` (add an optional `fullTitle` override to `MetaTags`, used only
   by Home). Put the name in the `<h1>` (for example make the existing name `<p>` the
   `<h1>` and the tagline an `<h2>`/`<p>`) **without changing the visual design**. Change
   classes only, not visual output. The owner approves the wording (§8).
4. Extend WP-0's checker: `og:image` (absolute URL, file exists in build), `twitter:card`,
   and on `/` a JSON-LD block that parses with `JSON.parse` and has `@type: "Person"`.

**Acceptance:** checker passes. Google Rich Results Test
(search.google.com/test/rich-results) on the deployed `/` detects a valid Person. The
opengraph.xyz (or LinkedIn Post Inspector) preview shows the image, title, and description
for `/` and `/work`.

### WP-6: CI enforcement and post-deploy smoke test

In `.github/workflows/gh-pages.yml`:

1. Upload path `./dist` → `./build/client`.
2. After `npm run build`, run `npm run check:crawlable -- build/client`. A failure blocks deploy.
3. After `deploy-pages`, add a smoke step: for each `<loc>` in the built sitemap, `curl` and
   fail the job unless the status is `200` and the body contains that page's `<h1>` text.
   Also assert `/this-does-not-exist` returns `404`.
4. Add a PR-triggered workflow (or job) that runs build + check without deploying, so
   regressions are caught before merge.
5. Keep actions SHA-pinned. Run `actionlint` and `zizmor` on the workflow. Set
   `persist-credentials: false` on checkout.

**Acceptance:** a PR that deletes an `<h1>` or adds a route without a sitemap entry fails CI.
Confirm this by pushing a throwaway commit that breaks the build output and checking that it
goes red, then revert it.

### WP-7: Search engine onboarding (owner action, agent prepares)

The agent prepares; the owner does the steps that need their accounts:

1. Google Search Console: add the URL-prefix property `https://thomaswesleyb.github.io/`.
   Verify with an HTML meta tag. The agent adds the token to `root.tsx` once the owner
   provides it. Submit `sitemap.xml`. Use URL Inspection → "Request indexing" for all 5 URLs.
2. Bing Webmaster Tools: import from Search Console. This also covers DuckDuckGo and many
   LLM search tools.
3. Add `<lastmod>` to sitemap entries, generated at build time from the git commit date of
   each page's source file, or dropped entirely. Never use a hand-typed date that goes stale.

**Acceptance (measured ~2 weeks after launch):** Search Console "Pages" report shows 5
indexed, 0 "Not found (404)". `site:thomaswesleyb.github.io` returns all 5 pages.

---

## 7. Risks

| Risk | Likelihood | Mitigation |
|---|---|---|
| React 19 / RR 8 / Vite 8 upgrade breaks something (helmet, Tailwind 3 PostCSS, ESLint plugins) | Medium | WP-2 is isolated with a visual-diff acceptance check. Option C is the fallback for WP-3 |
| GitHub Pages trailing-slash 301 creates canonical mismatch | Medium | §4.3 verification + flatten step |
| Hydration mismatches (year in footer, anything reading `window` during render) | Low | Explicit check in WP-3. Today only `Navbar` uses browser APIs, and only inside `useEffect` |
| Google takes weeks to re-crawl after the old 404s | High (expected) | WP-7 manual indexing requests. This is a timing problem, not a correctness problem |
| `.data` files / client navigation fetches on a static host | Low | No route has a `loader`, so no `.data` requests are expected. Confirm in WP-3 that the network tab shows none during client navigation |

---

## 8. Open Questions for the Owner (blocking only the WPs listed)

1. **Name variants** for JSON-LD `alternateName` and the homepage H1: "T. Wesley Bailey",
   "Wesley Bailey", "Thomas Wesley Bailey"? (WP-5)
2. **Homepage title and H1 wording.** Approve the proposal in WP-5.3 or provide your own. (WP-5)
3. **Social preview image.** Provide one, or approve a generated text-only card (name +
   tagline on the site's dark background). (WP-5)
4. **Search Console / Bing access.** You need to do the property setup and paste the
   verification token. (WP-7)
5. **Custom domain?** A custom domain (e.g. `twesleybailey.com`) usually ranks better for a
   name query than a `github.io` subdomain. Out of scope here, but if it's coming, do it
   **before** WP-7 so that indexing effort isn't spent on URLs that will move. All absolute
   URLs come from the single `BASE_URL` constant plus `sitemap.xml`, which the checker
   cross-validates.
6. **Stopgap WP-1:** ship it now, or wait for WP-3?

---

## 9. Adjacent Issues (flagged, not in scope; separate PRs)

- ~~`node_modules/` is partially committed~~ Fixed: untracked on this branch.
- `README.md` is still the Vite template boilerplate.
- `WorkCard.tsx` derives the WebP path with `imageUrl.replace('.png', '.webp')` and has a
  leftover TODO. The image it refers to is no longer used on `Work.tsx`.

## 10. Out of Scope

- Visual redesign or new content beyond the H1/title wording in WP-5.
- Moving hosting off GitHub Pages.
- Blog/MDX content pipeline (if one is added later, RR `prerender` accepts an async function
  that can list content files, so this architecture extends to it).
- Analytics.
