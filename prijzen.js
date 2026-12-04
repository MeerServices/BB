/* BB — Dagprijzen: stroom, gas, water, benzine, diesel en LPG in Nederland.
 * Overgenomen uit de VVE fenaco-app (kaart Prijzen). Bronnen, allemaal openbaar en zonder sleutel:
 * - EnergyZero: dynamische stroomprijs per uur en gasprijs per dag (all-in, incl. energiebelasting en btw)
 * - CBS open data 80416ned: gemiddelde pompprijzen per dag (Euro95, diesel, LPG)
 * - Evides: drinkwatertarief per jaar (vaste tabel hieronder; water heeft geen dagprijs)
 * Niets wordt opgeslagen; de prijzen worden opnieuw opgehaald als ze ouder zijn dan 15 minuten. */
(() => {
  "use strict";
  const I = window.I18N, t = I.t, L = I.locale;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fmt = (d) => (x) => new Intl.NumberFormat(L, { style: "currency", currency: "EUR", minimumFractionDigits: d, maximumFractionDigits: d }).format(x);
  const c2 = fmt(2), c3 = fmt(3);
  const ymd = (d) => `${String(d.getDate()).padStart(2, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}-${d.getFullYear()}`;
  const dayOff = (o) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + o); return d; };
  const dl = (x) => x.t.toLocaleDateString(L, { weekday: "short", day: "numeric", month: "short" });
  const hr = (x) => String(x.t.getHours()).padStart(2, "0") + ":00";
  const stats = (v) => ({ avg: v.reduce((a, x) => a + x.p, 0) / v.length, lo: v.reduce((a, x) => (x.p < a.p ? x : a)), hi: v.reduce((a, x) => (x.p > a.p ? x : a)) });

  // Evides: [jaar, prijs per m³ incl. 9% btw, vastrecht per jaar]
  const WATER = [[2023, 1.07, 78.65], [2024, 1.17, 92.98], [2025, 1.405, 107.18], [2026, 1.32, 101.05], [2027, 1.428, 108.92]];

  // ---------- ophalen ----------
  const EZ = "https://public.api.energyzero.nl/public/v1/prices";
  let SP = {}, GAS = null, FUEL = null, busy = {}, stamp = 0;
  const once = (key, fn) => { if (busy[key]) return; busy[key] = true; fn().finally(() => { delete busy[key]; refresh(); }); };

  function stroomLoad(off) {
    const k = ymd(dayOff(off)); if (SP[k]) return;
    once("sp" + k, () => fetch(`${EZ}?date=${k}&interval=INTERVAL_HOUR&energyType=ENERGY_TYPE_ELECTRICITY`)
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((j) => { const rows = (j.all_in_with_vat || []).map((x) => ({ t: new Date(x.start), p: +x.price.value })).filter((x) => ymd(x.t) === k); SP[k] = rows.length ? rows : "leeg"; })
      .catch(() => { SP[k] = "fout"; }));
  }
  function gasLoad() {
    if (GAS) return;
    once("gas", () => Promise.all([1, 0, -2, -4, -6, -8, -10, -12, -14].map((o) =>
      fetch(`${EZ}?date=${ymd(dayOff(o))}&interval=INTERVAL_DAY&energyType=ENERGY_TYPE_GAS`).then((r) => (r.ok ? r.json() : {})).catch(() => ({}))))
      .then((js) => {
        const m = {}; js.forEach((j) => (j.all_in_with_vat || []).forEach((x) => { m[x.start] = +x.price.value; }));
        const rows = Object.entries(m).map(([k, p]) => ({ t: new Date(k), p })).sort((a, b) => a.t - b.t).slice(-15);
        GAS = rows.length ? rows : "fout";
      }));
  }
  function fuelLoad() {
    if (FUEL) return;
    const d = new Date(); d.setDate(d.getDate() - 45);
    const f = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
    once("fuel", () => fetch(`https://opendata.cbs.nl/ODataApi/odata/80416ned/TypedDataSet?$filter=Perioden%20ge%20'${f}'`)
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((j) => {
        const rows = (j.value || []).map((x) => ({ t: new Date(+x.Perioden.slice(0, 4), +x.Perioden.slice(4, 6) - 1, +x.Perioden.slice(6, 8), 12), b: x.BenzineEuro95_1, d: x.Diesel_2, l: x.Lpg_3 }))
          .filter((x) => x.b != null).slice(-30);
        FUEL = rows.length ? rows : "fout";
      })
      .catch(() => { FUEL = "fout"; }));
  }
  function loadAll(force) {
    if (force || Date.now() - stamp > 15 * 60e3) { SP = {}; GAS = null; FUEL = null; stamp = Date.now(); }
    stroomLoad(0); stroomLoad(1); gasLoad(); fuelLoad();
  }

  // ---------- grafiek (zelfde opzet als in VVE fenaco) ----------
  let tip = [];
  function barChart(v, nowI, xlab, tipLbl, fmtP, aria, line) {
    const W = innerWidth < 600 ? 380 : 520, H = 200, Lm = line ? 44 : 38, R = 6, T = 14, B = 24, pw = W - Lm - R, ph = H - T - B;
    const lo0 = Math.min(...v.map((x) => x.p)), hi0 = Math.max(...v.map((x) => x.p)), pad = Math.max((hi0 - lo0) * 0.25, 0.02);
    const mx = line ? hi0 + pad : hi0 * 1.08, mn = line ? Math.max(0, lo0 - pad) : Math.min(0, lo0);
    const sc = (x) => T + ph - ((x - mn) / (mx - mn || 1)) * ph, bw = pw / v.length;
    const rg = mx - mn, st = line ? (rg > 0.4 ? 0.1 : rg > 0.15 ? 0.05 : rg > 0.06 ? 0.02 : 0.01) : mx > 3 ? 1 : mx > 1.2 ? 0.5 : mx > 0.6 ? 0.2 : 0.1;
    const ticks = []; for (let x = Math.ceil(mn / st) * st; x <= mx; x += st) ticks.push(+x.toFixed(2));
    const dec = st < 0.5 ? 2 : 1, num = (n) => n.toLocaleString(L, { minimumFractionDigits: dec, maximumFractionDigits: dec });
    const bars = line
      ? `<path class="spline" d="${v.map((x, i) => (i ? "L" : "M") + (Lm + i * bw + bw / 2).toFixed(1) + "," + sc(x.p).toFixed(1)).join("")}"/>` +
        v.map((x, i) => `<g class="spb spdot${i === nowI ? " now" : ""}" data-i="${i}"><rect x="${Lm + i * bw}" y="${T}" width="${bw}" height="${ph}" fill="transparent"/><circle cx="${Lm + i * bw + bw / 2}" cy="${sc(x.p)}" r="4.5"/></g>`).join("")
      : v.map((x, i) => {
          const y = sc(Math.max(x.p, 0)), y0 = sc(Math.min(x.p, 0)), h = Math.max(1, y0 - y), bx = Lm + i * bw + 1, w = Math.max(2, bw - 2), r = Math.min(4, w / 2, h);
          return `<g class="spb${i === nowI ? " now" : ""}" data-i="${i}"><rect x="${Lm + i * bw}" y="${T}" width="${bw}" height="${ph}" fill="transparent"/><path d="M${bx},${y0}V${y + r}q0,-${r} ${r},-${r}h${w - 2 * r}q${r},0 ${r},${r}V${y0}z" class="spr"/></g>`;
        }).join("");
    const yl = ticks.map((tk) => `<line x1="${Lm}" x2="${W - R}" y1="${sc(tk)}" y2="${sc(tk)}" class="spg"/><text x="${Lm - 6}" y="${sc(tk) + 4}" text-anchor="end" class="spt">${num(tk)}</text>`).join("");
    const xl = v.map((x, i) => { const l = xlab(x, i); return l ? `<text x="${Lm + i * bw + bw / 2}" y="${H - 8}" text-anchor="middle" class="spt">${l}</text>` : ""; }).join("");
    tip = v.map((x) => [tipLbl(x), fmtP(x.p)]);
    return `<div class="spwrap"><svg viewBox="0 0 ${W} ${H}" class="spsvg" role="img" aria-label="${esc(aria)}">${yl}${bars}${xl}</svg><div class="sptip" id="sptip" hidden></div></div>`;
  }
  const table = (h1, h2, rows) => `<details class="sptab"><summary>${t("Tabel")}</summary><table class="ovt"><thead><tr><th>${h1}</th><th>${h2}</th></tr></thead><tbody>${rows.map(([a, b]) => `<tr><td>${esc(a)}</td><td>${b}</td></tr>`).join("")}</tbody></table></details>`;
  const tiles = (arr) => `<div class="spstats">${arr.filter(Boolean).map(([l, v]) => `<div><small>${esc(l)}</small><b>${v}</b></div>`).join("")}</div>`;
  const msg = (s) => `<p class="hint spmsg">${s}</p>`;

  // ---------- weergave ----------
  let soort = "stroom", spDag = 0;
  try { soort = localStorage.getItem("bb-prijs-soort") || "stroom"; } catch (e) {}
  const SOORTEN = [["stroom", "Stroom"], ["gas", "Gas"], ["water", "Water"], ["benzine", "Euro95"], ["diesel", "Diesel"], ["lpg", "LPG"]];

  // Overzicht bovenaan: de prijs van vandaag voor elke soort.
  function nuWaarde(k) {
    if (k === "stroom") { const v = SP[ymd(dayOff(0))]; if (!Array.isArray(v)) return [v === "fout" ? "–" : "…", ""]; const h = new Date().getHours(), x = v.find((y) => y.t.getHours() === h); return x ? [c2(x.p), t("per kWh, nu")] : ["–", ""]; }
    if (k === "gas") { if (!Array.isArray(GAS)) return [GAS === "fout" ? "–" : "…", ""]; const now = new Date(), x = GAS.find((y) => y.t <= now && now - y.t < 864e5) || GAS[GAS.length - 1]; return [c2(x.p), t("per m³, vandaag")]; }
    if (k === "water") { const cy = new Date().getFullYear(), w = WATER.find((x) => x[0] === cy) || WATER[WATER.length - 1]; return [c2(w[1]), t("per m³, {j}", { j: w[0] })]; }
    const f = { benzine: "b", diesel: "d", lpg: "l" }[k];
    if (!Array.isArray(FUEL)) return [FUEL === "fout" ? "–" : "…", ""];
    const v = FUEL.filter((x) => x[f] != null), x = v[v.length - 1];
    return x ? [c3(x[f]), t("per liter, {d}", { d: x.t.toLocaleDateString(L, { day: "numeric", month: "short" }) })] : ["–", ""];
  }

  function detail() {
    let body = "", sub = "", src = "";
    if (soort === "water") {
      const cy = new Date().getFullYear(), v = WATER.map(([y, p, vr]) => ({ t: new Date(y, 0, 1), p, vr, y })), cur = v.find((x) => x.y === cy) || v[v.length - 1], nxt = v.find((x) => x.y === cy + 1);
      sub = t("Evides drinkwatertarief per m³ per jaar, inclusief 9% btw, zonder belasting op leidingwater");
      src = t("Bron: Evides (tariefaankondigingen 2023–2027). Daarbovenop komt de belasting op leidingwater: € 0,476 per m³ in 2026. Water heeft een vast jaartarief, geen dag- of uurprijs. Andere waterbedrijven hebben andere tarieven.");
      body = tiles([[t("Tarief {j}", { j: cur.y }), c2(cur.p)], nxt && [t("Tarief {j}", { j: nxt.y }), c2(nxt.p)], nxt && [t("Verschil"), `${nxt.p >= cur.p ? "+" : "−"} ${Math.abs((nxt.p / cur.p - 1) * 100).toLocaleString(L, { maximumFractionDigits: 1 })}%`], [t("Vastrecht {j}", { j: (nxt || cur).y }), I.eur((nxt || cur).vr)]]) +
        barChart(v, v.indexOf(cur), (x) => String(x.y), (x) => `${x.y} · ${t("vastrecht")} ${I.eur(x.vr)}`, c2, t("Drinkwatertarief per jaar")) +
        table(t("Jaar"), t("Per m³"), [...v].reverse().map((x) => [x.y, c2(x.p)]));
    } else if (soort === "benzine" || soort === "diesel" || soort === "lpg") {
      const f = { benzine: "b", diesel: "d", lpg: "l" }[soort], nm = { benzine: t("Benzine (Euro95)"), diesel: t("Diesel"), lpg: t("LPG") }[soort];
      sub = t("{x}: gemiddelde pompprijs per liter in Nederland, per dag, inclusief accijns en btw", { x: nm });
      src = t("Bron: CBS, gemiddelde pompprijzen motorbrandstoffen. Het CBS publiceert met een paar dagen vertraging; het oranje punt is de meest recente dag. Aan de snelweg is het vaak duurder, bij onbemande pompen goedkoper.");
      if (!FUEL) body = msg(t("Prijzen laden…"));
      else if (FUEL === "fout") body = msg(t("De brandstofprijzen konden niet worden opgehaald. Probeer het later opnieuw."));
      else {
        const v = FUEL.filter((x) => x[f] != null).map((x) => ({ t: x.t, p: x[f] }));
        if (!v.length) body = msg(t("Geen prijzen gevonden."));
        else {
          const last = v[v.length - 1], s = stats(v);
          body = tiles([[t("Laatst ({d})", { d: dl(last) }), c3(last.p)], [t("Laagst ({d})", { d: dl(s.lo) }), c3(s.lo.p)], [t("Hoogst ({d})", { d: dl(s.hi) }), c3(s.hi.p)], [t("Gemiddeld {n} dagen", { n: v.length }), c3(s.avg)]]) +
            barChart(v, v.length - 1, (x, i) => (i % 5 === (v.length - 1) % 5 ? String(x.t.getDate()) : ""), dl, c3, nm, true) +
            table(t("Dag"), t("Per liter"), [...v].reverse().map((x) => [dl(x), c3(x.p)]));
        }
      }
    } else if (soort === "gas") {
      sub = t("Dagprijs per m³ (gasdag 06:00–06:00), inclusief energiebelasting, inkoopkosten en btw");
      src = t("Bron: EnergyZero (dynamische gasprijs). Met een vast contract betaal je je eigen vaste tarief.");
      const v = GAS;
      if (!v) body = msg(t("Prijzen laden…"));
      else if (v === "fout") body = msg(t("De gasprijzen konden niet worden opgehaald. Probeer het later opnieuw."));
      else {
        const now = new Date(), ti = v.findIndex((x) => x.t <= now && now - x.t < 864e5), tm = v.find((x) => x.t > now), s = stats(v);
        body = tiles([ti >= 0 && [t("Vandaag"), c2(v[ti].p)], tm && [t("Morgen"), c2(tm.p)], [t("Laagst ({d})", { d: dl(s.lo) }), c2(s.lo.p)], [t("Hoogst ({d})", { d: dl(s.hi) }), c2(s.hi.p)], [t("Gemiddeld {n} dagen", { n: v.length }), c2(s.avg)]]) +
          barChart(v, ti, (x, i) => (i % 3 === (v.length - 1) % 3 ? String(x.t.getDate()) : ""), dl, c2, t("Gasprijs per dag")) +
          table(t("Gasdag"), t("Per m³"), [...v].reverse().map((x) => [dl(x), c2(x.p)]));
      }
    } else {
      const v = SP[ymd(dayOff(spDag))];
      sub = t("Dynamische prijs per kWh, inclusief energiebelasting, inkoopkosten en btw");
      src = t("Bron: EnergyZero (EPEX day-ahead). De prijzen voor morgen komen elke dag rond 13:00. Met een vast contract betaal je je eigen vaste tarief.");
      body = `<div class="seg seg2 spdag"><button type="button" aria-pressed="${spDag === 0}" data-spdag="0">${t("Vandaag")}</button><button type="button" aria-pressed="${spDag === 1}" data-spdag="1">${t("Morgen")}</button></div>`;
      if (!v) body += msg(t("Prijzen laden…"));
      else if (v === "fout") body += msg(t("De stroomprijzen konden niet worden opgehaald. Probeer het later opnieuw."));
      else if (v === "leeg") body += msg(spDag ? t("De prijzen voor morgen komen elke dag rond 13:00 beschikbaar.") : t("Nog geen prijzen voor vandaag."));
      else {
        const nh = spDag === 0 ? new Date().getHours() : -1, ni = v.findIndex((x) => x.t.getHours() === nh), s = stats(v);
        body += tiles([ni >= 0 && [t("Nu ({u})", { u: hr(v[ni]) }), c2(v[ni].p)], [t("Laagst ({u})", { u: hr(s.lo) }), c2(s.lo.p)], [t("Hoogst ({u})", { u: hr(s.hi) }), c2(s.hi.p)], [t("Gemiddeld"), c2(s.avg)]]) +
          barChart(v, ni, (x) => (x.t.getHours() % 3 === 0 ? String(x.t.getHours()) : ""), hr, c2, spDag ? t("Stroomprijs per uur morgen") : t("Stroomprijs per uur vandaag")) +
          table(t("Uur"), t("Per kWh"), v.map((x) => [hr(x), c2(x.p)]));
      }
    }
    return `<div class="spsub">${sub}</div><div class="spbody">${body}</div><p class="spsrc">${src}</p>`;
  }

  function render() {
    const el = $("view-prijzen"); if (!el || el.hidden) return;
    const keep = window.scrollY;
    el.innerHTML = `<div class="sphead"><h2>${t("Dagprijzen")}</h2><button type="button" class="btn spbtn" id="spReload">${t("Vernieuwen")}</button></div>
      <p class="hint">${t("Gemiddelde prijzen in Nederland, inclusief belastingen en btw. Tik op een prijs voor het verloop.")}</p>
      <div class="sptiles">${SOORTEN.map(([k, l]) => { const [w, s] = nuWaarde(k); return `<button type="button" class="sptile${soort === k ? " on" : ""}" data-spsoort="${k}"><span class="spl">${t(l)}</span><b>${w}</b><small>${esc(s)}</small></button>`; }).join("")}</div>
      <div class="group spcard">${detail()}</div>`;
    window.scrollTo(0, keep);
  }
  function refresh() { render(); }

  // ---------- bediening ----------
  document.addEventListener("click", (e) => {
    const s = e.target.closest("[data-spsoort]"); if (s) { soort = s.dataset.spsoort; try { localStorage.setItem("bb-prijs-soort", soort); } catch (er) {} render(); return; }
    const d = e.target.closest("[data-spdag]"); if (d) { spDag = +d.dataset.spdag; render(); return; }
    if (e.target.closest("#spReload")) { loadAll(true); render(); return; }
    const g = e.target.closest(".spb"); if (g) showTip(g);
  });
  function showTip(g) {
    const box = $("sptip"), x = tip[+g.dataset.i]; if (!box || !x) return;
    document.querySelectorAll(".spb.hov").forEach((n) => n.classList.remove("hov")); g.classList.add("hov");
    box.innerHTML = `<b>${esc(x[0])}</b> ${x[1]}`; box.hidden = false;
    const w = box.parentElement.getBoundingClientRect(), r = g.getBoundingClientRect();
    box.style.left = Math.min(Math.max(0, r.left - w.left + r.width / 2 - 70), w.width - 140) + "px";
  }
  document.addEventListener("pointerover", (e) => { const g = e.target.closest && e.target.closest(".spb"); if (g) showTip(g); });
  document.addEventListener("pointerout", (e) => {
    if (e.target.closest && e.target.closest(".spsvg") && !(e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest(".spsvg"))) {
      const b = $("sptip"); if (b) b.hidden = true; document.querySelectorAll(".spb.hov").forEach((n) => n.classList.remove("hov"));
    }
  });
  document.addEventListener("bb:view", (e) => { if (e.detail === "prijzen") { loadAll(false); render(); } });
})();
