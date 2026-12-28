# KStudio Labs: the browser model lab

A static site, no framework, no bundler. One tab per job, every model in the manifest, each downloading on first use and cached in the browser.

## Jobs

Background removal, hair matting, upscale, face crop, colour, cleanup, vectorize, OCR. Every row states what it needs: open, non-commercial, gated, paid, or too heavy for this machine, with the reason and, where gated, the permission request drafted.

## Run it

    python3 -m http.server 8123 --directory .

Open http://127.0.0.1:8123/. Model files are fetched from Hugging Face on first use and cached with the Cache API.

## Checks

    npx oxlint@latest assets functions scripts
    npx oxfmt@latest --check assets functions scripts
    node scripts/check-licences.mjs

The licence check fails when a manifest row has no licence name, no licence link, no NOTICE line, or a missing licence text. NOTICE.md is generated from the manifest by scripts/build-notice.mjs, so the two cannot drift.

## Layout

- index.html, 404.html, _redirects
- assets/app.js, assets/styles.css, assets/engines/*.js
- licences/*.txt: the licence texts shipped with the build
- scripts/: NOTICE generator and licence check
- functions/_middleware.js: returns 404 for retired paths
