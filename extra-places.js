#!/usr/bin/env node
// Write src/extra.js: OSM places for territories missing from the GISCO geocoder. Node 18+, no dependencies.
// Places come from OpenStreetMap (Overpass API, by bounding box) and are assigned to a territory
// with GISCO's own country polygons. Data (c) OpenStreetMap contributors, ODbL.
// Re-run to refresh; delete the list (and this script) once GISCO covers these territories.
const fs = require("fs"), path = require("path");

const CODES = ["AW", "CW", "SX", "BQ", "AI", "BL", "PM", "PF", "NC", "WF", "PR", "VI", "GU", "KY", "SJ", "HK", "MO", "CX", "NF"];
const PLACES = "city|town|village|hamlet|suburb|quarter"; // neighbourhoods: mostly housing estates
const OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.openstreetmap.fr/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter"];
const MAX_ALL = 800; // above this many places, keep only cities, towns and villages (e.g. Puerto Rico's 3,000 hamlets)
const POLYGONS = "https://gisco-services.ec.europa.eu/distribution/v2/countries/geojson/CNTR_RG_01M_2024_4326.geojson";
const ALT_KEYS = ["name:en", "name:fr", "name:nl", "name:pap", "alt_name", "official_name", "old_name"];
const UA = { "User-Agent": "erasmus-distance-calculator/1.0" };
const root = __dirname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(urls, body) {
  urls = [].concat(urls);
  for (let attempt = 0; attempt < 6; attempt++) {
    const u = urls[attempt % urls.length];
    try {
      const r = await fetch(u, body ? { method: "POST", headers: { ...UA, "Content-Type": "application/x-www-form-urlencoded" }, body } : { headers: UA });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await r.json();
    } catch (e) { console.log("retry", u, e.message); await sleep(15000); }
  }
  throw new Error("download failed: " + urls.join(", "));
}

function inRing(lon, lat, r) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [x1, y1] = r[j], [x2, y2] = r[i];
    if ((y1 > lat) !== (y2 > lat) && lon < ((x2 - x1) * (lat - y1)) / (y2 - y1) + x1) c = !c;
  }
  return c;
}
const inside = (lon, lat, poly) => inRing(lon, lat, poly[0]) && !poly.slice(1).some((h) => inRing(lon, lat, h));

function km(lat1, lon1, lat2, lon2) {
  const p = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * p) / 2) ** 2 + Math.cos(lat1 * p) * Math.cos(lat2 * p) * Math.sin(((lon2 - lon1) * p) / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.sqrt(a));
}

(async () => {
  // Bounding boxes from countries.js: [iso2, name, [w, s, e, n], ...]
  const bbox = {};
  for (const m of fs.readFileSync(path.join(root, "src", "countries.js"), "utf8")
    .matchAll(/\["([A-Z]{2})","[^"]*",\[([-\d.]+),([-\d.]+),([-\d.]+),([-\d.]+)\]/g)) bbox[m[1]] = m.slice(2, 6).map(Number);

  console.log("country polygons ...");
  const shapes = []; // [cc, polygon, [w, s, e, n]]
  for (const f of (await get(POLYGONS)).features) {
    const g = f.geometry, polys = g.type === "MultiPolygon" ? g.coordinates : [g.coordinates];
    for (const poly of polys) {
      const xs = poly[0].map((p) => p[0]), ys = poly[0].map((p) => p[1]);
      shapes.push([f.properties.CNTR_ID, poly, [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]]);
    }
  }
  function countryOf(lat, lon) {
    for (const [cc, poly, [w, s, e, n]] of shapes) if (w <= lon && lon <= e && s <= lat && lat <= n && inside(lon, lat, poly)) return cc;
    // On the coast or a tiny islet outside the 1:1M outline: nearest outline vertex within 3 km.
    let best = null, d = 3;
    for (const [cc, poly, [w, s, e, n]] of shapes) {
      if (w - 0.05 <= lon && lon <= e + 0.05 && s - 0.05 <= lat && lat <= n + 0.05)
        for (const [x, y] of poly[0]) { const k = km(lat, lon, y, x); if (k < d) { best = cc; d = k; } }
    }
    return best;
  }

  const out = {};
  for (const cc of CODES) {
    const [w, s, e, n] = bbox[cc];
    const q = `[out:json][timeout:100];node(${s},${w},${n},${e})[place~"^(${PLACES})$"][name];out;`;
    const els = (await get(OVERPASS, new URLSearchParams({ data: q }).toString())).elements;
    const seen = new Set(), rows = [];
    for (const el of els) {
      const t = el.tags, lat = el.lat, lon = el.lon;
      if (countryOf(lat, lon) !== cc) continue;
      const key = [t.name, lat.toFixed(2), lon.toFixed(2)].join("|");
      if (seen.has(key)) continue;
      seen.add(key);
      const alt = [...new Set(ALT_KEYS.map((k) => t[k]).filter((v) => v && v !== t.name))].sort();
      const row = [t.name, +lat.toFixed(5), +lon.toFixed(5), t.place];
      rows.push(alt.length ? row.concat([alt]) : row);
    }
    rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    out[cc] = rows.length > MAX_ALL ? rows.filter((r) => /^(city|town|village)$/.test(r[3])) : rows;
    console.log(cc, els.length, "in bbox,", out[cc].length, "kept");
    await sleep(3000);
  }

  const js = "// Places missing from the GISCO geocoder, from OpenStreetMap: (c) OpenStreetMap contributors, ODbL.\n"
    + "// Generated by extra-places.js. Merged with GISCO results; GISCO wins on duplicates.\n"
    + "// [name, lat, lon, place, altNames?]\nvar EXTRA_PLACES = " + JSON.stringify(out) + ";\n";
  fs.writeFileSync(path.join(root, "src", "extra.js"), js);
  console.log("src/extra.js", Buffer.byteLength(js), "bytes");
})().catch((e) => { console.error(e.message); process.exit(1); });
