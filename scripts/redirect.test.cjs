'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const vm = require('node:vm');
const { redirect } = require('./build-from-upstream.cjs');

for (const [theme, ui] of [['light', 'kennedy'], ['dark', 'dark']]) {
  for (const entry of ['app.html', 'index.html']) {
    test(theme + '/' + entry + ' preserves the same-origin embed URL', () => {
      const input = new URL('https://example.org/texlyre/core/drawio-embed/' + theme +
        '/' + entry + '?lang=de&embed=1&proto=json&custom=a%26b#foo');
      let result;
      const location = {
        href: input.href, search: input.search, hash: input.hash,
        replace: (href) => { result = new URL(href); }
      };
      const script = redirect(ui, entry === 'index.html').match(/<script>(.*?)<\/script>/s)[1];
      vm.runInNewContext(script, { URL, URLSearchParams, location });
      assert.equal(result.origin, input.origin);
      assert.equal(result.pathname, '/texlyre/core/drawio-embed/index.html');
      assert.equal(result.searchParams.get('ui'), ui);
      assert.equal(result.searchParams.get('lang'), 'de');
      assert.equal(result.searchParams.get('embed'), '1');
      assert.equal(result.searchParams.get('proto'), 'json');
      assert.equal(result.searchParams.get('custom'), 'a&b');
      assert.equal(result.hash, '#foo');
      assert.equal(result.searchParams.get('offline'), entry === 'index.html' ? '1' : null);
    });
  }
}
