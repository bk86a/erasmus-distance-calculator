#!/usr/bin/env node
// Write src/countries.js from the EU Publications Office country table. Node 18+, no dependencies.
// Entries: current concepts with an ISO 3166-1 code, plus Kosovo* (XKX -> XK), without "European Union".
// Names: the table's official names, kept only where they differ from the browser's own (Intl.DisplayNames).
// Parent: the table's broader concept (e.g. Aruba -> Netherlands), used to search territories with their country.
// Bounding boxes: GISCO country outlines 2024 (1:1M and 1:20M combined, plus a 0.2 degree margin), NUTS 2024 where a territory is part of
// its country's outline, and a few set by hand (HAND below).
// Then run: node build.js
const fs = require("fs"), path = require("path");

const OP = "https://publications.europa.eu/resource/authority/country";  // fetched over https
const URI = "http://publications.europa.eu/resource/authority/country"; // concept URIs in the data
const GISCO = "https://gisco-services.ec.europa.eu/distribution/v2";
const CNTR = [GISCO + "/countries/geojson/CNTR_RG_01M_2024_4326.geojson", GISCO + "/countries/geojson/CNTR_RG_20M_2024_4326.geojson"];
const NUTS = GISCO + "/nuts/geojson/NUTS_RG_01M_2024_4326_LEVL_2.geojson";
const LANGS = "en bg cs da de el es et fi fr ga hr hu it lt lv mt nl pl pt ro sk sl sv".split(" ");
const GISCO_ID = { GR: "EL", GB: "UK" };                 // Eurostat codes in GISCO files
const FROM_NUTS = { GP: "FRY1", MQ: "FRY2", GF: "FRY3", RE: "FRY4", YT: "FRY5", IC: "ES70", AX: "FI20" };
const HAND = {                                            // [w, s, e, n]
  GP: [-61.81, 15.83, -61.0, 16.52],                      // Guadeloupe without Saint-Martin/Saint-Barthélemy (in NUTS FRY1)
  MF: [-63.15, 18.04, -62.97, 18.13],                     // Saint-Martin (OSM)
  IO: [71.19, -7.49, 72.55, -5.19],                       // British Indian Ocean Territory (OSM)
  TW: [119.3, 21.85, 122.1, 25.35],                       // Taiwan and Penghu; Kinmen/Matsu lie off the mainland coast
  CQ: [-2.4, 49.4, -2.33, 49.45],                         // Sark
  XK: [20.0, 41.8, 21.85, 43.3],                          // Kosovo* (not a separate outline in GISCO)
};
// Spanning the antimeridian (or nearly the whole globe): no box, search biased to this centre [lat, lon].
const CENTRE = { AQ: [-76.05, 0.0], UM: [19.28, 166.65], FJ: [-17.8, 178.0], KI: [1.87, -157.4], NZ: [-41.3, 174.8], RU: [55.75, 37.6], US: [39.5, -98.35] };
const UA = { "User-Agent": "erasmus-distance-calculator/1.0", Accept: "application/rdf+xml" };
const root = __dirname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, json) {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const r = await fetch(url, { headers: UA });
      if (!r.ok) throw new Error("HTTP " + r.status);
      return json ? await r.json() : await r.text();
    } catch (e) { console.log("retry", url, e.message); await sleep(5000); }
  }
  throw new Error("download failed: " + url);
}

// One concept's own description block in an RDF/XML record.
function block(xml, id) {
  const re = new RegExp('<rdf:Description rdf:about="' + URI + "/" + id + '">([\\s\\S]*?)</rdf:Description>', "g");
  return [...xml.matchAll(re)].map((m) => m[1]).join("\n");
}
const all = (s, re) => [...s.matchAll(re)].map((m) => m[1]);

function bbox(geom) {
  const polys = geom.type === "MultiPolygon" ? geom.coordinates : [geom.coordinates];
  let w = 180, s = 90, e = -180, n = -90;
  for (const p of polys) for (const [x, y] of p[0]) { w = Math.min(w, x); s = Math.min(s, y); e = Math.max(e, x); n = Math.max(n, y); }
  return [w, s, e, n].map((v) => Math.round(v * 100) / 100);
}
const union = (a, b) => (a && b ? [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])] : a || b);

