// Henter Rema 1000s normalpriser fra deres webshops åbne vareliste og opdaterer priser.json.
// Kører uden Claude, fx som natligt GitHub-job. Kræver Node 18 eller nyere. Ingen pakker.
// Kun Rema 1000-delen af priser.json ændres. De andre butikker bliver stående, som de er.
// Går hentningen galt, beholdes de gamle priser, og filen skrives ikke.
const fs = require("fs");
const OUT = process.argv[2] || "priser.json";
const STORE = "Rema 1000";
const API = "https://api.digital.rema1000.dk/api/v3";
const H = { "user-agent": "madplan-hjemmeprojekt (privat brug)", accept: "application/json" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Copenhagen" });
const cph = (ts) => new Date(ts).toLocaleDateString("sv-SE", { timeZone: "Europe/Copenhagen" });

async function getJson(url) {
  let err;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: H, signal: AbortSignal.timeout(30000) });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await r.json();
    } catch (e) { err = e; await sleep(1500 * (i + 1)); }
  }
  throw err;
}
const list = (j) => (Array.isArray(j) ? j : j && Array.isArray(j.data) ? j.data : j && j.data && Array.isArray(j.data.products) ? j.data.products : []);
const isProduct = (x) => x && typeof x.name === "string" && Array.isArray(x.prices);

// Alle varer i én afdeling, side for side.
async function departmentProducts(id) {
  const patterns = [
    (p) => `${API}/departments/${id}/products?per_page=100&page=${p}`,
    (p) => `${API}/products?department_id=${id}&per_page=100&page=${p}`,
  ];
  for (const url of patterns) {
    const out = [];
    for (let page = 1; page <= 40; page++) {
      const j = await getJson(url(page));
      const a = list(j).filter(isProduct);
      if (!a.length) break;
      out.push(...a);
      const pg = j && j.meta && j.meta.pagination;
      const last = pg ? (pg.total_pages || pg.last_page) : null;
      if ((last && page >= last) || (!last && !(j && j.links && j.links.next) && a.length < 100)) break;
      await sleep(400);
    }
    if (out.length) return out;
  }
  return [];
}

// Pris uden kampagne. Er varen på tilbud nu, gemmes tilbuddet også som «c».
function pricesOf(x) {
  const ps = x.prices.filter((p) => p && p.price > 0);
  const normal = ps.find((p) => !p.is_campaign);
  const camp = ps.find((p) => p.is_campaign);
  return { normal: normal ? normal.price : null, camp };
}
const full = (x) => (x.name + (x.underline ? " " + x.underline : "")).trim();
const norm = (s) => String(s || "").toUpperCase().replace(/\s+/g, " ").trim();
function sizeText(underline) {
  const m = /(\d+(?:[.,]\d+)?)\s*(KG|GR|G|LTR|L|ML|CL|STK|BDT)\.?/i.exec(underline || "");
  if (!m) return null;
  const u = { KG: "kg", GR: "g", G: "g", LTR: "l", L: "l", ML: "ml", CL: "cl", STK: "stk", BDT: "bdt" }[m[2].toUpperCase()];
  return m[1].replace(",", ".") + " " + u;
}

(async () => {
  const data = JSON.parse(fs.readFileSync(OUT, "utf8"));
  const old = (data.stores && data.stores[STORE]) || {};
  if (!Object.keys(old).length) throw new Error(`${OUT} har ingen ${STORE}-varer at opdatere`);

  const deps = list(await getJson(`${API}/departments`)).filter((d) => d && d.id != null);
  if (!deps.length) throw new Error("fandt ingen afdelinger i webshoppen");
  const all = new Map();
  for (const d of deps) {
    try { for (const x of await departmentProducts(d.id)) all.set(x.id ?? full(x), x); }
    catch (e) { console.log(`Afdeling ${d.name || d.id}: FEJL (${e.message})`); }
    await sleep(400);
  }
  const products = [...all.values()];
  console.log(`${deps.length} afdelinger, ${products.length} varer læst`);
  if (products.length < 200) throw new Error("for få varer læst. Webshoppen har måske ændret sig");

  const byFull = new Map(products.map((x) => [norm(full(x)), x]));
  const byName = new Map();
  products.forEach((x) => { const k = norm(x.name); if (!byName.has(k)) byName.set(k, []); byName.get(k).push(x); });

  const next = {}, report = [];
  let found = 0;
  for (const [key, e] of Object.entries(old)) {
    // Samme vare som sidst: først hele navnet med pakning, ellers navnet alene med samme størrelse.
    let x = byFull.get(norm(e.n));
    if (!x) {
      const name = norm(e.n.replace(/\s+\d+(?:[.,]\d+)?\s*(KG|GR|G|LTR|L|ML|STK|BDT)\..*$/i, ""));
      const cands = byName.get(name) || [];
      x = cands.find((c) => sizeText(c.underline) && e.k.startsWith(sizeText(c.underline))) || (cands.length === 1 ? cands[0] : null);
    }
    if (!x) { next[key] = e; report.push(`${key}: ikke fundet, beholdt gammel pris ${e.p} kr`); continue; }
    const { normal, camp } = pricesOf(x);
    // Pakkestørrelsen følger webshoppen, hvis den gamle ikke passer (fx «pr. kg» mod «0.12 kg»).
    const sz = sizeText(x.underline);
    const k = sz && !e.k.replace(",", ".").startsWith(sz) && !/^\d/.test(e.k) ? sz : e.k;
    if (k !== e.k) report.push(`${key}: pakning «${e.k}» → «${k}»`);
    const n = { n: full(x), k, p: normal != null ? normal : e.p };
    if (camp && camp.ending_at && cph(camp.ending_at) >= today)
      n.c = { f: camp.starting_at ? cph(camp.starting_at) : today, t: cph(camp.ending_at), p: camp.price, l: x.name };
    if (normal == null) report.push(`${key}: kun tilbudspris i webshoppen, beholdt normalpris ${e.p} kr`);
    else if (Math.abs(normal - e.p) > 0.001) report.push(`${key}: ${e.p} → ${normal} kr`);
    next[key] = n; found++;
  }
  console.log(report.join("\n") || "Ingen prisændringer");
  if (found < Object.keys(old).length / 2) throw new Error(`fandt kun ${found} af ${Object.keys(old).length} varer. Skriver ikke filen`);

  data.stores[STORE] = next;
  data.asOf = today;
  fs.writeFileSync(OUT, JSON.stringify(data));
  console.log(`Opdaterede ${found} af ${Object.keys(old).length} Rema 1000-priser i ${OUT}`);
})().catch((e) => { console.error("Rema 1000-priser: " + e.message); process.exit(1); });
