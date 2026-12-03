/* BB — Winkel: boodschappenlijst met prijsvergelijking per supermarkt.
 * Overgenomen uit de Gezinsagenda. Prijzen: open data van Checkjebon.nl (eens per 3 dagen opgehaald),
 * productinfo bij een streepjescode: Open Food Facts. De lijst staat in IndexedDB (store "winkel"), per gebruiker. */
(() => {
  "use strict";
  const BB = window.BB, S = window.BBScan, I = window.I18N, t = I.t;
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const show = (el, text, err) => { el.textContent = text || ""; el.classList.toggle("err", !!err); el.hidden = !text; };
  const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
  const cap = (s) => s ? s[0].toUpperCase() + s.slice(1) : s;
  const store = BB.store("winkel");

  const IC = (d) => `<svg class="ic" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const ICONS = {
    plus: IC('<path d="M12 5v14M5 12h14"/>'),
    minus: IC('<path d="M5 12h14"/>'),
    check: IC('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
    scan: IC('<path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><path d="M8 8v8M11 8v8M14 8v8M17 8v8"/>'),
    cart: IC('<path d="M3 4h2.5l2.2 11h10.6L20.5 7H7"/><circle cx="9.5" cy="19" r="1.5"/><circle cx="17" cy="19" r="1.5"/>'),
    save: IC('<path d="M5 3h11l3 3v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z"/><path d="M8 3v5h7V3"/><path d="M9 15l2 2 4-4"/>'),
    share: IC('<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.6M8.2 13.2l7.6 4.6"/>'),
  };

  // ======================================================== prijzen (Checkjebon.nl)
  const DATA_URL = "https://raw.githubusercontent.com/supermarkt/checkjebon/main/data/supermarkets.json";
  const CACHE = "bb-prijzen";
  const MAX_AGE = 3 * 864e5;
  const WINKELS = {
    ah: { naam: "AH", kleur: "#00a0e2", aanb: "https://www.ah.nl/bonus" },
    jumbo: { naam: "Jumbo", kleur: "#f7c600", aanb: "https://www.jumbo.com/aanbiedingen/nu" },
    lidl: { naam: "Lidl", kleur: "#0050aa", aanb: "https://www.lidl.nl/" },
    plus: { naam: "PLUS", kleur: "#68a51c", aanb: "https://www.plus.nl/aanbiedingen" },
    dirk: { naam: "Dirk", kleur: "#e30613", aanb: "https://www.dirk.nl/aanbiedingen" },
    hoogvliet: { naam: "Hoogvliet", kleur: "#e2001a", aanb: "https://www.hoogvliet.com/" },
    spar: { naam: "SPAR", kleur: "#00843d", aanb: "https://www.spar.nl/" },
    dekamarkt: { naam: "DekaMarkt", kleur: "#e3000b", aanb: "https://www.dekamarkt.nl/" },
    vomar: { naam: "Vomar", kleur: "#e30613", aanb: "https://www.vomar.nl/" },
    poiesz: { naam: "Poiesz", kleur: "#d6001c", aanb: "https://www.poiesz-supermarkten.nl/" },
  };
  const norm = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9%]+/g, " ").trim();

  let shops = null, loading = null, stamp = 0, prijsStatus = "";
  function prepare(raw) {
    return raw.filter((s) => s.d && s.d.length && WINKELS[s.n]).map((s) => ({
      id: s.n, naam: WINKELS[s.n].naam, url: s.u,
      p: s.d.filter((x) => typeof x.p === "number" && x.p > 0).map((x) => ({ n: x.n, l: x.l, p: x.p, s: x.s || "", k: " " + norm(x.n) + " " })),
    }));
  }
  function loadPrices() {
    if (shops) return Promise.resolve(shops);
    if (loading) return loading;
    loading = (async () => {
      const cache = "caches" in window ? await caches.open(CACHE).catch(() => null) : null;
      let saved = 0; try { saved = +localStorage.getItem("bb-prijzen-tijd") || 0; } catch (e) {}
      let res = cache ? await cache.match(DATA_URL) : null;
      if (!res || Date.now() - saved > MAX_AGE) {
        try {
          const fresh = await fetch(DATA_URL, { cache: "no-store" });
          if (fresh.ok) {
            if (cache) await cache.put(DATA_URL, fresh.clone()).catch(() => {});
            saved = Date.now(); try { localStorage.setItem("bb-prijzen-tijd", String(saved)); } catch (e) {}
            res = fresh;
          }
        } catch (e) { if (!res) throw e; } // offline: oude prijzen gebruiken
      }
      if (!res) throw new Error("geen prijzen");
      shops = prepare(await res.json());
      stamp = saved;
      return shops;
    })().finally(() => { loading = null; });
    return loading;
  }
  // Inhoud omzetten naar gram/ml/stuks, bv. "0,75 l" → {n:750, u:"ml"}.
  function parseSize(s) {
    const m = norm(String(s).replace(",", ".")).replace(/(\d) (\d)/, "$1.$2").match(/(\d+(?:\.\d+)?)\s*(kg|kilo|g|gr|gram|l|liter|ltr|ml|cl|stuks|st|stuk)\b/);
    if (!m) return null;
    const n = parseFloat(m[1]), u = m[2];
    if (u === "kg" || u === "kilo") return { n: n * 1000, u: "g" };
    if (/^(g|gr|gram)$/.test(u)) return { n, u: "g" };
    if (/^(l|liter|ltr)$/.test(u)) return { n: n * 1000, u: "ml" };
    if (u === "cl") return { n: n * 10, u: "ml" };
    if (u === "ml") return { n, u: "ml" };
    return { n, u: "st" };
  }
  // Per supermarkt het best passende product: alle woorden moeten in de naam staan; korte naam en lage prijs winnen.
  function matchItem(query, wantSize) {
    if (!shops) return [];
    const words = norm(query).split(" ").filter((w) => w.length > 1 || /\d/.test(w));
    if (!words.length) return [];
    const want = wantSize ? parseSize(wantSize) : null;
    const out = [];
    for (const s of shops) {
      let best = null, bestScore = Infinity;
      for (const x of s.p) {
        if (!words.every((w) => x.k.includes(" " + w))) continue;
        const extra = x.k.length - words.join(" ").length;
        let price = x.p, omgerekend = false;
        if (want) {
          const sz = parseSize(x.s || x.n);
          if (sz && sz.u === want.u && sz.n > 0) { price = (x.p * want.n) / sz.n; omgerekend = Math.abs(sz.n - want.n) > 0.01; }
        }
        const score = extra * 0.08 + price;
        if (score < bestScore) { bestScore = score; best = { winkel: s.id, naam: s.naam, product: x.n, inhoud: x.s, prijs: price, stukprijs: x.p, omgerekend, link: s.url + x.l }; }
      }
      if (best) out.push(best);
    }
    return out.sort((a, b) => a.prijs - b.prijs);
  }
  async function lookupBarcode(code) {
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=product_name,product_name_nl,brands,quantity,image_front_small_url`);
    if (!r.ok) return null;
    const j = await r.json();
    if (j.status !== 1 || !j.product) return null;
    const p = j.product;
    return { naam: (p.product_name_nl || p.product_name || "").trim(), merk: (p.brands || "").split(",")[0].trim(), inhoud: (p.quantity || "").trim(), foto: p.image_front_small_url || "", barcode: code };
  }
  function ensurePrices() {
    if (shops || prijsStatus === "laden") return;
    prijsStatus = "laden";
    loadPrices().then(() => { prijsStatus = "klaar"; rerender(); }).catch(() => { prijsStatus = "fout"; rerender(); });
  }

  // ======================================================== lijst
  let items = [];
  const zicht = () => items.filter((x) => BB.visible(x.wie));
  const openItems = () => zicht().filter((x) => !x.klaar);
  const zoekterm = (b) => [b.merk && !norm(b.naam).includes(norm(b.merk)) ? b.merk : "", b.naam].filter(Boolean).join(" ");
  const historie = () => { try { return JSON.parse(localStorage.getItem("bb-winkel-historie") || "[]"); } catch (e) { return []; } };
  function onthoud(naam) {
    const h = historie().filter((x) => x.toLowerCase() !== naam.toLowerCase());
    h.unshift(naam); try { localStorage.setItem("bb-winkel-historie", JSON.stringify(h.slice(0, 200))); } catch (e) {}
  }
  async function load() {
    items = (await store.all()) || [];
    render();
  }
  async function save(b) { b.gewijzigd = new Date().toISOString(); await store.put(b); const i = items.findIndex((x) => x.id === b.id); if (i >= 0) items[i] = b; else items.push(b); render(); return b.id; }
  async function del(id) { await store.del(id); items = items.filter((x) => x.id !== id); render(); }
  async function add(b) {
    const bestaand = openItems().find((x) => x.wie === BB.user() && ((b.barcode && x.barcode === b.barcode) || norm(x.naam) === norm(b.naam)));
    if (bestaand) return save({ ...bestaand, aantal: (bestaand.aantal || 1) + 1 });
    onthoud(b.naam);
    return save({ id: newId(), aantal: 1, klaar: false, aangemaakt: new Date().toISOString(), wie: BB.user() || "", merk: "", inhoud: "", foto: "", barcode: "", ...b });
  }

  let current = null; // open product in het detailscherm
  function rerender() { render(); if (current && !$("view-wkdetail").hidden) renderPrices(); }

  // ---------- hoofdscherm ----------
  $("view-winkel").innerHTML = `
    <form id="wkForm" class="wk-add"><input id="wkInput" list="wkHist" placeholder="${esc(t("Wat moet er gehaald worden?"))}" maxlength="100" autocomplete="off" aria-label="${esc(t("Product toevoegen"))}">
      <button type="button" id="wkScan" class="btn" aria-label="${esc(t("Barcode scannen"))}" title="${esc(t("Barcode scannen"))}">${ICONS.scan}</button>
      <button class="btn primary" aria-label="${esc(t("Toevoegen"))}">${ICONS.plus}</button></form>
    <datalist id="wkHist"></datalist>
    <div class="cam" id="wkCamBox" hidden>
      <div class="scanframe"><video id="wkVideo" playsinline muted></video><div class="scanline"></div></div>
      <p class="hint">${t("Houd de streepjescode binnen het kader. Scannen gaat vanzelf.")}</p>
      <div class="btns"><button class="btn" id="wkCamCancel" type="button">${t("Annuleren")}</button></div>
    </div>
    <div id="wkMsg" class="msg" hidden></div>
    <div class="wk-list" id="wkList"></div>
    <div id="wkDone"></div>
    <div class="wk-sum" id="wkSum"></div>`;
  $("view-wkdetail").innerHTML = `
    <button class="back" id="wkBack" type="button">← ${t("Terug naar de lijst")}</button>
    <form id="wkEdit" class="group" novalidate>
      <div class="wk-head"><img id="wkFoto" class="wk-foto big" alt="" hidden><h3 id="wkTitle"></h3></div>
      <label>${t("Product")}<input id="wk-naam" maxlength="100" autocomplete="off"></label>
      <div class="row">
        <label>${t("Merk")}<input id="wk-merk" maxlength="60" autocomplete="off"></label>
        <label>${t("Inhoud")}<input id="wk-inhoud" maxlength="30" placeholder="${esc(t("bijv. 1 l of 500 g"))}" autocomplete="off"></label>
      </div>
      <label>${t("Aantal")}<input id="wk-aantal" type="number" min="1" max="99" inputmode="numeric"></label>
      <div class="btns"><button class="btn primary" type="submit">${ICONS.save}${t("Bewaren")}</button></div>
    </form>
    <div class="group" id="wkPrijzen"></div>
    <div class="btns"><button class="btn danger" id="wkDel" type="button">${t("Van de lijst halen")}</button></div>`;

  let totaalOpen = (() => { try { return localStorage.getItem("bb-winkel-totaal") === "1"; } catch (e) { return false; } })();
  const dot = (id) => `<span class="dot" style="background:${WINKELS[id].kleur}"></span>`;
  function render() {
    BB.setBadge("winkel", openItems().length);
    if ($("view-winkel").hidden) return;
    ensurePrices();
    const alle = BB.alle();
    const open = openItems().sort((a, b) => (a.aangemaakt || "").localeCompare(b.aangemaakt || ""));
    const klaar = zicht().filter((x) => x.klaar);
    const totals = {}; let gevonden = 0;
    $("wkHist").innerHTML = historie().map((h) => `<option value="${esc(h)}">`).join("");
    $("wkList").innerHTML = open.map((b) => {
      const m = shops ? matchItem(zoekterm(b), b.inhoud) : [];
      const best = m[0], n = b.aantal || 1;
      if (m.length) gevonden++;
      for (const x of m) { totals[x.winkel] = totals[x.winkel] || { naam: x.naam, som: 0, n: 0 }; totals[x.winkel].som += x.prijs * n; totals[x.winkel].n++; }
      const sub = [b.merk, b.inhoud].filter(Boolean).map(esc).join(" · ");
      return `<div class="wk-item" data-item="${esc(b.id)}">
        <button type="button" class="wk-check" data-done="${esc(b.id)}" aria-label="${esc(t("In het mandje"))}"></button>
        ${b.foto ? `<img class="wk-foto" src="${esc(b.foto)}" alt="" loading="lazy">` : ""}
        <span class="wk-body"><b>${esc(b.naam)}</b>${sub ? `<small>${sub}</small>` : ""}${alle && b.wie ? `<small class="wk-wie">${esc(b.wie)}</small>` : ""}
          ${best ? `<small class="wk-best">${BB.eur(best.prijs * n)} ${t("bij")} ${esc(best.naam)}${best.omgerekend ? " (" + t("omgerekend") + ")" : ""}</small>` : shops ? `<small>${t("geen prijs gevonden")}</small>` : ""}</span>
        <span class="wk-qty"><button type="button" data-qty="-1" data-id="${esc(b.id)}" aria-label="${esc(t("Minder"))}">${ICONS.minus}</button><b>${n}</b><button type="button" data-qty="1" data-id="${esc(b.id)}" aria-label="${esc(t("Meer"))}">${ICONS.plus}</button></span>
      </div>`;
    }).join("") || `<div class="empty">${t("De boodschappenlijst is leeg. Typ een product of scan een streepjescode.")}</div>`;

    $("wkDone").innerHTML = klaar.length ? `<details class="wk-fold"><summary>${t("In het mandje")} (${klaar.length})</summary><div class="wk-list">${klaar.map((b) =>
      `<div class="wk-item done" data-item="${esc(b.id)}"><button type="button" class="wk-check on" data-done="${esc(b.id)}" aria-label="${esc(t("Terug op de lijst"))}">${ICONS.check}</button><span class="wk-body"><b>${esc(b.naam)}</b></span><span class="wk-qty"><b>${b.aantal || 1}</b></span></div>`).join("")}</div>
      <div class="btns"><button type="button" id="wkClear" class="btn">${t("Mandje leegmaken")}</button></div></details>` : "";

    const sums = Object.entries(totals).filter(([, x]) => x.n === gevonden && gevonden > 0).sort((a, b) => a[1].som - b[1].som);
    const others = Object.entries(totals).filter(([, x]) => x.n !== gevonden).sort((a, b) => b[1].n - a[1].n || a[1].som - b[1].som);
    $("wkSum").innerHTML = `
      ${prijsStatus === "laden" ? `<p class="hint">${t("Supermarktprijzen laden… (eenmalig ongeveer 10 MB)")}</p>` : prijsStatus === "fout" ? `<p class="hint">${t("Prijzen konden niet worden geladen. Controleer je internet.")}</p>` : ""}
      ${sums.length ? `<details class="wk-fold wk-totaal" ${totaalOpen ? "open" : ""}><summary>${ICONS.cart}<span>${t("Wat kost dit lijstje?")}</span><span class="wk-tot-kort">${BB.eur(sums[0][1].som)} ${t("bij")} ${esc(sums[0][1].naam)}</span></summary>${sums.map(([id, x], i) =>
        `<div class="shop-row ${i === 0 ? "best" : ""}">${dot(id)}<b>${x.naam}</b><span>${BB.eur(x.som)}</span>${i === 0 ? `<em>${t("goedkoopst")}</em>` : ""}</div>`).join("")}</details>` : ""}
      ${others.length && gevonden ? `<details class="wk-fold"><summary>${t("Winkels met niet alles")} (${others.length})</summary>${others.map(([id, x]) =>
        `<div class="shop-row">${dot(id)}<b>${x.naam}</b><span>${BB.eur(x.som)}</span><em>${t("{n} van {m}", { n: x.n, m: gevonden })}</em></div>`).join("")}</details>` : ""}
      <details class="wk-fold"><summary>${t("Aanbiedingen bekijken")}</summary><div class="aanb">${Object.entries(WINKELS).map(([id, w]) =>
        `<a class="btn" href="${w.aanb}" target="_blank" rel="noopener">${dot(id)}${w.naam}</a>`).join("")}</div></details>
      ${open.length ? `<div class="btns"><button type="button" class="btn" id="wkShare">${ICONS.share}${t("Lijst delen")}</button></div>` : ""}
      ${stamp ? `<p class="hint">${t("Prijzen: Checkjebon.nl, bijgewerkt {d}. Een schatting: controleer in de winkel.", { d: BB.nlDate(new Date(stamp).toISOString().slice(0, 10)) })}</p>` : ""}`;
    const tot = document.querySelector(".wk-totaal");
    if (tot) tot.addEventListener("toggle", () => { totaalOpen = tot.open; try { localStorage.setItem("bb-winkel-totaal", totaalOpen ? "1" : "0"); } catch (e) {} });
  }

  $("wkForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const naam = $("wkInput").value.trim(); if (!naam) return;
    $("wkInput").value = "";
    await add({ naam: cap(naam) });
    $("wkInput").focus();
  });

  // Klikken in de lijst: afvinken, aantal, product openen, mandje leegmaken, delen.
  $("view-winkel").addEventListener("click", async (e) => {
    const d = e.target.closest("[data-done]");
    if (d) { const b = items.find((x) => x.id === d.dataset.done); if (b) await save({ ...b, klaar: !b.klaar }); return; }
    const q = e.target.closest("[data-qty]");
    if (q) {
      const b = items.find((x) => x.id === q.dataset.id); if (!b) return;
      const n = (b.aantal || 1) + +q.dataset.qty;
      if (n < 1) { if (await BB.ask(t("{x} van de lijst halen?", { x: b.naam }), t("Ja, verwijderen"))) await del(b.id); return; }
      return save({ ...b, aantal: Math.min(99, n) });
    }
    if (e.target.closest("#wkClear")) {
      const klaar = zicht().filter((x) => x.klaar);
      if (await BB.ask(klaar.length === 1 ? t("1 product uit het mandje verwijderen?") : t("{n} producten uit het mandje verwijderen?", { n: klaar.length }), t("Leegmaken"))) {
        for (const b of klaar) await store.del(b.id);
        await load();
      }
      return;
    }
    if (e.target.closest("#wkShare")) return shareList();
    const it = e.target.closest("[data-item]");
    if (it) openItem(it.dataset.item);
  });

  async function shareList() {
    const lines = openItems().map((b) => `- ${(b.aantal || 1) > 1 ? b.aantal + "× " : ""}${b.naam}${b.merk ? " (" + b.merk + ")" : ""}${b.inhoud ? ", " + b.inhoud : ""}`);
    const text = `${t("Boodschappenlijst")}\n${lines.join("\n")}`;
    if (navigator.share) { try { await navigator.share({ text, title: t("Boodschappenlijst") }); return; } catch (e) { if (e && e.name === "AbortError") return; } }
    window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank", "noopener");
  }

  // ---------- product bekijken en bewerken ----------
  function openItem(id) {
    const b = items.find((x) => x.id === id); if (!b) return;
    current = b;
    $("wkTitle").textContent = b.naam;
    $("wk-naam").value = b.naam; $("wk-merk").value = b.merk || ""; $("wk-inhoud").value = b.inhoud || ""; $("wk-aantal").value = b.aantal || 1;
    $("wkFoto").hidden = !b.foto; if (b.foto) $("wkFoto").src = b.foto;
    BB.go("wkdetail");
    renderPrices();
  }
  function renderPrices() {
    const box = $("wkPrijzen");
    if (!shops) { box.innerHTML = `<p class="hint">${prijsStatus === "fout" ? t("Prijzen niet beschikbaar.") : t("Prijzen laden…")}</p>`; ensurePrices(); return; }
    const m = matchItem(zoekterm({ naam: $("wk-naam").value.trim(), merk: $("wk-merk").value.trim() }), $("wk-inhoud").value.trim());
    box.innerHTML = m.length ? `<h3>${t("Prijzen per supermarkt")}</h3>` + m.map((x, i) => `<a class="shop-row link ${i === 0 ? "best" : ""}" href="${esc(x.link)}" target="_blank" rel="noopener">
        ${dot(x.winkel)}<b>${x.naam}</b>
        <span class="prod">${esc(x.product)}${x.inhoud ? ` <small>(${esc(x.inhoud)})</small>` : ""}${x.omgerekend ? ` <small>${t("omgerekend van {p}", { p: BB.eur(x.stukprijs) })}</small>` : ""}</span>
        <span>${BB.eur(x.prijs)}</span></a>`).join("") : `<p class="hint">${t("Geen prijzen gevonden. Probeer een andere of preciezere naam.")}</p>`;
  }
  let typing = 0;
  ["wk-naam", "wk-merk", "wk-inhoud"].forEach((k) => $(k).addEventListener("input", () => { clearTimeout(typing); typing = setTimeout(renderPrices, 300); }));
  $("wkBack").addEventListener("click", () => { current = null; BB.go("winkel"); });
  $("wkEdit").addEventListener("submit", async (e) => {
    e.preventDefault();
    const naam = $("wk-naam").value.trim(); if (!naam || !current) return;
    await save({ ...current, naam, merk: $("wk-merk").value.trim(), inhoud: $("wk-inhoud").value.trim(), aantal: Math.max(1, Math.min(99, +$("wk-aantal").value || 1)) });
    current = null; BB.go("winkel");
  });
  $("wkDel").addEventListener("click", async () => {
    if (!current || !(await BB.ask(t("{x} van de lijst halen?", { x: current.naam }), t("Ja, verwijderen")))) return;
    await del(current.id); current = null; BB.go("winkel");
  });

  // ---------- streepjescode scannen ----------
  const st = { stream: null, timer: null, busy: false };
  function stopScan() { clearTimeout(st.timer); st.timer = null; if (st.stream) st.stream.getTracks().forEach((x) => x.stop()); st.stream = null; $("wkCamBox").hidden = true; }
  async function scanLoop() {
    if (!st.stream) return;
    const v = $("wkVideo");
    if (v.videoWidth && !st.busy) {
      st.busy = true;
      try {
        const w = v.videoWidth, h = v.videoHeight, ch = Math.round(h * 0.6);
        const c = document.createElement("canvas"); c.width = w; c.height = ch; c.getContext("2d").drawImage(v, 0, (h - ch) / 2, w, ch, 0, 0, w, ch);
        const r = await S.quickDecode(c, w, ch);
        if (r) { stopScan(); st.busy = false; if (navigator.vibrate) navigator.vibrate(80); return handleBarcode(r.text); }
      } catch (e) {}
      st.busy = false;
    }
    st.timer = setTimeout(scanLoop, 220);
  }
  async function handleBarcode(code) {
    show($("wkMsg"), t("Barcode {c}: product opzoeken…", { c: code }));
    let info = null;
    try { info = await lookupBarcode(code); } catch (e) {}
    if (!info || !info.naam) {
      const id = await add({ naam: t("Product") + " " + code, barcode: code });
      show($("wkMsg"), t("Barcode {c} staat niet in Open Food Facts. Vul zelf de naam van het product in.", { c: code }));
      openItem(id); $("wk-naam").select();
      return;
    }
    await add({ naam: info.naam, merk: info.merk, inhoud: info.inhoud, foto: info.foto, barcode: code });
    show($("wkMsg"), t("{x} staat op de lijst.", { x: [info.merk, info.naam].filter(Boolean).join(" ") + (info.inhoud ? " (" + info.inhoud + ")" : "") }));
  }
  $("wkScan").addEventListener("click", async () => {
    show($("wkMsg"), "");
    if (st.stream) return stopScan();
    if (!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) { show($("wkMsg"), t("De camera kon niet worden gestart."), true); return; }
    S.loadZXing().catch(() => {});
    try {
      st.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
      const v = $("wkVideo"); v.srcObject = st.stream; $("wkCamBox").hidden = false; await v.play();
      try { const tr = st.stream.getVideoTracks()[0]; const capb = tr.getCapabilities ? tr.getCapabilities() : {}; if (capb.focusMode && capb.focusMode.includes("continuous")) await tr.applyConstraints({ advanced: [{ focusMode: "continuous" }] }); } catch (e) {}
      scanLoop();
    } catch (err) {
      stopScan();
      show($("wkMsg"), err && err.name === "NotAllowedError" ? t("BB mag de camera niet gebruiken. Sta de camera toe in je browser.") : t("De camera kon niet worden gestart."), true);
    }
  });
  $("wkCamCancel").addEventListener("click", stopScan);

  document.addEventListener("bb:view", (e) => {
    if (e.detail !== "winkel") stopScan();
    if (e.detail === "winkel") { show($("wkMsg"), ""); render(); }
  });
  document.addEventListener("bb:user", render);

  // ---------- export en import (sync.js) en tellers (vouchers.js) ----------
  const mod = {
    K: { key: "winkel", view: "winkel" },
    all: () => store.all(),
    meta: (b) => b,
    fotoName: (b) => "winkel-" + b.id + ".jpg",
    openItems, soonItems: () => [], load, render,
    async merge(list) {
      const local = await store.all(), byId = new Map(local.map((x) => [x.id, x]));
      let n = 0;
      for (const b of list) {
        if (!b || !b.id) continue;
        const mine = byId.get(b.id);
        if (!mine) { await store.put(b); n++; }
        else if ((b.gewijzigd || "") > (mine.gewijzigd || "")) await store.put(b);
      }
      await load();
      return n;
    },
  };
  window.BBV = window.BBV || {};
  window.BBV.winkel = mod;
  load();
})();
