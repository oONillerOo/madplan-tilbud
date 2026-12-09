# Madplan: noter til Claude

Læs denne fil, før du ændrer noget i arkivet. Skriv al tekst til brugeren og i appen på dansk.

## Hvad arkivet er
- `index.html` er hele madplan-appen («Ugens Madplan»): én fil med HTML, CSS og JavaScript, uden byggetrin og uden pakker.
- Appen findes to steder, og **begge skal opdateres**, når `index.html` ændres:
  1. **Webudgaven uden Claude:** GitHub Pages fra `main`, https://oonilleroo.github.io/madplan-tilbud/. Pages bygger selv efter hvert push til `main` (workflowet «pages build and deployment»). Browsere kan vise en gammel kopi i op til 10 minutter. Bed brugeren genindlæse.
  2. **Udgaven i Claude:** et artifact, som brugeren ejer. Slug `11c926a2-f777-4a12-add7-94b06a658035` («Ugens Madplan»). Opdatér med `publish_files` (patch), `as: "index.html"` og stien til filen. Hent først den aktuelle version med `get_artifact` og brug den som `base_version`. Artifactet har sine egne kopier af JSON-filerne. Dem opdaterer natjobbet ikke.
- Brugeren vil have ændringer lagt på `main`, så de slår igennem hos alle, der bruger appen. Udvikl på den gren, sessionen angiver, og merge derefter ind i `main` og push.

## Natjob (GitHub Actions)
- `.github/workflows/tilbud.yml` kører hver nat cirka kl. 01 dansk tid og kan startes manuelt (workflow_dispatch). Det kører:
  1. `fetch-offers.js` → `offers.json`: tilbud fra tilbudsaviserne (squid-api.tjek.com) for butikkerne i `stores.json` plus butikker fra Firebase.
  2. `fetch-recipes.js` → `recipes.json` og `recipes-cache.json`: opskrifter fra brugerens kilder.
  3. `fetch-prices.js` → `priser.json`: Rema 1000s normalpriser fra webshoppens åbne vareliste (api.digital.rema1000.dk/api/v3: `departments`, derefter `departments/{id}/products`). Kun Rema 1000-delen ændres. Varer findes på navn og pakkestørrelse. Pakkestørrelsen (`k`) følger webshoppen, hvis den gamle ikke passer. Ved fejl, eller hvis under halvdelen af varerne findes, skrives filen ikke.
- `.github/workflows/paa-foresporgsel.yml` kører de samme trin, når nogen trykker «Opdater nu» i appen. Anmodningen ligger i Firebase.
- Starte en kørsel fra Claude: `gh api -X POST repos/oONillerOo/madplan-tilbud/actions/workflows/tilbud.yml/dispatches -f ref=main`. Find kørslen under `actions/workflows/tilbud.yml/runs` og loggen under `actions/jobs/{id}/logs`.
- Claudes sandkasse kan normalt ikke nå butikkernes sider. Test scripts med en falsk `fetch` (via `node -r mock.js`), og lad den rigtige test ske i Actions.
- Brug ikke butikkernes interne API-nøgler (fx Algolia-nøgler). Det er afvist før. Brug kun åbne endpoints uden nøgle.

## Datafiler
- `priser.json`: `{asOf, stores:{<butik>:{<varenøgle>:{n,k,p,c?,up?}}}}`. `p` er normalpris for én pakke, `k` er pakkestørrelse, `c` er et aktuelt tilbud `{f,t,p,l}`, og `up` er kommende tilbud. Kun Rema 1000 har `p`. De andre butikker har kun tilbud.
- `offers.json`: `{fetched, stores, entries:[{store,g,label,price,amt,from,to}]}`. `g` er en varegruppe fra `G` i både `fetch-offers.js` og `index.html`. De to lister skal passe sammen.
- `mambeno.json`, `steps.json`, `recipes.json`: opskrifter og fremgangsmåder.

