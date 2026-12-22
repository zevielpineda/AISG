# Find your representatives

A map of US states and congressional districts. Enter a ZIP code, or click a state and then a district, to see who represents you and write to them about AI.

## Run it

Double-click `index.html`. There is nothing to install. To put it online, upload the folder to any static host (GitHub Pages, Netlify).

## Write the AI letter

Edit `js/letter-template.js`: replace the subject and body, then set `ready: true`. Until then the app shows placeholder text and won't copy it.

## How sending works

Members of Congress don't publish email addresses (the member dataset this app uses has none). They take messages through a form on their own website, and most forms ask for a name and home address. So the app prepares a letter for each person ticked, copies it, and opens that member's form. The visitor pastes and submits it. The email address they type stays in the page.

Fully automatic sending needs a server and a delivery vendor approved by the House and Senate, and visitors would have to enter their name and address too.

## Files

| Path | What it does |
| --- | --- |
| `js/letter-template.js` | The letter |
| `js/lookup.js` | ZIP lookup, who holds each seat, letter text |
| `js/map.js` | Drawing and zooming the map |
| `js/app.js` | Search box, results panel, email steps |
| `data/` | Generated data. Don't edit by hand |
| `scripts/build_data.py` | Rebuilds `data/` from the sources below |
| `tests/` | Run with `npm test` (needs Node, no install step) |

## Data

- **Boundaries:** US Census Bureau, 119th Congress (2025 cartographic files) and 120th Congress (2026 TIGER/Line).
- **ZIP codes:** Census ZIP-to-district and ZIP-to-block tables, plus the 120th Congress block file.
- **Members:** [unitedstates/congress-legislators](https://github.com/unitedstates/congress-legislators), refreshed each time the page loads, with a bundled copy from December 2026 as backup.

## Limits

- **January 3, 2027:** the app switches to the new district lines at noon Eastern. New members appear once the member dataset lists them. Until then the page says the House list hasn't loaded.
- **Split ZIP codes:** some cover several districts, so the app asks which one. Overlaps under 0.1% of a ZIP's land are left out.
- **PO box ZIP codes** have no area and aren't found.
- **Territories** other than the 50 states and DC work by ZIP or the state list but aren't drawn on the map.
- **Contact links** were checked in December 2026. New members without a website get the official House or Senate directory.
