# Data corrections

Manual corrections to stored research, with evidence. Each is a migration that addresses rows by exact external id. Changed and removed rows are first copied to `research_correction_archive`, so any correction can be undone.

## 2026-12-23 — migration 0025

Method: every stored day with deaths was compared with the text of its own sources. Where the sources had no toll, or an early one, the final toll was looked up; that page is attached to the attack as a source.

### Removed

| Rows | Problem | Evidence |
| --- | --- | --- |
| 17, 18, 19 Jan 2023 | Brovary helicopter crash stored as three attacks | https://koda.gov.ua/operatyvna-informacziya-shhodo-tragediyi-shho-trapylasya-v-misti-brovary/ |
| 4 Jun 2022, city | commemoration text about killed children, no attack on that date | https://koda.gov.ua/4-chervnya-v-ukrayini-vshanovuyut-pamyat-ditej-yaki-zagynuly-vnaslidok-rosijskoyi-agresiyi/ |
| 17 Sep 2023, oblast | grenade accident in Hnidyn | https://www.pravda.com.ua/news/2023/09/18/7420327/ |
| 18 Apr 2026, city | mass shooting | https://en.wikipedia.org/wiki/2026_Kyiv_shooting |
| 11 Dec 2026, city | car explosion; the mayor said it was not an attack on the city | https://t.me/vitaliy_klitschko/8422 |
| 25 and 27 Jun 2022, city | the 26 Jun strike again | https://koda.gov.ua/ukrayini-potribna-potuzhna-suchasna-protypovitryana-oborona-pro-cze-shhodenno-govorymo-z-partneramy-zvernennya-prezydenta-volodymyra-zelenskogo/ |
| 9 Oct 2022, oblast | the 10 Oct strike again | https://koda.gov.ua/sytuacziya-v-kyyivskij-oblasti-10-zhovtnya-stanom-na-14-45/ |
| 10 and 12 Aug 2024, oblast | the strike of the night of 11 Aug again | https://koda.gov.ua/nachalnyk-kyyivskoyi-ova-ruslan-kravchenko-pro-naslidky-nichnoyi-ataky-na-kyyivshhynu-12/ |
| 18 and 20 Jun 2025, city | the 17 Jun attack again; its sources moved to 17 Jun | https://www.pravda.com.ua/news/2025/06/18/7517616/ |
| 24 and 27 Oct 2025, city | the 26 Oct attack again | https://koda.gov.ua/tilky-za-odyn-czej-tyzhden-rosiyany-zastosuvaly-proty-ukrayiny-majzhe-1200-udarnyh-droniv-i-vzhe-50-raket-riznyh-typiv-zvernennya-prezydenta/ |
| 27 and 28 Nov 2025, oblast | the 29 Nov attack again | https://koda.gov.ua/mykola-kalashnyk-naslidky-rosijskoyi-ataky-zafiksovani-v-pyaty-rajonah-kyyivskoyi-oblasti/ |
| 26 Dec 2025, oblast | the 27 Dec attack again | https://koda.gov.ua/mykola-kalashnyk-naslidky-vorozhoyi-ataky-fiksuyutsya-u-shesty-rajonah-kyyivskoyi-oblasti/ |
| 29 and 30 Jan 2026, oblast | the Bilohorodka strike of 28 Jan again | https://koda.gov.ua/mykola-kalashnyk-unaslidok-ataky-krayiny-terorysta-postrazhdala-bilogorodska-gromada/ |
| 21 Feb 2026, oblast | the 22 Feb attack again | https://koda.gov.ua/naslidky-vorozhoyi-ataky-zafiksovano-u-pyaty-rajonah-kyyivshhyny-ye-zagyblyj-ta-postrazhdali/ |
| 23 May 2026, city and oblast | the curated 24 May attack again | https://koda.gov.ua/vnaslidok-odniyeyi-z-najmasovanishyh-kombinovanyh-atak-za-ostannij-chas-na-kyyivshhyni-poshkodzheno-110-obyektiv/ |
| 4 and 5 Jul 2026, oblast | the Vyshneve strike of 6 Jul again | https://www.pravda.com.ua/eng/news/2026/07/06/8042582/ |
| four rows of 29 Sep 2026, oblast | the child killed in Vyshhorod on 30 Sep | https://www.pravda.com.ua/news/2026/09/30/8055698/ |
| three rows of 27 Sep and three of 22 Nov 2026, oblast | Vyshneve and Dymer strikes stored under other raions | correct rows exist in Buchanskyi and Vyshhorodskyi raions |

