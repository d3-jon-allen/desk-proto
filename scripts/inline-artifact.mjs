// Inlines the Vite build (dist-artifact/) into one HTML file for the Claude artifact.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = 'dist-artifact';
const assets = join(dir, 'assets');
const files = readdirSync(assets);
const js = readFileSync(join(assets, files.find((f) => f.endsWith('.js'))), 'utf8');
const css = readFileSync(join(assets, files.find((f) => f.endsWith('.css'))), 'utf8');
let html = readFileSync(join(dir, 'index.html'), 'utf8');

html = html
  .replace(/<meta charset[^>]*>\s*<meta name="viewport"[^>]*>/, "")
  .replace(/<script type="module"[^>]*><\/script>/, '')
  .replace(/<link rel="stylesheet"[^>]*href="\.\/assets[^>]*>/, '')
  .replace('<title>Desk · attention prototype</title>', '<title>Reinsurance Desk</title><meta name="claude:viewport-fit-sides" content="cover">')
  .replace('</head>', `<style>${css}</style></head>`)
  .replace('</body>', `<script type="module">${js.replace(/<\/script/g, '<\\/script')}</script></body>`);

// The Artifact tool wraps the page in its own skeleton: keep only head/body content.
html = html.replace(/<!doctype html>\s*<html[^>]*>\s*<head>/i, '').replace(/<\/head>\s*<body>/i, '').replace(/<\/body>\s*<\/html>\s*$/i, '');
writeFileSync(join(dir, 'artifact.html'), html);
console.log('artifact.html', (html.length / 1024).toFixed(0) + ' KB');
