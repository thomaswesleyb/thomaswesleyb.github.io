#!/usr/bin/env node
// Verifies that a static build is crawlable: every sitemap URL maps to a pre-rendered HTML file
// with real content and complete, unique metadata. Usage: node scripts/check-crawlable.mjs <dir>

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const MIN_BODY_TEXT_CHARS = 200;
const DESCRIPTION_LENGTH = { min: 50, max: 160 };
const REQUIRED_OG = [
  'og:title',
  'og:description',
  'og:url',
  'og:type',
  'og:site_name',
  'og:image',
  'og:image:alt',
];

function decodeEntities(text) {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function attr(tag, name) {
  const match = tag.match(new RegExp(`\\s${name}="([^"]*)"`, 'i'));
  return match ? decodeEntities(match[1]) : undefined;
}

function findTags(html, tagName) {
  return html.match(new RegExp(`<${tagName}\\b[^>]*>`, 'gi')) ?? [];
}

function metaContents(html, key, value) {
  return findTags(html, 'meta')
    .filter((tag) => attr(tag, key) === value)
    .map((tag) => attr(tag, 'content'));
}

function textOf(fragment) {
  return decodeEntities(fragment.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function visibleBodyText(html) {
  const body = html.match(/<body\b[^>]*>([\s\S]*)<\/body>/i)?.[1] ?? '';
  return textOf(body.replace(/<(script|style|template)\b[\s\S]*?<\/\1>/gi, ' '));
}

function sitemapUrls(buildDir) {
  const sitemapPath = join(buildDir, 'sitemap.xml');
  if (!existsSync(sitemapPath)) {
    throw new Error(`No sitemap.xml in ${buildDir}. Is the build directory correct?`);
  }
  const xml = readFileSync(sitemapPath, 'utf8');
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
}

// GitHub Pages serves /about from about.html (200) or about/index.html (after a 301 to /about/).
// Only the former keeps the slash-less canonical URL, so only it counts.
function htmlFileForPath(buildDir, pathname) {
  return pathname === '/' ? join(buildDir, 'index.html') : join(buildDir, `${pathname}.html`);
}

function listHtmlRoutes(buildDir) {
  const routes = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) {
        walk(full);
      } else if (entry.endsWith('.html') && entry !== '404.html') {
        const rel = '/' + relative(buildDir, full).replace(/\\/g, '/').replace(/\.html$/, '');
        routes.push(rel === '/index' ? '/' : rel.replace(/\/index$/, '/'));
      }
    }
  };
  walk(buildDir);
  return routes;
}

function checkMetadata(html, url, errors) {
  const titles = findTags(html, 'title');
  const title = textOf(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '');
  if (titles.length !== 1 || !title) {
    errors.push(`expected exactly one non-empty <title>, found ${titles.length}`);
  }

  const descriptions = metaContents(html, 'name', 'description');
  const description = descriptions[0] ?? '';
  if (descriptions.length !== 1) {
    errors.push(`expected exactly one meta description, found ${descriptions.length}`);
  } else if (
    description.length < DESCRIPTION_LENGTH.min ||
    description.length > DESCRIPTION_LENGTH.max
  ) {
    errors.push(
      `meta description is ${description.length} chars; ` +
        `keep it within ${DESCRIPTION_LENGTH.min}-${DESCRIPTION_LENGTH.max}`,
    );
  }

  const canonicals = findTags(html, 'link').filter((tag) => attr(tag, 'rel') === 'canonical');
  if (canonicals.length !== 1 || attr(canonicals[0], 'href') !== url) {
    const found = canonicals.map((tag) => attr(tag, 'href')).join(', ') || 'none';
    errors.push(`expected one canonical equal to ${url}, found: ${found}`);
  }

  return { title, description };
}

