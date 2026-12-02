#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const upstream = 'https://github.com/jgraph/drawio.git';
const themes = { light: 'kennedy', dark: 'dark' };
const defaults = {
  embed: '1', proto: 'json', spin: '1', libraries: '1',
  saveAndExit: '0', noSaveBtn: '1', noExitBtn: '1',
  db: '0', od: '0', gapi: '0', tr: '0', gh: '0', gl: '0',
  stealth: '1', offline: '1'
};
const worker = "self.addEventListener('install', () => self.skipWaiting());\n" +
  "self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));\n";

function git(args, cwd) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
}

function redirect(ui, withEmbedDefaults = false) {
  const params = new URLSearchParams(withEmbedDefaults ? { ...defaults, ui } : { ui }).toString();
  return '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>drawio-embed</title><script>' +
    'const url = new URL("../index.html?' + params + '", location.href);' +
    'for (const [key, value] of new URLSearchParams(location.search)) url.searchParams.set(key, value);' +
    'url.hash = location.hash; location.replace(url.href);' +
    '</script><noscript><a href="../index.html?' + params.replaceAll('&', '&amp;') + '">Open</a></noscript>\n';
}

function copyEditor(source, destination) {
  // Copy the entire static webapp, not just the assets requested at startup.
  // Servlet configuration is not part of the static editor.
  fs.cpSync(source, destination, {
    recursive: true,
    filter: (file) => !['WEB-INF', 'META-INF'].includes(path.relative(source, file).split(path.sep)[0])
  });
  const config = path.join(destination, 'js', 'PreConfig.js');
  fs.appendFileSync(config, '\n// TeXlyre mirror: resolve deployment URLs from the actual installation path.\n' +
    'window.DRAWIO_BASE_URL = new URL(".", location.href).href.replace(/\\/$/, "");\n' +
    'window.DRAWIO_LIGHTBOX_URL = window.DRAWIO_BASE_URL;\n' +
    'window.DRAWIO_VIEWER_URL = window.DRAWIO_BASE_URL + "/js/viewer-static.min.js";\n' +
    'window.DRAWIO_CONFIG = window.DRAWIO_CONFIG || {};\n');
  // The upstream production service worker precaches assets absent from the
  // public repository. Keep the mirror's existing non-caching worker.
  fs.writeFileSync(path.join(destination, 'service-worker.js'), worker);
  const english = path.join(destination, 'resources', 'dia_en.txt');
  if (!fs.existsSync(english)) {
    fs.copyFileSync(path.join(destination, 'resources', 'dia.txt'), english);
  }
}

function verify(destination) {
  const required = ['index.html', 'js/PreConfig.js', 'js/PostConfig.js',
    'js/app.min.js', 'js/bootstrap.js', 'js/main.js', 'js/stencils.min.js',
    'js/extensions.min.js', 'styles/grapheditor.css', 'service-worker.js',
    'shortcuts.svg', 'resources/dia_en.txt', 'plugins/text.js',
    'images/github-logo.svg', 'images/github-logo-white.svg',
    'host/index.html', 'VERSION.txt', 'LICENSE'];
  for (const file of required) {
    if (!fs.statSync(path.join(destination, file)).isFile()) throw new Error('Missing ' + file);
  }
  for (const theme of Object.keys(themes)) {
    const dir = path.join(destination, theme);
    const expected = ['VERSION', 'app.html', 'index.html'];
    const entries = fs.readdirSync(dir).sort();
    if (JSON.stringify(entries) !== JSON.stringify(expected) ||
        entries.some((file) => !fs.statSync(path.join(dir, file)).isFile())) {
      throw new Error('Theme must contain only entry points and VERSION: ' + dir);
    }
  }
}

function build(checkout, destination, tag, commit) {
  const version = fs.readFileSync(path.join(checkout, 'VERSION'), 'utf8').trim().replace(/^v/, '');
  if (tag !== 'v' + version) throw new Error('Release tag and upstream VERSION disagree: ' + tag + ' / ' + version);
  const source = path.join(checkout, 'src', 'main', 'webapp');
  fs.rmSync(destination, { recursive: true, force: true });
  // One canonical editor. Theme URLs navigate in the same iframe to the
  // root editor so all relative and dynamically loaded assets stay intact.
  copyEditor(source, destination);
  for (const [theme, ui] of Object.entries(themes)) {
    const dir = path.join(destination, theme);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'app.html'), redirect(ui));
    fs.writeFileSync(path.join(dir, 'index.html'), redirect(ui, true));
    fs.writeFileSync(path.join(dir, 'VERSION'), 'v' + version + '\n');
  }
  fs.cpSync(path.join(root, 'host'), path.join(destination, 'host'), { recursive: true });
  fs.copyFileSync(path.join(checkout, 'LICENSE'), path.join(destination, 'LICENSE'));
  fs.writeFileSync(path.join(destination, '.nojekyll'), '');
  const files = fs.readdirSync(destination, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile());
  const bytes = files.reduce((sum, entry) => sum + fs.statSync(path.join(entry.parentPath, entry.name)).size, 0);
  const languages = fs.readdirSync(path.join(destination, 'resources')).filter((name) => /^dia_.*\.txt$/.test(name)).length;
  const plugins = fs.readdirSync(path.join(destination, 'plugins')).filter((name) => name.endsWith('.js')).length;
  fs.writeFileSync(path.join(destination, 'VERSION.txt'), [
    'Draw.io Embed Mirror', 'Version: ' + version, 'Synced: ' + new Date().toUTCString(),
    'Layout: shared editor', 'Files (excluding VERSION.txt): ' + files.length,
    'Bytes (excluding VERSION.txt): ' + bytes, 'Languages: ' + languages, 'Plugins: ' + plugins,
    'Upstream: ' + upstream, 'Ref: ' + tag, 'Commit: ' + commit, ''
  ].join('\n'));
  verify(destination);
}

function main() {
  const tag = process.argv[2];
  if (!/^v\d+\.\d+\.\d+$/.test(tag || '')) throw new Error('Supply a stable upstream release tag, e.g. v32.7.10');
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'drawio-mirror-'));
  try {
    const checkout = path.join(temporary, 'upstream');
    git(['clone', '--depth', '1', '--branch', tag, upstream, checkout], temporary);
    const commit = git(['rev-parse', 'HEAD'], checkout);
    build(checkout, path.join(root, 'dist', 'drawio-embed'), tag, commit);
    console.log('Built Draw.io ' + tag + ' (' + commit + ')');
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}

module.exports = { build, verify, redirect };
if (require.main === module) main();
