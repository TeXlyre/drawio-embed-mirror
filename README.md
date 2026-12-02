# Draw.io Embed Mirror

Static, unofficial mirror of the Draw.io editor for TeXlyre.

## Build and release

The official editor is sourced from [jgraph/drawio](https://github.com/jgraph/drawio), using the prebuilt static files in `src/main/webapp` at one stable release tag. The new [@drawio/react](https://github.com/jgraph/drawio-react) package is an iframe/protocol wrapper, not an editor distribution; TeXlyre already implements the protocol itself.

Use Actions → Sync Draw.io Embed with Host → Run workflow. Leave the release tag blank for the latest upstream release, or supply an explicit tag (e.g. `v32.7.10`). On main the workflow commits the generated directory, publishes Pages, and creates the versioned GitHub release if it does not already exist. Other branches and PRs build and test without publishing or modifying the checked-in assets. The CI artifact contains the release ZIP only, rather than the ZIP and an additional copy of its contents.

To repackage an already published upstream version without moving its tag, set `drawio_ref` (e.g. `v32.7.10`) and `mirror_revision` (e.g. `1`). This publishes `v32.7.10-mirror.1` with `drawio-embed-v32.7.10-mirror.1.zip` and the same tag archive layout. TeXlyre can select the new tag using its existing version setting in `scripts/download-core-assets.cjs`. Leave the revision empty for normal upstream releases. Existing tags are never rewritten.

Local build (Node 22, Git and Python 3.12):

```sh
node --test scripts/redirect.test.cjs
node scripts/build-from-upstream.cjs v32.7.10
python3 -m pip install -r scripts/requirements-test.txt
python3 -m playwright install chromium
python3 scripts/smoke-test.py
```

Generated output is staged in `dist/drawio-embed/`. The verification host source is in `host/`. No CDN scraping, browser acquisition, mixed-version downloads, or upstream minified bundle modifications are required.

## TeXlyre compatibility

The existing release contract is preserved:

- Git tag `v<VERSION>` points to a commit containing `drawio-embed/`; TeXlyre extracts this folder from GitHub's tag source archive into `public/core/drawio-embed/`.
- Attached release asset: `drawio-embed-v<VERSION>.zip`, with the same top-level `drawio-embed/` folder.
- Pages serves `drawio-embed/` at the existing URL, including `host/index.html` and both theme directories.
- `light/app.html` and `dark/app.html` accept the existing JSON embed parameters, including language. Both theme URLs navigate the existing iframe to the root editor using a relative URL, preserving query parameters and fragments. The theme index pages retain their embed defaults; direct `app.html` entry points retain caller-supplied parameters. No nested iframe or server redirects are required.
- Same-origin iframe access is necessary for TeXlyre's collaborative cursor tracking; no wrapper or iframe nesting is added. The smoke test checks init/load/export and cursor DOM selectors for both themes.
- Upstream configuration hooks are retained, with deployment-relative URLs and the previous non-caching service worker behavior. The complete static webapp is copied **once**, at the root, so lazy assets are available for both themes. Theme directories contain only `index.html`, `app.html` and `VERSION`. Server-only integrations are not provided. This removes the two redundant editor trees without deleting upstream runtime assets.

Version and provenance are recorded in `VERSION.txt`. Previously published tags remain unchanged.

## License

The upstream editor is distributed under Apache License 2.0; its license is included in each generated mirror. Upstream third-party assets retain their original notices. This is an unofficial mirror, not affiliated with or endorsed by draw.io. See the upstream repository for trademark and third-party licensing information.
