// Pure logic: no DOM, no network. Testable in Node.
var CORE = (function () {
  var R_KM = 6371.0088; // mean Earth radius, same as the current Webtools calculator

  function haversine(lat1, lon1, lat2, lon2) {
    var r = Math.PI / 180;
    var dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(a)));
  }

  // Distance shown rounded to the nearest whole km (half up).
  function roundKm(km) { return Math.floor(km + 0.5); }

  function norm(s) {
    return (s || "").toString().normalize("NFD").replace(/[̀-ͯ]/g, "")
      .replace(/ß/g, "ss").replace(/[łŁ]/g, "l").replace(/[øØ]/g, "o").replace(/[đĐ]/g, "d")
      .replace(/[æÆ]/g, "ae").replace(/[œŒ]/g, "oe").replace(/[ıİ]/g, "i")
      .toLowerCase().replace(/[‐-―'’‘ʻʼ`\-.,()\/]/g, " ").replace(/\s+/g, " ").trim();
  }

  var TYPE_WEIGHT = {
    "place:city": 30, "place:town": 26, "place:municipality": 24, "place:village": 16,
    "boundary:administrative": 12, "place:borough": 10, "place:suburb": 10, "place:quarter": 6,
    "place:hamlet": 6, "place:island": 6, "place:archipelago": 4, "place:neighbourhood": 3
  };
  // Never offered: not a settlement, or too vague to pin a distance on.
  var EXCLUDE = { "place:country": 1, "place:state": 1, "place:region": 1, "place:province": 1,
    "place:county": 1, "place:district": 1, "place:continent": 1, "place:sea": 1, "place:ocean": 1,
    "place:isolated_dwelling": 1, "place:farm": 1, "place:plot": 1, "place:house": 1,
    "place:city_block": 1, "place:square": 1, "place:islet": 1, "place:locality": 1 };

  // GISCO's geocoder uses Eurostat codes (EL, UK) and files some territories under their
  // parent country. Synonyms are accepted anywhere; parent codes only inside the territory's bbox.
  var SYNONYMS = { GR: ["EL"], GB: ["UK"], XK: ["RS"] };
  var PARENT = { AW: "NL", CW: "NL", SX: "NL", BQ: "NL", IC: "ES", CQ: "GG", TW: "CN",
    PF: "FR", NC: "FR", WF: "FR", PM: "FR", BL: "FR", MF: "FR", GF: "FR", RE: "FR", GP: "FR", MQ: "FR", YT: "FR",
    GL: "DK", FO: "DK", AX: "FI", SJ: "NO", GI: "UK", IM: "UK", JE: "UK", GG: "UK", BM: "UK", KY: "UK",
    VG: "UK", TC: "UK", MS: "UK", AI: "UK", FK: "UK", SH: "UK", PN: "UK",
    PR: "US", GU: "US", VI: "US", AS: "US", MP: "US", HK: "CN", MO: "CN" };

  function countryOk(pc, cc, lon, lat, bb) {
    if (!pc) return inBbox(lon, lat, bb);
    if (pc === cc || (SYNONYMS[cc] || []).indexOf(pc) >= 0) return true;
    return PARENT[cc] === pc && inBbox(lon, lat, bb);
  }

  function inBbox(lon, lat, bb) { return !!bb && lon >= bb[0] && lon <= bb[2] && lat >= bb[1] && lat <= bb[3]; }

  // features: Photon GeoJSON features, in API order. country: [iso2, name, bbox, centre?].
  // kids: territories of that country (same format), also accepted; checked first so a place
  // GISCO files under the parent but inside a territory is attributed to the territory.
  // Returns ranked, de-duplicated candidates: {name, context, lat, lon, kind, score, cc}.
  function rank(features, query, country, kids) {
    var cc = country[0], bb = country[2];
    var q = norm(query), qc = q.replace(/ /g, "");
    var out = [];
    features.forEach(function (f, i) {
      var p = f.properties || {}, c = f.geometry && f.geometry.coordinates;
      if (!c || !p.name) return;
      var tag = p.osm_key + ":" + p.osm_value;
      // City-states mapped as a province or state (Tokyo) are kept when GISCO types them as a city.
      if (EXCLUDE[tag] && !(p.type === "city" && /^place:(state|province|region)$/.test(tag))) return;
      if (p.osm_key !== "place" && tag !== "boundary:administrative") return;
      var pc = (p.countrycode || "").toUpperCase();
      var where = null;
      (kids || []).some(function (k) { return countryOk(pc, k[0], c[0], c[1], k[2]) && (where = k[0]); });
      if (!where && countryOk(pc, cc, c[0], c[1], bb)) where = cc;
      if (!where) return;
      // Match on the displayed name and on alternative names (local-language name), best wins.
      // Show whichever name the user's typing matched (e.g. Πάτρα rather than Patras).
      var m = 0, shown = p.name;
      [p.name].concat(p.altNames || []).forEach(function (nm) {
        var n = norm(nm);
        var v = n === q || n.replace(/ /g, "") === qc ? 100 : n.indexOf(q) === 0 ? 15 : (" " + n + " ").indexOf(" " + q + " ") >= 0 ? 10 : 0;
        if (v > m) { m = v; shown = nm; }
      });
      // API order carries Photon's own relevance (all name variants, importance).
      var score = m + (TYPE_WEIGHT[tag] || 2) + Math.max(0, 20 - i / 2.5);
      // Places in the selected country come before its territories when the names match equally well.
      if (where !== cc) score -= 30;
      var ctx = [p.county, p.state].filter(function (x, k, a) { return x && x !== p.name && x !== shown && a.indexOf(x) === k; });
      out.push({ name: shown, context: ctx.join(", "), lat: c[1], lon: c[0], kind: tag, score: score, cc: where });
    });
    out.sort(function (a, b) { return b.score - a.score; });
    return dedupe(out);
  }

  // Local places (extra.js) for territories missing from the GISCO geocoder, as Photon-like
  // features. Only names matching the query are returned; rank() scores and dedupes them with
  // the GISCO results, which come first in API order and so win on duplicates.
  function extraFeatures(list, query, cc) {
    var q = norm(query), qc = q.replace(/ /g, "");
    if (!list || !q) return [];
    return list.filter(function (r) {
      return [r[0]].concat(r[4] || []).some(function (nm) {
        var n = norm(nm);
        return n.indexOf(q) === 0 || (" " + n + " ").indexOf(" " + q + " ") >= 0 || n.replace(/ /g, "") === qc;
      });
    }).map(function (r) {
      return { geometry: { coordinates: [r[2], r[1]] },
        properties: { name: r[0], altNames: r[4], osm_key: "place", osm_value: r[3], countrycode: cc } };
    });
  }

  // Same name within 15 km = same place for distance purposes (city node vs its boundary, OSM duplicates).
  function dedupe(list) {
    var kept = [];
    list.forEach(function (c) {
      var n = norm(c.name);
      // An admin area's centroid can sit well away from the town it is named after (e.g. Porto district).
      var r = c.kind === "boundary:administrative" ? 50 : 15;
      var dup = kept.some(function (k) { return norm(k.name) === n && haversine(k.lat, k.lon, c.lat, c.lon) < r; });
      if (!dup) kept.push(c);
    });
    return kept;
  }

  // EPSG:3035 (ETRS89-LAEA) -> WGS84 lat/lon, ellipsoidal inverse (EPSG guidance note 7-2).
  function laeaToLatLon(E, N) {
    var a = 6378137, e2 = 0.0066943800229, e = Math.sqrt(e2);
    var d2r = Math.PI / 180, lat0 = 52 * d2r, lon0 = 10 * d2r, FE = 4321000, FN = 3210000;
    function q(phi) { var s = Math.sin(phi); return (1 - e2) * (s / (1 - e2 * s * s) - (1 / (2 * e)) * Math.log((1 - e * s) / (1 + e * s))); }
    var qP = q(Math.PI / 2), b0 = Math.asin(q(lat0) / qP), Rq = a * Math.sqrt(qP / 2);
    var D = a * (Math.cos(lat0) / Math.sqrt(1 - e2 * Math.sin(lat0) * Math.sin(lat0))) / (Rq * Math.cos(b0));
    var x = E - FE, y = N - FN;
    var rho = Math.sqrt((x / D) * (x / D) + (D * y) * (D * y));
    if (rho === 0) return [lat0 / d2r, lon0 / d2r];
    var C = 2 * Math.asin(rho / (2 * Rq));
    var b = Math.asin(Math.cos(C) * Math.sin(b0) + (D * y * Math.sin(C) * Math.cos(b0)) / rho);
    var lon = lon0 + Math.atan2(x * Math.sin(C), D * rho * Math.cos(b0) * Math.cos(C) - D * D * y * Math.sin(b0) * Math.sin(C));
    var e4 = e2 * e2, e6 = e4 * e2;
    var lat = b + (e2 / 3 + 31 * e4 / 180 + 517 * e6 / 5040) * Math.sin(2 * b) +
      (23 * e4 / 360 + 251 * e6 / 3780) * Math.sin(4 * b) + (761 * e6 / 45360) * Math.sin(6 * b);
    return [lat / d2r, lon / d2r];
  }

  // End points of the line drawn on the map: a straight line on screen (the distance itself is the
  // great-circle one). The second point is shifted by 360 degrees when that is the shorter way round,
  // so a line across the antimeridian (e.g. New Zealand - Samoa) does not span the whole map.
  function mapLine(lat1, lon1, lat2, lon2) {
    while (lon2 - lon1 > 180) lon2 -= 360;
    while (lon2 - lon1 < -180) lon2 += 360;
    return [[lat1, lon1], [lat2, lon2]];
  }

  // Simpler forms of what was typed, tried in order when nothing is found:
  // "Genève 4" -> "Genève", "Cedillo del Condado, Toledo" -> "Cedillo del Condado", "Sula kommune" -> "Sula".
  function queryVariants(q) {
    var v = [q.trim()];
    var a = q.replace(/\s+\d+\s*$/, "").trim(); v.push(a);
    v.push(a.split(/[,\/(]/)[0].trim());
    v.push(v[2].replace(/\s+(kommune|kommun|municipality|gmina|comune|commune|gemeinde|općina|obec|county|co(\.\s*|\s+)\w+)$/i, "").trim());
    return v.filter(function (x, i) { return x.length >= 2 && v.indexOf(x) === i; });
  }

  return { queryVariants: queryVariants, haversine: haversine, roundKm: roundKm, norm: norm,
    rank: rank, dedupe: dedupe, extraFeatures: extraFeatures, laeaToLatLon: laeaToLatLon, mapLine: mapLine, inBbox: inBbox };
})();
if (typeof module !== "undefined") module.exports = CORE;
