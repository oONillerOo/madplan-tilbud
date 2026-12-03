// Henter opskrifter fra de sider, du har tilføjet i madplanen (eller i sources.json), og skriver recipes.json.
// Læser schema.org «Recipe»-data, som de fleste opskriftssider har. Kræver Node 18+. Ingen pakker.
// Kilder: sources.json  +  (valgfrit) din madplans kildeliste fra Firebase via FIREBASE_URL og FIREBASE_ROOM.
const fs = require("fs"), crypto = require("crypto");
const OUT = process.argv[2] || "recipes.json";
const CACHE = process.argv[3] || "recipes-cache.json";
const MAXNEW = +(process.env.MAXNEW || 200); // nye sider pr. kilde pr. kørsel
const UA = "madplan-hjemmeprojekt (privat brug)";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url, ms = 30000) {
  let err;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { "user-agent": UA, accept: "text/html,application/xml,application/json" }, signal: AbortSignal.timeout(ms), redirect: "follow" });
      if (r.status === 404 || r.status === 410) return null;
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await r.text();
    } catch (e) { err = e; await sleep(1200 * (i + 1)); }
  }
  throw err;
}

// ---- robots.txt ----
async function robots(origin) {
  const dis = [], maps = [];
  try {
    const t = (await get(origin + "/robots.txt", 15000)) || "";
    let applies = false;
    for (const raw of t.split(/\r?\n/)) {
      const l = raw.replace(/#.*/, "").trim();
      const m = /^([a-z-]+)\s*:\s*(.*)$/i.exec(l);
      if (!m) continue;
      const k = m[1].toLowerCase(), v = m[2].trim();
      if (k === "user-agent") applies = v === "*";
      else if (k === "disallow" && applies && v) dis.push(v);
      else if (k === "sitemap") maps.push(v);
    }
  } catch (e) {}
  return { dis, maps };
}

// ---- sitemap ----
async function sitemapUrls(start, depth = 0, seen = new Set()) {
  if (seen.has(start) || seen.size > 40) return [];
  seen.add(start);
  let x;
  try { x = await get(start); } catch (e) { return []; }
  if (!x) return [];
  const locs = [...x.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]\s]+)/g)].map((m) => m[1].replace(/&amp;/g, "&"));
  if (/<sitemapindex/i.test(x) && depth < 2) {
    // foretræk undersitemaps, der ligner opskrifter/indlæg
    const pref = locs.filter((u) => /recipe|opskrift|post|mad|madplan/i.test(u));
    const use = (pref.length ? pref : locs).slice(0, 25);
    const all = [];
    for (const u of use) all.push(...(await sitemapUrls(u, depth + 1, seen)));
    return all;
  }
  return locs;
}

// ---- JSON-LD Recipe ----
function ldRecipes(html) {
  const out = [];
  for (const m of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let j;
    try { j = JSON.parse(m[1].trim()); } catch (e) { continue; }
    const walk = (n) => {
      if (!n) return;
      if (Array.isArray(n)) return n.forEach(walk);
      if (typeof n !== "object") return;
      const t = [].concat(n["@type"] || []);
      if (t.includes("Recipe")) out.push(n);
      if (n["@graph"]) walk(n["@graph"]);
    };
    walk(j);
  }
  return out;
}