## Vigtige steder i index.html
Søg efter navnene. Linjenumre flytter sig.
- Tilstand: `S={weeks,custom,ov,prefs,sources}`, gemt i localStorage og delt live via Firebase/Claude (`persist()`). Opskriftsrettelser ligger i `S.ov[id]`: `hidden` (skjult) og `nosug` (krydset fra forslag).
- `recipes()` samler alle opskrifter (cache i `RC`, sæt `RC=null` efter ændringer). `byId(id)` finder én.
- Forslag: `eligible(k,exclude,long,kid)` → `pick(k,exclude,long,main,kid)`. Udelukker `nosug`, retter fra nabouger og samme titel. `kidOf(d)` er standard `true`. `d.long` er standard `false`, altså højst 30 min. `refit(k,w,i)` foreslår en ny ret, hvis dagens ret ikke længere passer.
- Ugeplan: `vPlan(k)`. Boksen «Forslag for hele ugen» (`.weekopts`, handlingerne `wlong`/`wkid`) ændrer alle resterende dage. Hver dag har krydsene `long` og `kid` og knappen `nosugday` («Foreslå ikke igen»).
- Opskrifter: `vRecipes`, `recFilter`, `recCard`. Filtervariabler: `rq`, `rf`, `rt`, `rd`, `rk` og `rs` (alle/med/fra, dvs. krydset fra forslag).
- Indkøbsseddel: `vShop`, `shopping`, `optimise` (vælger butikker ud fra tilbud) og `priceInfo` (pris pr. vare). Rækkefølgen i `priceInfo`: tilbud i butikken, butikkens normalpris, Rema 1000s normalpris som skøn («ca.»), gennemsnitspris `G[].ref` × mængde, ellers ingen pris. `packs()`/`sizeOf()` regner antal pakker ud. Det samlede skøn vises i `totBox` og pr. butik.
- Handlinger: klik håndteres i `document.addEventListener("click", …)` via `data-act` på knapper. Kryds og felter håndteres i `"change"`-lytteren.

## Sådan tester du en ændring i index.html
Siden henter JSON-filer med `fetch`, så åbn den via Playwright med `page.route`, der serverer filer fra arkivet, ikke via file://. Opret ikke en baggrundsserver, det er blevet afvist. Eksempel:
```js
await page.route('http://madplan.test/**', r => { const f = path.join(REPO, new URL(r.request().url()).pathname);
  fs.existsSync(f) ? r.fulfill({ body: fs.readFileSync(f), contentType: f.endsWith('.json') ? 'application/json' : 'text/html' }) : r.fulfill({ status: 404, body: '' }); });
await page.goto('http://madplan.test/index.html');
```
Tryk «Foreslå ugens aftensmad», skift fane med `text=Indkøbsseddel` eller `text=Opskrifter`, og læs tilstanden med `page.evaluate(() => S.weeks[wkey(cur)])`. Tjek, at der ikke er fejl i konsollen.

## Ændringslog
- 2026-12-09: Indkøbssedlen viser et samlet prisskøn og et beløb pr. butik. Antal pakker regnes ud fra mængde og pakkestørrelse.
- 2026-12-09: Natjob `fetch-prices.js` henter Rema 1000s normalpriser. Prisforklaringen viser datoen fra `priser.json`.
- 2026-12-09: Opskrifter kan krydses fra forslag (opskriftskort, ugeplan, filter «Krydset fra forslag»).
- 2026-12-09: Tid (over 30 min) og børnevenlig kan vælges for hele ugen og pr. dag. Standard er børnevenlig og højst 30 min.

## Idéer, der ikke er lavet endnu
- Normalpriser fra andre butikker end Rema 1000. Ingen åben kilde er fundet.
- Tillæg på skønnet for dyrere butikker (fx Meny og Kvickly +10–15 %).
- Egne priser på varer, man ofte køber.