function checkSocial(html, url, buildDir, errors) {
  for (const property of REQUIRED_OG) {
    const values = metaContents(html, 'property', property);
    if (values.length !== 1 || !values[0]) {
      errors.push(`expected exactly one non-empty ${property}, found ${values.length}`);
    }
  }
  const [ogUrl] = metaContents(html, 'property', 'og:url');
  if (ogUrl !== undefined && ogUrl !== url) {
    errors.push(`og:url is ${ogUrl}, expected ${url}`);
  }

  if (metaContents(html, 'name', 'twitter:card').length !== 1) {
    errors.push('expected exactly one twitter:card meta tag');
  }

  const [ogImage] = metaContents(html, 'property', 'og:image');
  if (ogImage === undefined) return;
  const origin = new URL(url).origin;
  if (!ogImage.startsWith(`${origin}/`)) {
    errors.push(`og:image must be an absolute URL on ${origin}, got ${ogImage}`);
  } else if (!existsSync(join(buildDir, new URL(ogImage).pathname))) {
    errors.push(`og:image points to ${ogImage}, which is not in the build output`);
  }
}

function checkPersonSchema(html, errors) {
  const blocks = [
    ...html.matchAll(/<script\b[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi),
  ];
  const types = [];
  for (const [, json] of blocks) {
    try {
      types.push(JSON.parse(json)['@type']);
    } catch (error) {
      errors.push(`JSON-LD block does not parse: ${error.message}`);
    }
  }
  if (!types.includes('Person')) {
    errors.push('homepage needs a JSON-LD block with "@type": "Person"');
  }
}

function checkPage(buildDir, url) {
  const pathname = new URL(url).pathname;
  const file = htmlFileForPath(buildDir, pathname);
  if (!existsSync(file)) {
    return {
      errors: [`no file ${relative(buildDir, file)}; GitHub Pages would not return 200`],
    };
  }

  const html = readFileSync(file, 'utf8');
  const errors = [];

  const h1 = textOf(html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? '');
  if (!h1) errors.push('no non-empty <h1> in the static HTML');

  const bodyText = visibleBodyText(html);
  if (bodyText.length < MIN_BODY_TEXT_CHARS) {
    errors.push(
      `only ${bodyText.length} chars of visible body text ` +
        `(need ${MIN_BODY_TEXT_CHARS}); is the page pre-rendered?`,
    );
  }

  const { title, description } = checkMetadata(html, url, errors);
  checkSocial(html, url, buildDir, errors);
  if (pathname === '/') checkPersonSchema(html, errors);

  return { errors, title, description };
}

function checkUnique(results, field, failures) {
  const seen = new Map();
  for (const [url, result] of results) {
    const value = result[field];
    if (!value) continue;
    if (seen.has(value)) {
      failures.push(`${url}: ${field} duplicates ${seen.get(value)}: "${value}"`);
    } else {
      seen.set(value, url);
    }
  }
}

function checkNotFoundPage(buildDir, failures) {
  const file = join(buildDir, '404.html');
  if (!existsSync(file)) {
    failures.push('404.html: missing; unknown URLs would get the GitHub default page');
    return;
  }
  const html = readFileSync(file, 'utf8');
  const robots = metaContents(html, 'name', 'robots');
  if (!robots.some((value) => value?.includes('noindex'))) {
    failures.push('404.html: missing <meta name="robots" content="noindex">');
  }
  if (/location\.replace|location\.href\s*=/.test(html)) {
    failures.push('404.html: contains a JS redirect; it should render the not-found page');
  }
}

function main() {
  const buildDir = process.argv[2];
  if (!buildDir) {
    console.error('Usage: node scripts/check-crawlable.mjs <build-dir>');
    process.exit(2);
  }

  const urls = sitemapUrls(buildDir);
  const failures = [];
  const results = new Map();

  for (const url of urls) {
    const result = checkPage(buildDir, url);
    results.set(url, result);
    for (const error of result.errors) failures.push(`${url}: ${error}`);
  }
  checkUnique(results, 'title', failures);
  checkUnique(results, 'description', failures);

  const sitemapPaths = new Set(urls.map((url) => new URL(url).pathname));
  for (const route of listHtmlRoutes(buildDir)) {
    if (!sitemapPaths.has(route)) {
      failures.push(`${route}: pre-rendered page is missing from sitemap.xml`);
    }
  }
  checkNotFoundPage(buildDir, failures);

  if (failures.length > 0) {
    console.error(`Crawlability check failed (${failures.length} problems):`);
    for (const failure of failures) console.error(`  - ${failure}`);
    process.exit(1);
  }
  console.log(`Crawlability check passed for ${urls.length} URLs in ${buildDir}`);
}

main();
