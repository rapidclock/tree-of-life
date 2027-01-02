# Tree of Life

An interactive tree of all known life, living and extinct, from today back to the last shared ancestor about 4.2 billion years ago.

| Folder | What is in it |
| --- | --- |
| `site/data` | The tree: about 2.7 million organisms, 170,000 of them extinct. In `viruses`: all 17,554 species of viruses that have an official name |
| `site` | The website: plain files, no build step and no libraries. `index.html`, `css`, `js`, fonts and pictures |
| `pipeline` | Scripts that make the data from public databases, and the corrections made by hand. Start with [its README](pipeline/README.md) |
| `firestore.rules` | Who may read and write what in the database behind the sign-in |
| `tests` | Checks on the data, the facts, the facts about DNA, how alike genes are, the studies behind the facts, what changed on each branch, the pages, the search, the trace, the favorites, the tours, the viruses, the sign-in, the tree in 3D, the page itself and the page on a phone. Run `node --test tests/*.test.mjs` (tried with Node 22) |

To see the website on your own computer, run `python3 -m http.server 8000 --directory site` and open http://localhost:8000.

## How the website works

| File in `site/js` | What it does |
| --- | --- |
| `main.js` | Puts everything together: opening things, addresses, the loop that draws each frame |
| `tree-data.js`, `bytes.js` | Load the tree piece by piece and keep it in plain columns |
| `scale.js` | The time scale, how high up the tree a moment is, the periods of Earth's history, how ages are written |
| `camera.js`, `input.js` | Where the map is, from which side the tree is seen, and how mouse, trackpad, touch and keyboard move it |
| `scene.js`, `gl.js` | Choose which branches to draw, and draw them with WebGL 2 |
| `labels.js` | Names on the map |
| `timeline.js`, `sky.js` | The timeline on the right and the background |
| `search.js`, `spelling.js`, `everyday.js` | Search: finding names, the word that was meant if one is misspelled, and diseases and everyday words: see below |
| `finder.js`, `answers.js` | The search box, and what its list shows in which order |
| `landmarks.js` | The best-known names |
| `page.js` | The page of an organism or a group: pictures, introduction, facts, names, and the groups around and inside it |
| `facts.js`, `fossil-facts.js`, `units.js` | Load the facts that are kept on the site and put them into words |
| `studies.js` | Facts about well-known extinct organisms, and explanations of words, that were written by hand. They are in `site/data/studies.json`: see below |
| `dna.js`, `genome-map.js` | Facts about DNA, and the map that lights up where a genome has been read: see below |
| `alike.js`, `alike-box.js` | How alike the genes of two organisms are, and the box in the trace that says it: see below |
| `live/` | Everything that a page asks from other websites, one file for each: see below |
| `cards.js`, `words.js`, `about.js` | The texts on the map: the card of a group, dates and their sources, the About page |
| `changes.js` | What changed on the large branches, such as jaws or feathers: the marks on the map, and what the cards, the pages and the trace say about them. The texts are in `pipeline/curated/changes.json`: see below |
| `trace.js`, `trace-card.js` | Where the lines of up to five organisms or groups meet, and the panel that shows it |
| `tours.js`, `tour-card.js` | Guided tours: how their texts are read, and what they do on the page. The texts are in `site/data/tours.json` |
| `virus/` | The viruses: their own map, their cards and pages, and what connects them with the tree: see below |
| `favorites.js`, `favorites-card.js` | The organisms, groups and viruses that someone keeps, in categories, and the card with them |
| `door.js`, `account.js`, `firebase-config.js` | Signing in on the opening page, leaving and deleting the account, and everything that talks to Firebase |
| `settings.js`, `guest-list.js`, `delete-box.js` | The settings, which fill the screen: the account, and for the owner the guest list and TimeTree's dates. The box that asks twice before something is deleted |
| `timetree.js` | Lays TimeTree's dates over the tree, for approved people |
| `screen.js`, `sheet.js` | On a phone: what kind of screen it is, and the cards that a finger pulls up and down |

What the map promises:

- A solid point is a published date and names its source. A hollow, fainter point is a date that researchers calculated. Everything else says that there is no date, or that the dates disagree.
- If several studies date a split, the card says what each of them found.
- The line of an extinct organism ends at its youngest fossil. The bright part covers the time from its oldest to its youngest fossil.
- A dashed line is something whose exact place is not known here, only its larger group: many extinct organisms, and living species that come from a list of species. Its page says why.

