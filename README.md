# Erasmus+ distance calculator

A Europa Webtools map widget that shows the distance in km between two places, for Erasmus+
beneficiaries. Static HTML/CSS/JS, no backend: place search uses the GISCO geocoder (Eurostat), the
map is the Webtools map service (Leaflet).

For each end the user picks a country, then a place from the suggestions. The result is the
great-circle distance rounded to the nearest km (half up), shown with both points and a straight
line on the map. How it differs from the official calculator: [COMPARISON.md](COMPARISON.md).

## Run locally

Webtools only loads on europa.eu domains and on `localhost`, so serve the folder over HTTP
(opening `dev.html` from disk does not work):

```
npx http-server -p 8765        # or any static server
```

Then open http://localhost:8765/dev.html (`?lang=fr` etc. for another language).

## Deploy

Only `dist/` is needed: publish `uec.json`, `custom.js` and `calc.css` as a Webtools wcloud widget.
`uec.json` loads the map service and the two files; `custom.js` renders the map and the form.

## Build

Node.js 18+, no dependencies.

```
node build.js            # src/*.js -> dist/custom.js; copies calc.css; writes uec.json
```

## Code

- `src/core.js` - result ranking, distance, map line (no DOM)
- `src/ui.js` - form, search requests, map layers
- `src/i18n.js` - UI strings in 24 EU languages (EN is the source; the others need review)
- `src/countries.js` - country list (generated, see Data)
- `src/extra.js` - places for territories missing from GISCO (generated, see Data)
- `src/calc.css` - styles
- `dev.html` - local test page

## Data

**Countries.** `src/countries.js` follows the EU Publications Office country table: current entries
with an ISO code, plus Kosovo* (XK), without "European Union". The table's official names are used
where they differ from the browser's own (`Intl.DisplayNames`); Kosovo* and Palestine* get a link to
the Publications Office page that explains the asterisk. Territories the table places under a
country (Aruba under the Netherlands, Guadeloupe under France, ...) are listed on their own and are
also searched with their country, ranked after its own places and tagged with the territory's name.
Regenerate: `node country-list.js && node build.js`.

**Missing territories.** GISCO's geocoder has no towns for Aruba, Curaçao, Sint Maarten,
Bonaire/Sint Eustatius/Saba, Anguilla, Saint-Barthélemy, Saint-Pierre-et-Miquelon, French Polynesia,
New Caledonia, Wallis and Futuna, Puerto Rico, US Virgin Islands, Guam, Cayman Islands, Svalbard,
Hong Kong, Macao, Christmas Island and Norfolk Island (checked 2026-12-09). `src/extra.js` holds about
1,580 of their places from OpenStreetMap, merged with the GISCO results; GISCO wins on duplicates, so
once GISCO adds them the list can be deleted (`extra.js`, `extra-places.js` and its entry in
`build.js`). Regenerate: `node extra-places.js && node build.js` (public Overpass API).
Place data (c) OpenStreetMap contributors, ODbL.

## Known issue

GISCO's cache can store a search response without its CORS header (when a non-browser client made
the same request first) and serve it to browsers for a while (seen: over 40 minutes); that search then fails in
the browser with "The place search is not available at the moment".
