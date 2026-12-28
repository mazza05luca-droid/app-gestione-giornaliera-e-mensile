import { build } from 'esbuild';
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, extname } from 'node:path';

// Stile della mappa (Leaflet), copiato dal pacchetto
writeFileSync('public/leaflet.css', readFileSync('node_modules/leaflet/dist/leaflet.css'));

await build({
  entryPoints: ['src/app.js'],
  bundle: true,
  minify: true,
  format: 'esm',
  target: ['safari16', 'chrome110'],
  outfile: 'public/app.js',
  define: { __APP_VERSION__: JSON.stringify((readFileSync('public/sw.js', 'utf8').match(/wild-v(\d+)/) || [])[1] || '?') },
});

// Inserisce i file del sito dentro il server (worker/static.js).
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.woff2': 'font/woff2' };
const files = {};
const walk = (dir) => {
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (TYPES[extname(f)]) files['/' + relative('public', p)] = { type: TYPES[extname(f)], b64: readFileSync(p).toString('base64') };
  }
};
walk('public');
const version = Date.now().toString(36);
writeFileSync('worker/static.js', `// Generato da build.mjs: non modificare.\nexport const VERSION = '${version}';\nexport const FILES = ${JSON.stringify(files)};\n`);
console.log('build ok', Object.keys(files).length, 'file');