(async () => {
  console.log("country table ...");
  const ids = [...new Set(all(await get(OP), new RegExp(URI.replace(/[.]/g, "\\.") + '/([A-Z0-9_]+)"', "g")))].sort();
  const recs = {};
  for (let i = 0; i < ids.length; i += 8) {
    await Promise.all(ids.slice(i, i + 8).map(async (id) => {
      const b = block(await get(OP + "/" + id), id);
      const labels = {};
      for (const [, l, v] of b.matchAll(/<skos:prefLabel xml:lang="([a-z]{2})">([^<]*)</g)) labels[l] = v;
      recs[id] = {
        iso2: (all(b, /ISO_3166_1_ALPHA_2">([^<]*)</g)[0]) || (id === "XKX" ? "XK" : null),
        labels, broader: all(b, /<skos:broader rdf:resource="[^"]*\/([A-Z0-9_]+)"/g),
        current: all(b, /deprecated>([^<]*)</g)[0] === "false" && all(b, /concept-status\/([A-Z_]+)"/g).includes("CURRENT"),
      };
    }));
  }
  const cur = Object.entries(recs).filter(([, r]) => r.current && r.iso2 && r.iso2 !== "EU");
  const iso2Of = Object.fromEntries(cur.map(([id, r]) => [id, r.iso2]));
  console.log(ids.length, "concepts,", cur.length, "kept");
  if (cur.length < 200) throw new Error("only " + cur.length + " current entries: table format changed? src/countries.js left as it was");

  console.log("GISCO outlines ...");
  const cntr = {};
  for (const u of CNTR) for (const f of (await get(u, true)).features) cntr[f.properties.CNTR_ID] = union(cntr[f.properties.CNTR_ID], bbox(f.geometry));
  // 0.2 degree margin (about 20 km) so coastal and border places are not cut off.
  for (const k in cntr) cntr[k] = cntr[k].map((v, i) => Math.round((v + (i < 2 ? -0.2 : 0.2)) * 100) / 100);
  const nuts = {};
  for (const f of (await get(NUTS, true)).features) nuts[f.properties.NUTS_ID] = bbox(f.geometry);

  const rows = [], names = {}, notes = {};
  for (const l of LANGS) names[l] = {};
  for (const [id, r] of cur.sort((a, b) => (a[1].iso2 < b[1].iso2 ? -1 : 1))) {
    const c = r.iso2, en = r.labels.en;
    let box = HAND[c] || (FROM_NUTS[c] && nuts[FROM_NUTS[c]]) || cntr[GISCO_ID[c] || c] || null;
    if (CENTRE[c] || (box && box[2] - box[0] >= 180)) box = null;
    if (!box && !CENTRE[c]) throw new Error("no bounding box or centre for " + c + " (" + en + "): add one to HAND or CENTRE");
    const parent = r.broader.map((b) => iso2Of[b]).find(Boolean);
    const row = [c, en, box];
    if (!box) row.push(CENTRE[c]);
    if (parent) { while (row.length < 4) row.push(null); row.push(parent); }
    rows.push(row);
    for (const l of LANGS) {
      const op = r.labels[l] || en;
      let icu; try { icu = new Intl.DisplayNames([l], { type: "region" }).of(c); } catch (e) {}
      if (icu !== op) names[l][c] = op;
    }
    if (/\*$/.test(en)) notes[c] = id;
  }

  const js = "// Generated by country-list.js from the EU Publications Office country table:\n"
    + "// https://op.europa.eu/en/web/eu-vocabularies/dataset/-/resource?uri=http://publications.europa.eu/resource/authority/country\n"
    + "// [iso2, English name, bbox [w,s,e,n] | null, centre [lat,lon] when no bbox, parent iso2 (the table's broader concept)]\n"
    + "var COUNTRIES = " + JSON.stringify(rows) + ";\n"
    + "// Official names per EU language where they differ from the browser's own names (Intl.DisplayNames, CLDR).\n"
    + "var COUNTRY_NAMES = " + JSON.stringify(names) + ";\n"
    + "// Names the Publications Office marks with an asterisk; the note explaining it is on the linked concept page.\n"
    + "var COUNTRY_NOTES = " + JSON.stringify(notes) + ";\n";
  fs.writeFileSync(path.join(root, "src", "countries.js"), js);
  console.log("src/countries.js", Buffer.byteLength(js), "bytes");
})().catch((e) => { console.error(e.message); process.exit(1); });