const recipesIn = (h) => { const a = ldRecipes(h); return a.length ? a : microRecipes(h); };
// ---- Mikrodata-reserve (itemprop="recipeIngredient") ----
const dec = (x) => String(x).replace(/<[^>]*>/g, "").replace(/&amp;/g, "&").replace(/&quot;/g, "\"").replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, " ").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).trim();
function microRecipes(html) {
  const ing = [...html.matchAll(/<(?:li|span|p|div)[^>]*itemprop=["']recipeIngredient["'][^>]*>([\s\S]*?)<\/(?:li|span|p|div)>/gi)].map((m) => dec(m[1])).filter(Boolean);
  if (!ing.length) return [];
  let name = (/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html) ||/<meta property=["']og:title["'] content=["']([^"']*)/i.exec(html) || [])[1];
  const tt = /itemprop=["']totalTime["'][^>]*?(?:content|datetime)=["']([^"']+)/i.exec(html) || /(?:content|datetime)=["'](PT[^"']+)["'][^>]*itemprop=["']totalTime/i.exec(html);
  const cat = (/itemprop=["']recipeCategory["'][^>]*>([\s\S]*?)<\//i.exec(html) || [])[1] || "";
  const im = /<(div|ol|ul)[^>]*itemprop=["']recipeInstructions["'][^>]*>([\s\S]*?)<\/\1>/i.exec(html);
  const instr = im ? im[2].split(/<\/p>|<\/li>|<br\s*\/?>/i) : [];
  return [{ recipeInstructions: instr, name: dec(name || "").replace(/\s*[|–]\s*[^|–]*$/, ""), recipeIngredient: ing, totalTime: tt ? tt[1] : "", recipeCategory: dec(cat) }];
}
function stepsOf(ri) {
  const o = [];
  const walk = (n) => {
    if (!n) return;
    if (typeof n === "string") { const t = dec(n); if (t) o.push(t); return; }
    if (Array.isArray(n)) return n.forEach(walk);
    if (n.itemListElement) return walk(n.itemListElement);
    if (n.text) { const t = dec(n.text); if (t) o.push(t); return; }
    if (n.name) { const t = dec(n.name); if (t) o.push(t); }
  };
  walk(ri);
  return o.map((t) => t.replace(/\s+/g, " ").trim()).filter(Boolean);
}
const iso = (s) => {
  const m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/.exec(s || "");
  return m ? (+(m[1] || 0)) * 1440 + (+(m[2] || 0)) * 60 + (+(m[3] || 0)) : 0;
};
const UNIT = { gram: "g", g: "g", kilo: "kg", kg: "kg", liter: "l", l: "l", dl: "dl", ml: "ml", cl: "cl", spsk: "spsk", tsk: "tsk", stk: "stk", dåse: "dåse", dåser: "dåse", fed: "fed", pakke: "pk", pk: "pk", glas: "glas", terning: "terning", terninger: "terning", bundt: "bundt", skive: "skiver", skiver: "skiver" };
const FR = { "½": "0,5", "¼": "0,25", "¾": "0,75" };
function ingLine(s) {
  s = String(s).replace(/ /g, " ").replace(/[½¼¾]/g, (c) => FR[c]).replace(/<[^>]*>/g, "").trim();
  if (!s) return "";
  let m = /^(\d+(?:[.,]\d+)?)\s*[-–]\s*\d+(?:[.,]\d+)?\s+(.*)$/.exec(s);
  if (m) s = m[1] + " " + m[2];
  m = /^(\d+)\/(\d+)\s+(.*)$/.exec(s);
  if (m) s = (Math.round((m[1] / m[2]) * 100) / 100).toString().replace(".", ",") + " " + m[3];
  m = /^(\d+(?:[.,]\d+)?)\s+(\S+)\s+(.*)$/.exec(s);
  if (m) {
    const u = UNIT[m[2].toLowerCase()];
    if (u) return m[1] + " " + u + " " + m[3].replace(/\s*\(.*\)\s*$/, "");
  }
  return s.replace(/\s*\(.*\)\s*$/, "");
}
const txt = (v) => [].concat(v || []).map((x) => (typeof x === "string" ? x : x && x.name) || "").join(", ");
function toRecipe(r, url, src) {
  const name = String(r.name || "").replace(/<[^>]*>/g, "").trim();
  const ing = (Array.isArray(r.recipeIngredient) ? r.recipeIngredient : []).map(ingLine).filter(Boolean);
  if (!name || !ing.length) return null;
  const mins = iso(r.totalTime) || iso(r.prepTime) + iso(r.cookTime);
  const cat = (txt(r.recipeCategory) + " " + txt(r.keywords) + " " + txt(r.recipeCuisine)).toLowerCase();
  const all = (name + " " + (r.description || "") + " " + cat).toLowerCase();
  const notDinner = /dessert|kage|bagværk|morgenmad|brunch|snack|drik|cocktail|småkager|slik|marmelade|dressing|smoothie|brød|boller/.test(cat + " " + name.toLowerCase()) && !/aftensmad|hovedret|middag/.test(cat);
  return {
    i: crypto.createHash("sha1").update(url).digest("hex").slice(0, 10), t: name, m: mins > 0 ? mins : 45,
    c: notDinner ? 0 : 1, k: /børn|barn|unger|børnevenlig|familie/.test(all) ? 1 : 0, g: ing.join("\n"), p: stepsOf(r.recipeInstructions).join("\n"), u: url, s: src,
  };
}

(async () => {
  const sources = [], seenSrc = new Set();
  const add = (s) => {
    if (s && s.url && /^https?:\/\//i.test(s.url) && !seenSrc.has(s.url)) {
      seenSrc.add(s.url);
      sources.push({ url: s.url.trim(), name: (s.name || new URL(s.url).hostname.replace(/^www\./, "")).trim() });
    }
  };
  try { (JSON.parse(fs.readFileSync(__dirname + "/sources.json", "utf8")).sources || []).forEach(add); } catch (e) {}
  try { JSON.parse(process.env.EXTRA_SOURCES || "[]").forEach(add); } catch (e) {}
  if (process.env.FIREBASE_URL && process.env.FIREBASE_ROOM) {
    try {
      const u = process.env.FIREBASE_URL.replace(/\/+$/, "") + "/madplan/" + encodeURIComponent(process.env.FIREBASE_ROOM) + ".json";
      const d = JSON.parse(await get(u)); if (!d) throw new Error("rummet er tomt endnu (slå deling til i madplanen)");
      const st = JSON.parse(d.json);
      (st.sources || []).forEach(add);
      console.log("Kilder fra madplanen:", (st.sources || []).length);
    } catch (e) { console.log("Kunne ikke læse kilder fra madplanen:", e.message); }
  }
  if (!sources.length) { console.log("Ingen kilder. Intet at gøre."); return; }

  let recipes = [], cache = { done: [] };
  try { recipes = JSON.parse(fs.readFileSync(OUT, "utf8")); } catch (e) {}
  try { cache = JSON.parse(fs.readFileSync(CACHE, "utf8")); } catch (e) {}
  const done = new Set(cache.done);
  const names = new Set(sources.map((s) => s.name));
  recipes = recipes.filter((r) => names.has(r.s)); // fjern opskrifter fra kilder, der ikke længere er på listen

  // Opskrifter hentet før trinene blev med: hent siden igen og tilføj fremgangsmåden (højst 400 pr. kørsel)
  let filled = 0;
  for (const r of recipes) {
    if (r.p !== undefined || !r.u || filled >= 400) continue;
    try {
      const h = await get(r.u);
      const f = h ? recipesIn(h).map((x) => toRecipe(x, r.u, r.s)).filter(Boolean)[0] : null;
      r.p = f ? f.p : "";
      filled++;
    } catch (e) {}
    await sleep(250);
  }
  if (filled) console.log("Fremgangsmåde tilføjet til", filled, "ældre opskrifter");

  for (const src of sources) {
    let origin;
    try { origin = new URL(src.url).origin; } catch (e) { continue; }
    const rb = await robots(origin);
    const allowed = (u) => { const p = new URL(u).pathname; return !rb.dis.some((d) => (d !== "/" ? p.startsWith(d) : true)); };
    let urls = [];
    if (/\.xml(\.gz)?$/i.test(src.url)) urls = await sitemapUrls(src.url);
    else {
      // en enkelt opskriftsside?
      let single = false;
      try {
        const h = await get(src.url);
        if (h) {
          const f = recipesIn(h).map((r) => toRecipe(r, src.url, src.name)).filter(Boolean);
          if (f.length) { recipes = recipes.filter((r) => r.i !== f[0].i); recipes.push(f[0]); done.add(src.url); single = true; console.log(src.name + ": 1 opskrift fra siden"); }
        }
      } catch (e) {}
      if (single) continue;
      const maps = rb.maps.length ? rb.maps : [origin + "/sitemap.xml"];
      for (const m of maps.slice(0, 3)) urls.push(...(await sitemapUrls(m)));
    }
    urls = [...new Set(urls)].filter((u) => {
      try { return new URL(u).origin === origin && !/\.(jpe?g|png|gif|webp|pdf)$/i.test(u) && !/\/(tag|tags|kategori|category|page|forfatter|author)\//i.test(u) && allowed(u); }
      catch (e) { return false; }
    });
    const todo = urls.filter((u) => !done.has(u)).slice(0, MAXNEW);
    let found = 0, scanned = 0;
    for (const u of todo) {
      scanned++;
      try {
        const h = await get(u);
        if (h) {
          const r = recipesIn(h).map((x) => toRecipe(x, u, src.name)).filter(Boolean)[0];
          if (r) { recipes = recipes.filter((x) => x.i !== r.i); recipes.push(r); found++; }
        }
        done.add(u);
      } catch (e) { /* prøves igen næste gang */ }
      await sleep(350);
    }
    console.log(`${src.name}: ${urls.length} adresser fundet, ${scanned} læst nu, ${found} nye opskrifter, ${urls.filter((u) => !done.has(u)).length} mangler til næste kørsel`);
  }
  fs.writeFileSync(OUT, JSON.stringify(recipes));
  fs.writeFileSync(CACHE, JSON.stringify({ done: [...done] }));
  console.log("I alt", recipes.length, "opskrifter i", OUT);
})().catch((e) => { console.error(e); process.exit(1); });
