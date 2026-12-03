// Henter tilbud fra tilbudsaviserne (tjek/etilbudsavis offentlige API) og skriver offers.json.
// Kører uden Claude, fx som natligt GitHub-job. Kræver Node 18 eller nyere. Ingen pakker.
const fs = require("fs");
const OUT = process.argv[2] || "offers.json";
const API = "https://squid-api.tjek.com/v2";
const H = { "user-agent": "madplan-hjemmeprojekt (privat brug)" };

// Vare-grupper: id'erne skal passe til dem i madplan-siden. u = enhed (kg, l, stk), ex = udelad hvis overskriften matcher.
const G = [
  { id: "okse", re: /hakket okse|oksekød.*hakket/i, u: "kg", ex: /gris|svin|kalv|lam|kylling|kalkun|blandet|plante/i },
  { id: "kylling", re: /kyllingebryst|kyllingefilet|kyllinge-?inderfilet|inderfilet/i, u: "kg", ex: /nugget|pålæg|paner|stegt/i },
  { id: "frik", re: /frikadeller|karbonader/i, u: "kg", ex: /fisk|laks|torsk|kylling|grønt|vegetar|plante|bønne/i },
  { id: "bacon", re: /baconskiver|^bacon/i, u: "kg", ex: /tern|ost/i },
  { id: "pølse", re: /pølser/i, u: "kg", ex: /spege|kål|cocktail|leverpostej|plante|vegetar/i },
  { id: "salsiccia", re: /salsiccia/i, u: "kg" },
  { id: "fisk", re: /fiskefilet|paneret fisk/i, u: "kg", ex: /frikadelle|deller/i },
  { id: "æg", re: /skrabeæg|frilandsæg|øko(logiske)? æg|^æg\b/i, u: "stk", ex: /kage|nudler|påske|chokolade|marcipan/i },
  { id: "fløde", re: /piskefløde|madlavningsfløde|cremefine|matfløde/i, u: "l", ex: /\bis\b|dessert/i },
  { id: "cf", re: /creme ?fraiche/i, u: "kg", ex: /dressing|chips|snack/i },
  { id: "ost", re: /revet ost|cheddar|mozzarella/i, u: "kg", ex: /chips|snack|pizza|sandwich|kiks|burger/i },
  { id: "tomat", re: /hakkede tomater/i, u: "dåse" },
  { id: "gulerod", re: /gulerødder/i, u: "kg", ex: /kage|juice|suppe/i },
  { id: "kartof", re: /kartofler/i, u: "kg", ex: /chips|pommes|mos|frost|bagt|salat|fritter|gratin|klip|skiver|fløde|perle/i },
  { id: "avocado", re: /avocado/i, u: "stk", ex: /creme|guacamole|olie|toast/i },
  { id: "mørbrad", re: /svinemørbrad/i, u: "kg" },
  { id: "flødeost", re: /flødeost/i, u: "kg" },
];

const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Copenhagen" });
const addDays = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const cph = (ts) => new Date(ts).toLocaleDateString("sv-SE", { timeZone: "Europe/Copenhagen" });