- A picture or a text about something else than the page, such as the genus or a relative, says so.
- Every fact names its source. If sources disagree, the fact is left out. If nothing is known, the page says so or leaves the row out. Nothing is guessed.

The trace keeps these promises too. If the point where lines meet has no date, it says so and names the closest dates around it. An address such as `#trace/Panthera_leo.o563151/Panthera_tigris.o42314` opens a trace.

## What is open

What was opened stands out: a group with all of its branches, an organism with its line. The rest of the tree and its names step back, but can still be seen (`REST` in `main.js` and `focus` in `scene.js` say how bright they are). This lasts until the page is closed. If only the small card of a group is open, it lasts until the visitor leaves the group or presses Escape. A trace, a tour, the hosts of a virus, the map of the viruses and the map that shows whose genome has been read have their own light.

A name with a round sign brings the map back after the visitor has moved away: the last one in the path at the top left, the one on the card, and the title of a page (`center` in `main.js`). The page stays as it is.

## The tree in 3D

Today, the tree is seen from straight above: a round map. Further back in time the view leans, and the tree rises from its stem to a glowing circle, the moment shown. A group that is open is seen from above at any moment.

- **Height is time**, like the distance from the center. `heightOf` in `scale.js` rises fast at first, which makes the stem, and slowly at the end, which spreads the tree out.
- **How far the view leans** at a moment, and how large the tree is so that it fits on the screen, is in `posed` in `camera.js`. Close to a group, the height goes away and the flat map is left: see `NEAR` and `FAR` there.
- **Every place is worked out twice:** in `gl.js` to draw it, and in `camera.js` and `scene.js` to put names on it and to find what is under the pointer. Comments there name the function that has to do the same. If you change one, change the other.
- **Fainter does not mean less certain here.** Branches on the near side are fainter so that they do not hide the others. The stem fades out at its foot, because nobody knows exactly when life began.
- **The gestures stay the same** at any moment: dragging moves, scrolling and pinching zoom in on what is under the pointer, and only the timeline moves through time.

## Search

The search box finds organisms and groups by any of their names, viruses, and about 200 diseases, also if a word is misspelled.

- **Order:** how well a name fits and how well known the organism is are added up, see `FIT`, `KIND` and `renown` in `search.js`. How well known it is depends on the number of languages in which Wikipedia has an article about it. Wide groups are named after a few of their members, such as "Kangaroos, koala, possums and relatives". Such a name counts less, so that "possum" leads to the possums.
- **Misspelled words** are compared with the words that the names are made of, by their letters and by their sound. `COST` in `spelling.js` says how much each kind of mistake counts. Whole names are compared too: "empire" is far from "emperor", but "empire penguin" is close to "emperor penguin". Above a corrected spelling, the list always says "Did you mean …?". A word that is the name of something well known is only corrected if that leads to something well known too: "wheat flour" does not become "white four".
- **"Pine tree" and "maple leaf":** a word that only says what kind of thing is meant (`KINDS`), or which part of it (`PARTS`), is left out if the rest is the name of something much better known. Then the list says "Names with “pine”". The word stays if it belongs to the one before it: "bear berry" is not about bears. The list says the same if no name has all the words: "Nile hippopotamus" shows names with "hippopotamus".
- **A disease is not an organism,** and is never shown as one. It gets a sentence that says what causes it, with the source, and below it stand its organisms and viruses. If only a part of its name was typed, the list offers the name.

The diseases and the everyday words are in two tables, `diseases.csv` and `everyday_words.csv` in [`pipeline/curated`](pipeline/curated). To change or add one, edit the table and keep to these rules:

- Read the page of the source first. The sentence says no more than the page does, and keeps its "usually" and "most often". If no organism causes the disease, say so.
- Everyday words are common names, and a word is added only if the organism does not have it yet. There are no words for young animals, and no pet names. Most of them need no sentence. One is needed if the word misleads: "worm" is not one group.
- Write short sentences in everyday words.

