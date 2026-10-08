#!/usr/bin/env node
// GitHub Pages serves /about from about.html with a 200, but answers /about with a 301 to /about/
// when only about/index.html exists. React Router pre-renders <route>/index.html, so move each one
// to <route>.html to keep the canonical slash-less URLs. Usage: node scripts/flatten-html.mjs <dir>

import { existsSync, readdirSync, renameSync, rmdirSync, statSync, unlinkSync } from 'node:fs';
import { join, relative } from 'node:path';

// Unknown URLs are served 404.html (the pre-rendered catch-all route), so the SPA fallback
// would only add an extra crawlable URL.
const SPA_FALLBACK = '__spa-fallback.html';

function flattenDir(buildDir, dir) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (!statSync(full).isDirectory()) continue;

    flattenDir(buildDir, full);
    const indexFile = join(full, 'index.html');
    if (!existsSync(indexFile)) continue;

    const target = `${full}.html`;
    if (existsSync(target)) {
      throw new Error(`Cannot flatten ${relative(buildDir, indexFile)}: ${target} already exists`);
    }
    renameSync(indexFile, target);
    if (readdirSync(full).length === 0) rmdirSync(full);
    console.log(`Flattened ${relative(buildDir, indexFile)} -> ${relative(buildDir, target)}`);
  }
}

function main() {
  const buildDir = process.argv[2];
  if (!buildDir || !existsSync(buildDir)) {
    console.error('Usage: node scripts/flatten-html.mjs <existing-build-dir>');
    process.exit(2);
  }
  flattenDir(buildDir, buildDir);

  const fallback = join(buildDir, SPA_FALLBACK);
  if (existsSync(fallback)) unlinkSync(fallback);
}

main();
