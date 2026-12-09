# Natlige tilbud til madplanen (uden Claude)

Dette lille program henter tilbud fra Rema 1000, Netto, SuperBrugsen, Kvickly, Meny og 365discount hver nat
og lægger dem i filen `offers.json`. Madplanen læser filen, så tilbuddene er friske uden Claude.

## Opsæt (cirka 10 minutter)
1. Opret en gratis konto på github.com, hvis du ikke har en.
2. Opret et nyt arkiv (repository). Kald det fx `madplan-tilbud`. Vælg **Public** (offentligt). Her ligger kun tilbud, ingen persondata.
3. Upload alle filer i denne mappe til arkivet, inklusive mappen `.github` (den kan være skjult). Det nemmeste er knappen *Add file, Upload files* og at trække hele mappen ind.
4. Gå til fanen **Actions**, og tryk på at slå workflows til, hvis GitHub spørger.
5. Vælg workflowet **Hent tilbud**, og tryk **Run workflow** for at prøve det med det samme. Efter en minut skal der komme en ny version af `offers.json` i arkivet.
6. Kopiér adressen til filen: åbn `offers.json` i arkivet, tryk **Raw**, og kopiér adressen. Den ser sådan ud:
   `https://raw.githubusercontent.com/DIT-BRUGERNAVN/madplan-tilbud/main/offers.json`
7. Åbn madplanen, gå til fanen **Butikker**, find «Automatiske tilbud uden Claude», indsæt adressen, og tryk **Brug adressen**.

Herefter kører GitHub programmet af sig selv hver nat omkring kl. 01.00 dansk tid. GitHub kan forsinke planlagte kørsler med nogle minutter.

## Rema 1000s normalpriser
Natjobbet (`fetch-prices.js`) henter også Rema 1000s normalpriser fra deres webshop og opdaterer Rema 1000-delen af `priser.json`. Madplanen bruger dem til prisskønnet på indkøbssedlen.
- Programmet opdaterer de varer, der allerede står under Rema 1000 i `priser.json`. Det finder dem på navn og pakkestørrelse.
- Er en vare udgået, beholdes den gamle pris, og det står i loggen under Actions.
- Går hentningen galt, eller findes under halvdelen af varerne, skrives filen ikke, og de gamle priser bliver stående.
- Webshoppens vareliste er ikke officielt dokumenteret og kan ændre sig.

## Flere butikker
Butikker, du taster ind i madplanens fane Butikker, bliver hentet automatisk, hvis du har oprettet hemmelighederne `FIREBASE_URL` og `FIREBASE_ROOM` (se afsnittet om opskrifter) og bruger Firebase-deling. Ellers: tilføj butikkens navn til `stores.json`, fx `"Lidl": null`. Så slår programmet butikken op via navn. Navnet skal være det samme som i madplanen.

## Opskrifter fra egne sider
I madplanen, fanen **Opskrifter**, kan du tilføje opskriftssider under *Opskriftskilder*. Natjobbet (`fetch-recipes.js`) læser dem og skriver `recipes.json`, som madplanen henter fra samme sted som `offers.json`.
- Kilder kan også stå i `sources.json` i arkivet: `{"sources":[{"url":"https://www.eksempel.dk","name":"Eksempel"}]}`.
- For at jobbet selv kan se de kilder, du tilføjer i madplanen, skal madplanen bruge Firebase-deling (fanen Butikker). Opret så to hemmeligheder i GitHub (Settings, Secrets and variables, Actions): `FIREBASE_URL` (din Firebase-adresse) og `FIREBASE_ROOM` (dit rum-navn). Uden dem bruges kun `sources.json`.
- Programmet respekterer robots.txt, venter mellem hver side og henter højst 200 nye sider pr. kilde pr. nat. Store sider fyldes derfor op over flere nætter.
- Det virker kun på sider med opskrifter i standardformat (schema.org Recipe eller itemprop-markering). Sider, der indlæser opskrifterne med JavaScript, eller som blokerer robotter, virker ikke.

## Invitér andre
I madplanen, fanen Butikker, afsnittet «Live deling uden Claude», kan du skrive en mailadresse og trykke **Opret invitation**. Madplanen åbner en færdig mail i dit mailprogram med invitationskoden. Du sender den selv. Selve madplanen ligger ikke i dette arkiv. Her ligger kun natjobbet.

## Det skal du vide
- Tilbuddene hentes fra tilbudsavisernes offentlige API. Det er ikke officielt dokumenteret og kan ændre sig. Går hentningen i stå, beholder programmet de gamle tilbud og viser fejlen i Actions.
- Programmet kender 17 vare-grupper (kylling, hakket oksekød, kartofler, æg osv.). Andre tilbud bruges ikke i beregningen.
- Brug kun tilbuddene til eget forbrug.