Then run `node pipeline/everyday.mjs` and `node pipeline/spelling.mjs`, see [the pipeline](pipeline/README.md#search). `node --test tests/search.test.mjs` checks that both were run, that each word leads to its organisms, that every disease names its source, and that misspelled words lead to what was meant.

## Pages

The facts come with the site, in `site/data/facts`. [The pipeline](pipeline/README.md#facts) makes them. Everything else is asked from other websites when someone opens a page, each part on its own, so a page still works if one of them is down.

| File in `site/js/live` | What it asks |
| --- | --- |
| `wikipedia.js` | English Wikipedia for the introduction, Wikimedia Commons for the picture with its author and license |
| `inaturalist.js` | iNaturalist for more photos of living organisms |
| `gbif.js`, `map.js` | GBIF for the author of a name, the risk by the IUCN Red List, missing ranks, records on a map, and photos of finds |
| `fossils.js` | The Paleobiology Database for the places where fossils were found |
| `phylopic.js` | PhyloPic for a silhouette if there is no picture |
| `caption.js` | Nothing: it finds the place where a long caption or a long text about its author can end |
| `ask.js`, `md5.js` | Shared: asking, licenses, safe addresses and text |

- **Equal names:** the same name can belong to an animal and a plant. An answer counts only if a larger group around the name matches too.
- **Pictures** need an open license. Pictures under a license that forbids changes are not used, because the page crops them to fit.
- **Captions** from Wikimedia Commons are shown as people wrote them there. Nobody here has checked them, and the page says so below a long one. At first, a long one ends after a whole sentence, or with "…" if that is not possible. "Show more" opens all of it. The author, the license and the link are always there. A long text about the author ends after the year of a study, because all names stand before it, or after a whole sentence. Only a list of names with more than 400 characters ends between two of them. Marks that only lead to another page there, such as "(talk)", are left out.
- **Text from other websites** is never put into the page as it comes: only words, bold and italics are kept.
- **No keys and no accounts** are needed. These websites see the address of the visitor's connection and what they ask for. The Privacy text in `about.js` says so. Change it if you add another website.

## DNA

The pages tell what is known about the DNA of an organism: whether its genome is in the list of NCBI, where researchers make genomes public, how many letters and genes it has, its chromosomes, and since when. **DNA** at the lower left
lights up the tree where a genome is in that list, and plays the years since 1995. Traces, tours and the hosts of a virus light up alone, and it waits until they are closed. Only a stop of a tour that is about genomes shows it too. [The pipeline](pipeline/README.md#dna) makes the data, in `site/data/dna`, `dna.bin` and `dna.json`. These rules keep the words true:

- **"In NCBI's list", not "has been read".** Some genomes are only in other collections. So a page never says that nobody has read the genome of a species.
- **"Letters read" is not the size of the genome.** Parts that repeat many times are hard to read, so a genome in the list is often shorter than the real one. A size is shown only if somebody measured or estimated it, and the page says which of the two.
- **Estimates are never shown as measurements.** They come from the Darwin Tree of Life project, and only for animals without a genome in the list.
- **A species counts once.** It lights up with the first genome of any of its parts: the wolf with the dog. Strains and subspecies whose own species has no point on this tree, such as those of *E. coli*, light up too, but are counted apart.
- **About extinct species, only what a paper says.** Names in archives of DNA can be wrong. So the page tells what researchers read and what it showed, and names the paper behind each sentence. Many of these genomes are not in NCBI's list. Then the species stays dark on the map, and its page says so.

### How alike are their genes?

The trace has a box with this title wherever lines meet. [The pipeline](pipeline/README.md#how-alike-genes-are) works its percentages out from Ensembl's comparison of genes, in `site/data/alike` and `alike.json`. These rules keep the words true:

- **"Worked out from Ensembl" is in every box.** The percentages are not Ensembl's own, and the box explains how they are measured.
- **Genes are not the whole DNA.** A percentage for all of the DNA comes from a paper, which the box names. It is there only for the two species that the paper is about.
- **"Measured" only if Ensembl has compared both.** Otherwise close relatives stand in, and the box says "Probably", shows a range and tells how many relatives it is from. `tests/alike.test.mjs` tests how good these ranges are, and the box says that too.
- **It names what was compared,** if that is not the organism in the trace: the Siberian tiger for the tiger.
- **No number for what died out,** not even from relatives, unless its own genes are in Ensembl.
- **A higher number does not always mean a closer relative,** and a few points more or less say little. So the numbers are whole and say "about".

## Facts written by hand

[`site/data/studies.json`](site/data/studies.json) has facts about well-known extinct organisms, each written by hand from a published study. The top of `site/js/studies.js` explains each field. They come first on the page. The page of a genus also shows those of its best-known species, and a species those of the closest extinct group around it. To change a fact or add one, edit that file and keep to these rules:

- Read the passage in the study itself. The fact says no more than the passage does, and keeps its "about" and "probably".
- The size or weight of an extinct animal is an estimate. Say what it was worked out from, or that it is about one skeleton.
- If studies disagree, give both values and both studies, or leave the fact out.
- Look up whether the study was corrected or withdrawn later. The page of its DOI says so.
- Years in studies about the last ice age can be radiocarbon years, which are fewer than calendar years. Use only calendar years ("cal BP").
- Write short sentences in everyday words. Metric units come first, then American ones in brackets. The page adds the last period.

`words` in the same file explains a word in the introduction of a page, such as "protists" on the page of the eukaryotes. The introduction comes from Wikipedia and can change or be missing, so the explanation stands in a box of its own, below the first list of groups. If the word is in the introduction, it gets a "?" that opens the box. The rules above hold here too, and these:

- Write no numbers that come from the map, such as how many phyla there are. They change when the tree is built again.
- What a text says about the map must be true there. Add a check of it to the test.

`node --test tests/studies.test.mjs` checks that every organism is in the tree, that every text has its study, that both units mean the same, and that the explanation of the protists fits the map. If it fails after the tree was built again, read the text again too, not only the test.

## What changed on the large branches

A gold mark stands on a line where something new appeared, such as jaws, feathers or flowers. It leads to the page that tells about it. The small card of a group names what is new on its line, the page of an organism lists everything that changed on the way to it, and a trace says what changed before the lines parted and afterwards. There are no marks in the past, in a tour, at the hosts of a virus, and while the map shows whose genome has been read.

The texts are in [`pipeline/curated/changes.json`](pipeline/curated/changes.json), and [DATA.md](pipeline/DATA.md#changesjson) explains each field. To change one or add one, edit that file, run `node pipeline/changes.mjs`, and keep to these rules:

- A mark stands where published research places the change, which is often not the group that is known for it: feathers are older than birds. "Why here" says what this rests on, and `earlier` adds "or earlier" if the change may have begun before this piece of the line. Look at the line on the map too: which groups left it before the mark, and which ones after it? The test has a list of them.
- Say so if researchers disagree ("Not settled"), if a change was lost again ("Lost again"), or if something similar arose elsewhere (`too`).
- Read the passage in the study itself. The text says no more than the passage does, and keeps its "about" and "probably". If only the summary can be read, "(summary only)" goes behind the name of the study. Look up whether the study was corrected or withdrawn later.
- Dates come from these studies and from the Paleobiology Database. No date from TimeTree goes into the texts, and none that we worked out ourselves.
- Write short sentences in everyday words.

Changes on the same piece of a line share one mark, because nobody can say which one came first. If the two are not equally certain, the one that may be older stands before the other.

`node --test tests/changes.test.mjs` checks that every change stands between the groups that its text names, that every statement has its source, and that the file for the website is up to date.

## Guided tours

The six tours are in [`site/data/tours.json`](site/data/tours.json), and the top of `site/js/tours.js` explains each field. An address such as `#tour/life/5` opens a stop. To change a tour or add one, edit that file and keep to these rules:

- Every statement has a published source at its stop. What scientists do not agree on is in `unsure`.
- No date from TimeTree goes into the texts, because those are for approved people only. A stop about a split gives the address of the split, and the page reads its date from the map.
- What a stop lights up must have been there at the moment shown.
- The rest of the map is darkened while a stop lights something up, and most of all where the lines of what it lights up meet. A stop about more than that says `"bright": true`.
- Some numbers in the tour about DNA are also on the pages, such as how many species have a genome. When the data change, these numbers have to change too. A stop with `"genomes": true` lights up the genomes, like the button **DNA**.

`node --test tests/tours.test.mjs` checks that all addresses exist, that all sources are named, the second and third rule, and that the numbers in the tour about DNA are those of the data. `node --test tests/relation-page.test.mjs` opens every stop where lines meet on a computer and on a phone: no name may cover a lit line there or stand closer to another split than to its own.

## Viruses

Viruses did not come from one ancestor, so they are not on the tree. They have a map of their own. Each island is a realm, the widest group of viruses, and each star is one species. Inside an island, lines connect the groups that belong together. A small arrow in the upper corner and the menu on the name of the site lead from the tree to the viruses and back.

| File in `site/js/virus` | What it does |
| --- | --- |
| `side.js` | Puts everything together: opening a group or a page, the way from a virus to its hosts and from an organism to its viruses, addresses, clicks |
| `data.js`, `facts.js` | Load the lists, find things in them, and count |
| `map.js`, `camera.js` | The map: its names, what is under the pointer, what stands out, and where the view is |
| `paint.js`, `color.js` | Draw the map with WebGL 2, over the same sky as the tree |
| `sky.js` | The way between the tree and the islands |
| `threads.js` | The dotted lines from a virus to its hosts on the tree |
| `page.js`, `shape.js`, `about.js`, `places.js` | The cards and pages, the drawings of shapes, the part of the About window, and the menu on the name of the site |

| Address | What it opens |
| --- | --- |
| `#viruses` | The map of the viruses |
| `#viruses/Riboviria` | A realm, or any group down to a genus |
| `#viruses/Coronaviridae.ICTV19750006` | The same, found by the number of the group at ICTV. Favorites keep this address |
| `#virus/Lyssavirus_rabies` | The page of a species |
| `#virus/Lyssavirus_rabies.ICTV19710311` | The same page, found by the number of the species in the official list. Favorites keep this address |
| `#virus/Lyssavirus_rabies/hosts` | Its hosts on the tree. This also works for a group |
| `#viruses/in/Homo_sapiens.o770315` | The viruses found in an organism or a group of the tree |

What this part of the site promises:

- **The tree or the viruses, never both.** Side by side, they would look like one thing with two parts. Zooming out ends at the whole tree, or at all viruses. Both are there only for a moment, on the way from one to the other.
- **A solid line is descent, a dotted line is infection.**
- **No time.** The ages of these groups are poorly understood. No line and no distance on the map says when something split.
- **A record is not a proof.** Virus-Host DB also has infections from the laboratory, so a page says "recorded in". Only a page that was written by hand says what a virus infects. If nothing is recorded, that does not mean that there is no virus.
- **What was checked is told apart from what was not.** Pages that were not written by hand say so.

The viruses load by themselves shortly after the map has opened, or as soon as somebody asks for them. Without them, the tree works as always.

**Texts written by hand** are in [`site/data/viruses/texts.json`](site/data/viruses/texts.json): pages of well-known viruses, and what the members of the large groups have in common. [DATA.md](pipeline/DATA.md#the-viruses) explains each field. The rules for [facts written by hand](#facts-written-by-hand) hold here too, and these:

- Every statement names its sources, and the text says no more than they do.
- "All" is rarely true for a group of viruses. Count in the official list before you write it.
- The hosts on a written page are chosen and checked one by one, and then only these count, also on the page of the host. An organism that only brings the virus to others is `carries`, and one that is only thought to be a natural host is `maybe`.
- A drawing of a shape uses the size that is given on the same page, or the middle if the page gives a range. If the size varies a lot or is not given, the page is `unsized`, and says that the drawing is not to scale. Look for the size of the virus itself before you take the one of its family.
- A picture needs an open license. It goes into `site/img/viruses`, and a small square part of it, 120 pixels wide, into `faces.jpg`, which has room for 3 rows of 10. `face` is its place there, counted from 0. If a picture shows something else than the virus, such as the sick plant, `stands` says so first.
- After adding a host, run `node points.mjs` and `python3 virus_hosts.py` in `pipeline`, so that its place on the tree is known.

`node --test tests/viruses.test.mjs` checks the list, the map, the hosts and the sources. [The pipeline](pipeline/README.md#viruses) says where the lists come from, and what to do when a new official list comes out.

## Phones

The website is made for a computer first. A phone gets a simpler layout with the same content. All of its styles are in `site/css/phone.css`, which comes last, and `site/js/screen.js` repeats the two conditions:

- **Upright** (narrower than 760 pixels): search at the top, a menu at the lower edge, and the pages, the trace and the other cards come up from below. The timeline is a line. Its names and dates appear while a finger is on it.
- **On its side** (lower than 480 pixels): the layout of a computer, closer together.

Tablets have the layout of a computer. On every touch screen, two fingers zoom the map, and two quick taps on an empty place zoom in.

Google does not allow signing in from a page that is open inside another app, such as Instagram. The opening page says so if it recognizes one.

## Signing in

The map opens for people on a guest list, after they sign in with Google. That runs on [Firebase](https://firebase.google.com), on its free Spark plan. Keep it on Spark: without a card attached, going over a daily limit
pauses the site until the next day instead of costing money.

The sign-in is a door, not a safe: everything in `site` is public and can be read by anyone who knows how. What has to stay private is in the database, where [`firestore.rules`](firestore.rules) decides on Google's side who can read it.

Setting up a new project takes these steps, once, in the [Firebase console](https://console.firebase.google.com):

1. **Authentication > Sign-in method:** enable Google, and nothing else.
2. **Authentication > Settings > Authorized domains:** add the domain that the site is served from, and `localhost` to try it on your own computer.
3. **Firestore:** create the database (Standard edition, production mode), then paste `firestore.rules` into the **Rules** tab and press **Publish**.
4. **Firestore > Data:** start the collection `approved` with a document for the owner: its ID is the email address of the Google account in small letters, and it has a field `owner`, a boolean that is `true`.
5. **Project settings > Your apps:** add a web app and copy its settings into `site/js/firebase-config.js`. They are [meant to be public](https://firebase.google.com/docs/projects/api-keys): they name the project and give no access.

Day to day:

- **To add or remove a guest,** press the round button at the top right of the map, then **Settings**, as the owner. The site sends no email, so tell people yourself. The addresses belong only in the database, never in this repository.
- **A guest who was removed** is turned away by the database at once. A page that they are looking at closes within 5 minutes, and one in the background when they come back to it. Their favorites stay in the database and are there again if they are added again. Until then they can only delete them, together with their sign-in, on the opening page.
- **Who is an owner** can be changed only in the console, in the field `owner`. The website cannot do it, so nobody can make themselves an owner, and the owner cannot lock themselves out by mistake. The guest list can be changed in the console too: a guest is a document without fields, named with their address in small letters.
- **TimeTree's dates** are only for approved people, and TimeTree does not allow passing its data on. They are never in this repository. [MEMBERS.md](pipeline/MEMBERS.md) explains how the file is made. The owner adds it in the settings too.
- **If you change `firestore.rules`,** paste it into the Rules tab again. Changing the file here does nothing by itself.
- **Favorites** are one short text for each person, in the collection `favorites`. A change is made on what the database holds at that moment, so two devices do not undo each other's changes. Deleting a sign-in deletes them too. A virus or a group of viruses is kept with [its number at ICTV](pipeline/README.md#viruses), which stays the same when it gets another name, another rank or another place. If it is split, joined with another one or taken out of the official list, that number is gone. Then the card with the favorites says so, and the favorite stays until somebody removes it.
- **If you change what is stored,** change the Privacy text in `site/js/about.js` too.

## Publishing

`.github/workflows/site.yml` checks every pull request. A push to `main` is checked the same way and then published to GitHub Pages, at https://rapidclock.github.io/tree-of-life/. This needs one setting: **Settings > Pages > Source: GitHub Actions**.

## Tests

`tests/page.test.mjs`, `tests/opened-page.test.mjs`, `tests/organism-page.test.mjs`, `tests/trace-page.test.mjs`, `tests/tours-page.test.mjs`, `tests/relation-page.test.mjs`, `tests/tree-3d-page.test.mjs`, `tests/dna-page.test.mjs`, `tests/alike-page.test.mjs`, `tests/changes-page.test.mjs`, `tests/virus-page.test.mjs`, `tests/settings-page.test.mjs`, `tests/phone.test.mjs` and `tests/account.test.mjs` run in a real browser and need Playwright (`npm install --no-save playwright && npx playwright install chromium`). `tests/account.test.mjs` and `tests/rules.test.mjs` also need a pretend
Firebase on your own computer. It needs Java 21 or later:

```sh
npx firebase-tools@15.40.0 emulators:start --project demo-tree-of-life --only auth,firestore
```

What is missing is skipped. All dates from TimeTree in the tests are invented. No test asks Wikipedia or another website for texts and pictures: `tests/helpers/services.mjs` answers for them.

`tests/phone.test.mjs` emulates a phone: the size of its screen and its touch events. It still runs in Chromium on a computer, so look at larger changes on a real phone too, and on an iPhone in Safari.

## Sources

The data comes from the Open Tree of Life, the Paleobiology Database, the Catalogue of Life, Duke and others 2026, NCBI, Wikidata and GRIN Taxonomy.
`site/data/sources.json` lists them with their licenses, together with every study behind a published date. The facts of the pages come from 21 databases, listed with their licenses in `site/data/facts.json`, and from the studies named in `site/data/studies.json`. How alike genes are is worked out from Ensembl, see `site/data/alike.json`. What changed on each branch comes from the studies named in `site/data/changes.json`. The viruses come from the official list of the International Committee on Taxonomy of Viruses (CC BY 4.0), their hosts from Virus-Host DB (CC BY-NC-SA 4.0), and the written texts from the sources in `site/data/viruses/texts.json`. Some of the databases do not allow commercial use.