async function getJson(url) {
  let err;
  for (let i = 0; i < 3; i++) {
    try { const r = await fetch(url, { headers: H, signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error("HTTP " + r.status); return await r.json(); }
    catch (e) { err = e; await new Promise((r) => setTimeout(r, 1500 * (i + 1))); }
  }
  throw err;
}
async function pageAll(path) {
  const all = []; let off = 0;
  for (;;) {
    const sep = path.includes("?") ? "&" : "?";
    const a = await getJson(`${API}${path}${sep}limit=100&offset=${off}`);
    if (!Array.isArray(a) || !a.length) break;
    all.push(...a); off += a.length;
    if (a.length < 100 || off > 3000) break;
  }
  return all;
}
async function findDealer(name) {
  const d = await pageAll("/dealers");
  const hit = d.find((x) => x.name && x.name.toLowerCase() === name.toLowerCase() && (!x.country || x.country.id === "DK"));
  return hit ? hit.id : null;
}
function toAmount(q, unit) {
  if (!q || !q.size || !q.unit) return null;
  const s = (q.size.from + q.size.to) / 2, sym = q.unit.symbol;
  if (!(s > 0)) return null;
  if (unit === "kg") return sym === "g" ? s / 1000 : sym === "kg" ? s : null;
  if (unit === "l") return sym === "ml" ? s / 1000 : sym === "cl" ? s / 100 : sym === "dl" ? s / 10 : sym === "l" ? s : null;
  if (unit === "stk" || unit === "dåse") return sym === "pcs" ? s : null;
  return null;
}
function classify(store, o) {
  const text = o.heading || "";
  const g = G.find((g) => g.re.test(text) && !(g.ex && g.ex.test(text + " " + (o.description || ""))));
  if (!g || !o.pricing || !(o.pricing.price > 0)) return null;
  const amt = toAmount(o.quantity, g.u);
  if (!amt) return null;
  const desc = (o.description || "").split("\n")[0].trim();
  return { store, g: g.id, label: (text + (desc ? ", " + desc : "")).slice(0, 110), price: o.pricing.price, amt: Math.round(amt * 1000) / 1000, from: cph(o.run_from), to: cph(o.run_till) };
}

(async () => {
  const stores = JSON.parse(fs.readFileSync(__dirname + "/stores.json", "utf8"));
  // Ekstra butikker, du har tastet ind i madplanen (kræver FIREBASE_URL og FIREBASE_ROOM)
  if (process.env.FIREBASE_URL && process.env.FIREBASE_ROOM) {
    try {
      const u = process.env.FIREBASE_URL.replace(/\/+$/, "") + "/madplan/" + encodeURIComponent(process.env.FIREBASE_ROOM) + ".json";
      const r = await fetch(u, { signal: AbortSignal.timeout(20000) });
      if (!r.ok) throw new Error("HTTP " + r.status);
      const dd = await r.json(); if (!dd) throw new Error("rummet er tomt endnu (slå deling til i madplanen)"); const st = JSON.parse(dd.json), p = st.prefs || {};
      const have = Object.keys(stores).map((s) => s.toLowerCase());
      const add = [...(p.custom || []), ...(p.stores || [])].map((s) => String(s).trim()).filter(Boolean);
      for (const n of add) {
        if (n.length > 60 || have.includes(n.toLowerCase())) continue;
        stores[n] = null; have.push(n.toLowerCase());
        console.log("Ny butik fra madplanen:", n);
      }
    } catch (e) { console.log("Kunne ikke læse butikker fra madplanen:", e.message); }
  }
  let old = { entries: [], stores: {} };
  try { old = JSON.parse(fs.readFileSync(OUT, "utf8")); } catch (e) {}
  const entries = [], meta = {}, report = [];
  for (const [name, idIn] of Object.entries(stores)) {
    try {
      const id = idIn || (await findDealer(name));
      if (!id) throw new Error("fandt ikke butikken");
      const offers = await pageAll(`/offers?dealer_ids=${id}`);
      if (!offers.length) throw new Error("ingen tilbud");
      const seen = new Set(); let n = 0;
      for (const o of offers) {
        const e = classify(name, o); if (!e) continue;
        if (e.to < addDays(today, -7) || e.from > addDays(today, 14)) continue;
        const k = [e.g, e.label, e.from, e.price].join("|"); if (seen.has(k)) continue; seen.add(k);
        entries.push(e); n++;
      }
      meta[name] = { fetched: today };
      report.push(`${name}: ${offers.length} tilbud læst, ${n} brugt`);
    } catch (e) {
      const keep = (old.entries || []).filter((x) => x.store === name && x.to >= addDays(today, -7));
      entries.push(...keep);
      if (old.stores && old.stores[name]) meta[name] = old.stores[name];
      report.push(`${name}: FEJL (${e.message}). Beholdt ${keep.length} ældre tilbud`);
    }
  }
  console.log(report.join("\n"));
  if (!entries.length) { console.error("Ingen tilbud. Skriver ikke filen."); process.exit(1); }
  fs.writeFileSync(OUT, JSON.stringify({ fetched: today, stores: meta, entries }, null, 1));
  console.log(`Skrev ${entries.length} tilbud til ${OUT}`);
})().catch((e) => { console.error(e); process.exit(1); });
