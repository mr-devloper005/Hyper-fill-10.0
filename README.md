# HyperFill

Chrome side-panel extension (Manifest V3) that fills signup and listing forms from a saved profile and opens submission sites in bulk.

## Install
1. Open `chrome://extensions` and turn on Developer mode.
2. Click **Load unpacked** and select this folder.

## Use
- **Choose File:** import `.xlsx` or `.csv`. With several rows, pick one from the dropdown.
- **Autofill ON:** fills every page you open, passwords included. Text you typed is kept.
- **Hard Fill:** fills the current tab and replaces existing values.
- **Sites Opener:** filter the catalog and open up to 50 sites at once.
- **Monthly Sites:** pick a month, filter by task, DA or spam score, and open up to 50 sites.
- **Auto Run:** tick the permission box, filter mapped sites, pick a batch (10/20/30) and how many tabs at once (max 10). HyperFill opens and fills each site; you press Submit. A CAPTCHA shows a notification and a red badge. Closing a tab or pressing Done opens the next site.
- **Indexing:** IndexNow for sites you own (Bing, Yandex, Naver, Seznam, Yep; not Google), a downloadable backlinks hub page with sitemap, and Google `site:` checks opened 10 at a time.

The profile, passwords included, is stored unencrypted in `chrome.storage.local`.

## Files
- `content/fill.js`: field detection and filling. Set `DEBUG = true` for logs.
- `panel.html`, `panel.js`: side panel.
- `background.js`: opens the panel, serves the JSON data.
- `data/site_mappings.json`: per-site selectors.
- `data/sites_catalog.json`: sites for the opener.
- `data/monthly_sites.json`: month-wise sites for the Monthly Sites tab.