### Tolls corrected (killed / injured)

| Date and area | Was | Now | Evidence |
| --- | --- | --- | --- |
| 17 Jun 2025, city | unknown | 28 / 142 | https://koda.gov.ua/prezydent-ushanuvav-pamyat-lyudej-yaki-zagynuly-vid-rosijskogo-obstrilu-kyyeva/ |
| 27 Sep 2025, oblast | 0 / 19 shown | 0 / 30 | https://koda.gov.ua/mykola-kalashnyk-na-kyyivshhyni-tryvaye-likvidacziya-naslidkiv-vorozhoyi-masovanoyi-ataky/ |
| 29 Nov 2025, oblast | unknown | 1 / 14 | https://koda.gov.ua/mykola-kalashnyk-naslidky-rosijskoyi-ataky-zafiksovani-v-pyaty-rajonah-kyyivskoyi-oblasti/ |
| 27 Dec 2025, oblast | unknown | 1 / 7 | https://koda.gov.ua/mykola-kalashnyk-naslidky-vorozhoyi-ataky-fiksuyutsya-u-shesty-rajonah-kyyivskoyi-oblasti/ |
| 25 Sep 2026, city | unknown | 7 / 59 | https://interfax.com.ua/news/general/1210215.html |
| 27 Sep 2026, oblast | 1 / 3 | 3 / 8 | https://www.pravda.com.ua/news/2026/09/28/8055314/ |
| 28 Sep 2026, city | 1 / 1 | 2 / 26 | https://interfax.com.ua/news/general/1211297.html |
| 28 Sep 2026, oblast | 3 / 8 (27 Sep) | 0 / 2 | https://www.pravda.com.ua/news/2026/09/29/8055521/ |
| 30 Sep 2026, city | unknown | 3 / 5 | 3 killed: https://www.pravda.com.ua/news/2026/09/30/8055735/ ; 5 injured: https://kyiv.tsn.ua/kyiv/rf-masovano-atakuvala-kyyiv-raketamy-ta-dronamy-spalakhnuly-pozezi-zrosla-kilkist-zahyblykh-motoroshni-foto-3178295.html |
| 30 Sep 2026, oblast | 0 / 3 | 1 / 9 | Vyshhorod 1 / 3, Brovary 0 / 4, Obukhiv 0 / 1, Boryspil 0 / 1, from the stored sources |
| 8 Oct 2026, oblast | 0 / 4 | 1 / 9 | https://koda.gov.ua/u-buchanskomu-rajoni-ryatuvalnyky-vyyavyly-tilo-zhinky-pid-chas-rozboru-zavaliv-skladskyh-prymishhen-pislya-vorozhoyi-ataky/ ; https://koda.gov.ua/vnaslidok-vorozhyh-atak-za-mynulu-dobu-v-pyaty-rajonah-kyyivshhyny-travmovano-devyatoh-lyudej/ |
| 10 Oct 2026, oblast | 4 / 4 | 0 / 4 | four injured, copied into killed by the model: https://koda.gov.ua/vorog-prodovzhuye-atakuvaty-kyyivshhynu-udarnymy-dronamy-za-dobu-postrazhdaly-chetvero-lyudej/ |
| 12 Oct 2026, city | 2 / 7 | 2 / 11 | https://zmina.info/news/u-kyyevi-vnaslidok-ataky-drona-zagynula-zhinka-shhe-11-lyudej-zaznaly-poranen/ |
| 12 Oct 2026, oblast | 1 / 2 | 1 / 3 | https://koda.gov.ua/na-kyyivshhyni-za-dobu-odna-lyudyna-zagynula-shhe-troye-otrymaly-travmy-vnaslidok-vorozhyh-atak/ |
| 13 Oct 2026, city | 1 / 4 | 3 / 25 | https://armyinform.com.ua/2026/10/14/balistyka-na-kyyiv-vorog-atakuvav-stolyczyu-hronika-obstriliv/ |
| 14 Oct 2026, city | 2 / 20 | 2 / 11 | 5 / 36 for both nights (https://lb.ua/society/2026/10/14/773216_rosiya_znovu_atakuvala.html) minus the evening of 13 Oct |
| 19 Oct 2026, oblast | 1 / 10 | 4 / 25 | Obukhiv district 3 / 6 (https://www.pravda.com.ua/news/2026/10/20/8058839/) and Irpin 1 / 19 (https://koda.gov.ua/v-irpeni-vnaslidok-vorozhoyi-ataky-postrazhdaly-17-lyudej-sered-nyh-8-ditej/) |
| 20 Oct 2026, city | unknown | 1 / 21 | https://interfax.com.ua/news/general/1223541.html |
| 20 Oct 2026, oblast | 3 / 4 | 3 / 12 | https://koda.gov.ua/troye-zagyblyh-i-12-postrazhdalyh-naslidky-vorozhoyi-ataky-na-kyyivshhyni/ |
| 21 Oct 2026, city | unknown | 2 / 2 | https://suspilne.media/kyiv/1432729-rosia-atakuvala-kiiv-dronami-u-svatosinskomu-rajoni-zaginuli-dvoe-ludej/ |
| 12 Nov 2026, city | unknown | 1 / 5 | https://www.slovoidilo.ua/2026/11/12/novyna/suspilstvo/vorozhyj-dron-vluchyv-devyatypoverxivku-kyyevi-spalaxnula-pozhezha-ye-poraneni |
| 17 Nov 2026, city | unknown | 2 / 1 | https://www.pravda.com.ua/news/2026/11/17/8063228/ |
| 19 Nov 2026, city | 1 / 1 | 1 / 5 | https://suspilne.media/kyiv/1455038-zaginula-ludina-e-travmovani-nadvecir-rosiani-znovu-atakuvali-kiiv/ |
| 22 Nov 2026, oblast | 2 / 4 | 15 / 40 | 14 / 40: https://www.pravda.com.ua/news/2026/11/23/8064175/ ; 15th death in hospital: https://www.44.ua/news/4183597/perezila-22-godini-pid-zavalami-ale-pomerla-pisla-poratunku-tragedia-na-kiivsini |
| 1 Dec 2026, city | unknown | 5 / 64 | https://my.ua/uk/news/cluster/2026-12-01-kilkist-postrazhdalikh-vid-ataki-rf-po-kiievu-zrosla-do-64-zaginuli-5-liudei-natspolitsiia |
| 2 Dec 2026, city | 3 / 5 | 10 / 59 | https://www.pravda.com.ua/news/2026/12/04/8066022/ |
| 4 Dec 2026, city | unknown | 2 / 12 | https://glavcom.ua/kyiv/news/ataka-na-kijiv-1160147.html |
| 5 Dec 2026, city | 6 / 6 | 0 / 6 | the source says six injured: https://t.me/vitaliy_klitschko/8371 |
| 10 Dec 2026, city | 4 / 4 | 0 / 4 | https://www.pravda.com.ua/news/2026/12/10/8067171/ |

### Tolls set to unknown

- 24 Jan 2024, city: 18 / 130 is the nationwide toll (https://www.radiosvoboda.org/a/news-zelenskyi-udar-rf-zahybli/32788898.html).
- 29 Sep 2026, city: the two deaths belong to 28 or 30 Sep; the stored sources state no toll for 29 Sep.
- 13 Oct, 23 Nov and 24 Nov 2026, oblast: the previous strike's victims.
- 16 Oct 2026, oblast: two injured on the previous day were stored as 2 / 2.
- 25 Nov 2026, city: the four injured are part of the seven stored for 26 Nov.

### Known limits

- 2 Dec 2026: sources disagree. Ukrainska Pravda and the Interior Ministry give 10 killed; the mayor's total of 14 for 2 and 3 December implies 9 (https://t.me/vitaliy_klitschko/8352).
- 22 Nov 2026: the 40 injured were published before one of them died, so killed plus injured counts that person twice.
- Historical searches of 2022–2025 ran with the text limit bug described in `docs/BACKFILL_PROCESS.md`; those years are incomplete.

## 2026-12-23 — migration 0026

Found while checking production after migration 0025.

- **29 Sep 2026.** The repeated historical search read the articles of 30 September and stored their strikes under the 29th. Five such incidents were removed, and the city and oblast tolls of 29 September set to unknown. The articles say "у ніч на середу, 30 вересня": https://www.pravda.com.ua/news/2026/09/30/8055698/ and https://www.pravda.com.ua/news/2026/09/30/8055695/
- **Eleven incidents moved by one day**, because their only stated date is the neighbouring one, for example https://www.pravda.com.ua/news/2026/11/12/8062474/ ("Впродовж доби 11 листопада").
- **12 Nov 2026, oblast.** The two firefighters were killed on 11 November (same article) and are counted there; 12 November is unknown.

The collector now compares the model's date with the date the article states (`shared/stated-event-date.mjs`).

## 2026-12-23 — migration 0027

Found when the repeated historical search of 24 Sep – 16 Dec 2026 finished.

- **2 Dec 2026, oblast: 1 / 3, not 1 / 10.** The ten injured in Fastiv district belong to 3 December ("Внаслідок російської атаки 3 грудня"): https://www.pravda.com.ua/news/2026/12/03/8065829/. For 2 December: https://koda.gov.ua/na-kyyivshhyni-vnaslidok-vorozhoyi-ataky-zagynula-lyudyna-shhe-troye-distaly-poranennya/
- **25 and 26 Nov 2026, city: one strike, seven injured.** It began late on 25 November and the alert ended after midnight; it was counted as four and seven: https://www.pravda.com.ua/news/2026/11/26/8064717/. The seven are now on 25 November, which replaces the decision in migration 0025.
- **30 Nov, 9 Dec and 10 Dec 2026.** Strikes of 1, 10 and 11 December stored a day early as well: https://koda.gov.ua/u-vyshgorodskomu-rajoni-vnaslidok-vorozhoyi-ataky-zagynuv-cholovik/ , https://www.pravda.com.ua/news/2026/12/10/8067171/ , https://www.pravda.com.ua/news/2026/12/11/8067205/

A historical search now skips an event whose articles are already cited by the next day's attack.

## 2026-12-23 — migration 0028

Found by searching the news for dates where the collector returned nothing.

- **22 Dec 2026, city: 2 / 18, not 1 / 14.** State Emergency Service: https://hromadske.radio/news/2026/12/23/ataka-na-kyiv-kilkist-zahyblykh-zrosla-do-2-shche-18-liudey-postrazhdaly
- **2 Dec 2026, oblast: 1 / 5, not 1 / 3, and 3 Dec 2026, oblast: 1 / 17, not 1 / 13** (Fastiv district 10, Vyshhorod 3, Bucha 4): https://lb.ua/society/2026/12/03/785543_ataka_droniv_kiyivschini_ie.html
- **3 Oct 2026, city: attack added.** Its first source link was wrong; see migration 0029.

Known limit: the regional police later gave 25 injured (https://mykyivregion.com.ua/news/ataka-droniv-na-kiyivshhinu-zaginula-32-ricna-zinka-sered-25-postrazdalix-troje-ditei), without naming the day, so 3 December keeps the 17 that are dated.

## 2026-12-23 — migration 0029

- **3 Oct 2026, city: 0 / 2, not unknown.** The link that migration 0028 stored opens a general news list, so it was removed. Mayor Klitschko gave two injured: https://www.slovoidilo.ua/2026/10/03/novyna/suspilstvo/rankovyj-udar-po-pivnichnomu-mostu-kyyevi-nazvaly-kilkist-postrazhdalyx
- **19 Oct 2026, oblast: 4 / 27, not 4 / 25.** Regional police, morning of 20 October: https://suspilne.media/kyiv/1431883-na-kiivsini-protagom-dobi-vnaslidok-ataki-rf-zaginulo-cetvero-ludej/
- **22 and 23 Dec 2026, city: checked, not double-counted.** 2 / 18 is the night toll; 6 / 14 is the daytime toll: https://www.pravda.com.ua/news/2026/12/23/8069165/
- **Hostomel, four injured: stays on 2 Oct 2026.** The strike was in the evening of 2 October; reports of 3 October repeat it: https://rayon.in.ua/news/1106137-rosiiska-ataka-na-kiyivshhinu-u-gostomeli-postrazdali-cetvero-liudei-sered-nix-ditina
