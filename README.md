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

The profile, passwords included, is stored unencrypted in `chrome.storage.local`.

## Files
- `content/fill.js`: field detection and filling. Set `DEBUG = true` for logs.
- `panel.html`, `panel.js`: side panel.
- `background.js`: opens the panel, serves the JSON data.
- `data/site_mappings.json`: per-site selectors.
- `data/sites_catalog.json`: sites for the opener.
