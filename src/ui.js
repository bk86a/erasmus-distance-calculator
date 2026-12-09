// UI: a Leaflet control holding the form, plus markers and line on the Webtools map.
function initCalculator(map) {
  var PHOTON = "https://gisco-services.ec.europa.eu/api/";
  var ADDR = "https://gisco-services.ec.europa.eu/addressapi/most-populated-cell/";
  var ADDR_COVER = "AT BE BG HR CY CZ DK EE FI FR DE GR HU IT LV LT LU MT NL PL PT RO SK SI ES SE CH FO IS LI NO".split(" ");
  var PHOTON_LANGS = ["en", "de", "fr", "it"];

  var lang = String(($wt.lang && $wt.lang()) || document.documentElement.lang || "en").slice(0, 2).toLowerCase();
  var T = I18N[lang] || I18N.en;
  var apiLang = PHOTON_LANGS.indexOf(lang) >= 0 ? lang : "en";

  // Country list in the page language.
  // Official names (EU Publications Office) where they differ from the browser's own names.
  var names, official = COUNTRY_NAMES[lang] || {};
  try { names = new Intl.DisplayNames([lang, "en"], { type: "region" }); } catch (e) { names = null; }
  var countries = COUNTRIES.map(function (c) {
    var n = names && names.of(c[0]);
    return { c: c, label: official[c[0]] || (n && n !== c[0] ? n : c[1]) };
  });
  var collator = new Intl.Collator(lang);
  countries.sort(function (a, b) { return collator.compare(a.label, b.label); });
  var byCode = {};
  countries.forEach(function (x) { byCode[x.c[0]] = x; });
  // Territories by parent country (the table's broader concept): searched with the parent too.
  var kidsOf = {};
  COUNTRIES.forEach(function (c) { if (c[4] && byCode[c[4]]) (kidsOf[c[4]] = kidsOf[c[4]] || []).push(c); });

  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    for (var k in attrs || {}) {
      if (k === "text") e.textContent = attrs[k]; else if (k === "cls") e.className = attrs[k]; else e.setAttribute(k, attrs[k]);
    }
    (kids || []).forEach(function (x) { if (x) e.appendChild(x); });
    return e;
  }

  // --- network ---
  function getJSON(url) {
    var ctl = window.AbortController ? new AbortController() : null;
    var t = setTimeout(function () { if (ctl) ctl.abort(); }, 10000);
    return fetch(url, ctl ? { signal: ctl.signal } : {}).then(function (r) {
      clearTimeout(t);
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }, function (e) { clearTimeout(t); throw e; });
  }

  function photonUrl(q, c, l) {
    var p = ["q=" + encodeURIComponent(q), "limit=50", "lang=" + l, "osm_tag=place", "osm_tag=" + encodeURIComponent("boundary:administrative")];
    if (c[2]) {
      p.push("bbox=" + c[2].join(","));
    } else if (c[3]) {
      p.push("lat=" + c[3][0], "lon=" + c[3][1], "location_bias_scale=0.2");
    }
    return PHOTON + "?" + p.join("&");
  }

  function titleCase(s) {
    return s.toLocaleLowerCase(lang).replace(/(^|[\s\-'’])(\S)/g, function (m, a, b) { return a + b.toLocaleUpperCase(lang); });
  }

  // Exact-name lookup in the GISCO address register (EU/EFTA only): centre of the most populated 1 km cell.
  function addrLookup(q, cc) {
    if (ADDR_COVER.indexOf(cc) < 0) return Promise.resolve(null);
    var gcc = cc === "GR" ? "EL" : cc;
    return getJSON(ADDR + "?country=" + gcc + "&city=" + encodeURIComponent(q)).then(function (j) {
      if (!j || !j.XY) return null;
      var ll = CORE.laeaToLatLon(j.XY[0], j.XY[1]);
      var name = titleCase(j.L2 || j.L1 || q);
      var ctx = j.L1 && j.L1 !== j.L2 ? titleCase(j.L1) : "";
      return { name: name, context: [ctx, T.addr].filter(Boolean).join(", "), lat: ll[0], lon: ll[1], kind: "addressapi", score: 0 };
    }, function () { return null; });
  }

  function search(q, code) {
    var vs = CORE.queryVariants(q), i = 0;
    function next() {
      return searchOne(vs[i], code).then(function (list) {
        return list.length || ++i >= vs.length ? list : next();
      });
    }
    return next();
  }

  function searchOne(q, code) {
    var c = byCode[code].c, kids = kidsOf[code] || [];
    // Territories outside the country's own box need a third call over the combined box.
    var ub = c[2] && kids.reduce(function (b, k) {
      return k[2] ? [Math.min(b[0], k[2][0]), Math.min(b[1], k[2][1]), Math.max(b[2], k[2][2]), Math.max(b[3], k[2][3])] : b;
    }, c[2]);
    var wide = ub && ub.join() !== c[2].join() ? getJSON(photonUrl(q, [code, "", ub], apiLang)).catch(function () { return null; }) : null;
    // Two calls: names in the page language for display, local names for matching what people type.
    return Promise.all([getJSON(photonUrl(q, c, apiLang)), getJSON(photonUrl(q, c, "default")).catch(function () { return null; }), wide]).then(function (rs) {
      var feats = (rs[0] && rs[0].features) || [], local = {}, seen = {};
      feats.forEach(function (f) { seen[f.properties.osm_type + f.properties.osm_id] = 1; });
      ((rs[2] && rs[2].features) || []).forEach(function (f) { if (!seen[f.properties.osm_type + f.properties.osm_id]) feats.push(f); });
      ((rs[1] && rs[1].features) || []).forEach(function (f) { local[f.properties.osm_type + f.properties.osm_id] = f.properties.name; });
      feats.forEach(function (f) {
        var alt = local[f.properties.osm_type + f.properties.osm_id];
        if (alt && alt !== f.properties.name) f.properties.altNames = [alt];
      });
      if (typeof EXTRA_PLACES !== "undefined") [c].concat(kids).forEach(function (k) { feats = feats.concat(CORE.extraFeatures(EXTRA_PLACES[k[0]], q, k[0])); });
      var list = CORE.rank(feats, q, c, kids);
      // Territory places carry the territory's name as a tag (and drop it from the context line).
      list.forEach(function (x) {
        if (x.cc === code) return;
        x.terr = byCode[x.cc].label;
        x.context = x.context.split(", ").filter(function (p) { return p !== x.terr; }).join(", ");
      });
      var nq = CORE.norm(q);
      var exact = list.some(function (x) { return CORE.norm(x.name) === nq; });
      if (exact) return list;
      return addrLookup(q, code).then(function (a) {
        // Skip it if the search already offers a place at that spot (names may differ by script).
        if (a && !list.some(function (x) { return CORE.haversine(x.lat, x.lon, a.lat, a.lon) < 5; })) {
          if (list.length) { list = list.slice(0, 7); list.push(a); } // last: exact name, but may be a small namesake
          else list = [a];
        }
        return list;
      });
    });
  }

  // --- map layers ---
  var layer = L.layerGroup().addTo(map);

  // --- form ---
  var state = { from: null, to: null };
  var ends = {};
  var result = el("div", { cls: "ecdc-result", "aria-live": "polite" });

  function endpoint(key) {
    var id = "ecdc-" + key;
    var sel = el("select", { id: id + "-cc", "aria-label": T.country }, [el("option", { value: "", text: T.selectCountry })]);
    countries.forEach(function (x) { sel.appendChild(el("option", { value: x.c[0], text: x.label })); });
    var input = el("input", { id: id + "-q", type: "text", autocomplete: "off", spellcheck: "false", placeholder: T.place, "aria-label": T.place,
      role: "combobox", "aria-autocomplete": "list", "aria-expanded": "false", "aria-controls": id + "-list", disabled: "disabled" });
    var list = el("ul", { id: id + "-list", role: "listbox", cls: "ecdc-list", hidden: "hidden" });
    var status = el("div", { cls: "ecdc-status", "aria-live": "polite" });
    var note = el("div", { cls: "ecdc-note", hidden: "hidden" });
    var box = el("fieldset", { cls: "ecdc-end" }, [
      el("legend", { text: key === "from" ? T.from : T.to }), sel, note, input, list, status
    ]);
    var e = { key: key, sel: sel, input: input, list: list, status: status, box: box, items: [], active: -1, seq: 0, timer: null };
    ends[key] = e;

    sel.addEventListener("change", function () {
      setChoice(e, null);
      input.value = "";
      closeList(e);
      status.textContent = "";
      if (sel.value) { input.removeAttribute("disabled"); input.focus(); } else input.setAttribute("disabled", "disabled");
      // Asterisked official names (Kosovo*, Palestine*): link to the Publications Office note.
      var op = COUNTRY_NOTES[sel.value];
      note.innerHTML = "";
      if (op) note.appendChild(el("a", { href: "https://op.europa.eu/" + lang + "/web/eu-vocabularies/concept/-/resource?uri=http://publications.europa.eu/resource/authority/country/" + op,
        target: "_blank", rel: "noopener", text: "* " + T.nameNote }));
      if (op) note.removeAttribute("hidden"); else note.setAttribute("hidden", "hidden");
    });
    input.addEventListener("input", function () {
      if (state[key]) setChoice(e, null);
      clearTimeout(e.timer);
      var q = input.value.trim();
      if (q.length < 2) { closeList(e); status.textContent = ""; return; }
      e.timer = setTimeout(function () { runSearch(e, q); }, 300);
    });
    input.addEventListener("keydown", function (ev) {
      if (e.list.hidden) return;
      if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
        ev.preventDefault();
        var n = e.items.length;
        e.active = ev.key === "ArrowDown" ? (e.active + 1) % n : (e.active - 1 + n) % n;
        paintActive(e);
      } else if (ev.key === "Enter") {
        ev.preventDefault();
        if (e.active >= 0) pick(e, e.items[e.active]); // only an explicitly highlighted entry
      } else if (ev.key === "Escape") {
        closeList(e);
      }
    });
    input.addEventListener("blur", function () { setTimeout(function () { closeList(e); }, 150); });
    return box;
  }

  function runSearch(e, q) {
    var my = ++e.seq;
    e.status.textContent = T.searching;
    search(q, e.sel.value).then(function (list) {
      if (my !== e.seq) return;
      e.items = list.slice(0, 8);
      e.active = -1;
      e.status.textContent = e.items.length ? "" : T.none;
      renderList(e);
    }, function () {
      if (my !== e.seq) return;
      e.status.textContent = T.error;
      closeList(e);
    });
  }

  function renderList(e) {
    e.list.innerHTML = "";
    e.items.forEach(function (it, i) {
      var li = el("li", { role: "option", id: e.list.id + "-" + i, "aria-selected": "false" }, [
        el("span", { cls: "ecdc-name", text: it.name }, it.terr ? [el("span", { cls: "ecdc-terr", text: it.terr })] : []),
        it.context ? el("span", { cls: "ecdc-ctx", text: it.context }) : null
      ]);
      li.addEventListener("mousedown", function (ev) { ev.preventDefault(); });
      li.addEventListener("click", function () { pick(e, it); });
      e.list.appendChild(li);
    });
    if (e.items.length) { e.list.removeAttribute("hidden"); e.input.setAttribute("aria-expanded", "true"); } else closeList(e);
  }

  function paintActive(e) {
    Array.prototype.forEach.call(e.list.children, function (li, i) {
      li.setAttribute("aria-selected", i === e.active ? "true" : "false");
      if (i === e.active) { li.scrollIntoView({ block: "nearest" }); e.input.setAttribute("aria-activedescendant", li.id); }
    });
  }

  function closeList(e) {
    e.list.setAttribute("hidden", "hidden");
    e.input.setAttribute("aria-expanded", "false");
    e.input.removeAttribute("aria-activedescendant");
  }

  function pick(e, it) {
    e.seq++;
    clearTimeout(e.timer);
    e.input.value = it.terr ? it.name + " (" + it.terr + ")" : it.name;
    closeList(e);
    setChoice(e, it);
  }

  function setChoice(e, it) {
    state[e.key] = it;
    e.box.classList.toggle("ecdc-done", !!it);
    update();
  }

  function fmt(n) { return new Intl.NumberFormat(lang).format(n); }

  function update() {
    layer.clearLayers();
    var pts = [];
    ["from", "to"].forEach(function (k) {
      var p = state[k];
      if (!p) return;
      pts.push([p.lat, p.lon]);
      L.circleMarker([p.lat, p.lon], { radius: 7, color: "#fff", weight: 2, fillColor: "#004494", fillOpacity: 1 }).addTo(layer);
    });
    result.innerHTML = "";
    if (state.from && state.to) {
      var a = state.from, b = state.to;
      var km = CORE.roundKm(CORE.haversine(a.lat, a.lon, b.lat, b.lon));
      var line = CORE.mapLine(a.lat, a.lon, b.lat, b.lon);
      L.polyline(line, { color: "#004494", weight: 3, dashArray: "6 6" }).addTo(layer);
      result.appendChild(el("div", { cls: "ecdc-km", "aria-label": T.distance, text: fmt(km) + " km" }));
      map.fitBounds(L.latLngBounds(line), { padding: [40, 40], maxZoom: 10 });
      var box = result.parentNode; // scroll the panel only, never the host page
      if (box) box.scrollTop = Math.max(box.scrollTop, result.offsetTop + result.offsetHeight + 50 - box.clientHeight);
    } else {
      if (pts.length) map.setView(pts[0], Math.max(map.getZoom(), 7));
    }
  }

  var Panel = L.Control.extend({
    options: { position: "topleft" },
    onAdd: function () {
      var root = el("div", { cls: "ecdc", lang: lang }, [endpoint("from"), endpoint("to"), result]);
      var fit = function () { var z = map.getSize(); root.style.maxHeight = Math.max(200, z.y - 20) + "px"; root.style.maxWidth = Math.max(240, z.x - 80) + "px"; };
      map.on("resize", fit); setTimeout(fit, 0);
      L.DomEvent.disableClickPropagation(root);
      L.DomEvent.disableScrollPropagation(root);
      return root;
    }
  });
  map.addControl(new Panel());
  update();
}
