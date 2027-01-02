# The data files

Everything the website loads is in `site/data`. `site/js/tree-data.js` reads it, in the browser and in Node.

| File | What it holds |
| --- | --- |
| `meta.json` | Version, totals, rank names, colors, the time scale, `late`: extinct organisms that the tree files list as living, and `fixed`: groups with a wrong rank or name |
| `landmarks.json` | About 8,700 well-known organisms and groups, and the pictures. The website keeps them in memory |
| `sources.json` | The data sources, every study behind a published date (`studies`: reference, link, year, id, short name for the cards), and the hand-checked key dates with their papers (`papers`: DOI and short citation) |
| `tree/N.bin` | A piece of the tree. File 0 holds the root and the largest groups. The others are loaded when a group is opened |
| `facts.json`, `facts/N.bin` | Facts for the pages of organisms and groups. `facts/N.bin` belongs to `tree/N.bin` |
| `dna.json`, `dna/N.bin`, `dna.bin` | Facts about DNA in the same form, and which organisms have a genome, for the map that lights up |
| `alike.json`, `alike/N.bin` | How alike the genes of two organisms are, for the trace |
| `viruses/map.json`, `viruses/hosts.json`, `viruses/texts.json` | The viruses: their groups and places on the map, the organisms that they were found in, and what was written by hand |
| `changes.json` | What changed on the large branches, such as jaws or feathers, and the studies behind it |
| `search.json` | For each start of a word, the search file that holds it |
| `search/N.bin` | Names, with the number of the point each one leads to |
| `everyday.json` | Diseases and everyday words: what the search box says about them, and the organisms and viruses that they lead to |
| `spelling.bin` | The words that the names are made of, to find the word that was meant if one is misspelled |

All `.bin` files are gzip files. Those in `facts` and `dna` hold plain text, see below. In the others is a row of part lengths (32-bit, little-endian), then the parts one after the other.
Numbers in the parts are "varints": 7 bits to a byte, lowest first, and the top bit says that more follows.

## Points

A **point** is an organism (a tip), a named group, or a split without a name. Each point has a **number**: its place when the
whole tree is read branch by branch, so the points inside a group are the numbers that directly follow it. Numbers change with each
new build. To keep an organism (a favorite, for example), keep its **id**, not its number. An id can go as well, if the same species was here twice. Then the other names
lead to the one that stays, so keep the name too. Ids come from three places, and `sourceId()` in `tree-data.js` writes them with a letter in front:

- `o563151` is an Open Tree id.
- `p54833` is a Paleobiology Database id. The flag `fossilId` is set.
- `cCTSGW` is an id of the Catalogue of Life. In the files it is a number from 1,000,000,000 on: 1,000,000,000 and the id read as a number in base 29, with the digits `23456789BCDFGHJKLMNPQRSTVWXYZ`. No id there
  begins with a 2, the zero among these digits, so nothing is lost.

Ages are in units of 100 years in the files and in millions of years in the reader.

The reader keeps what the map needs in columns, such as `tree.tips[p]`, where `p` is the row of a point that is loaded. `tree.number[p]` is its number, and `tree.locate(number)`
loads and returns the row. The rest comes from `tree.details(p)`.

| Field in the reader | Meaning |
| --- | --- |
| `name`, `rank`, `common`, `older` | Scientific name, rank, English names (the best one first), other scientific names, most of them former ones |
| `also` | Other groups that are the same point, because each has only one branch. Largest first |
| `nearly` | Groups that are not one branch in Open Tree, but nearly: `inside` is the share of the group that is here, `pure` the share of what is here that belongs to it, both in percent and at least 80. The daisy family is one. A point can have such a group and no name of its own |
| `page` | Title of the English Wikipedia page, or empty |
| `fame` | 0 to 255, from the number of Wikipedia languages. Used to order names |
| `kind`, `age` | The date of the split, see below |
| `life` | For extinct organisms: `first` and `last` (age of the oldest and of the youngest fossil, each as older and younger limit) and `finds`, the number of dated records |
| `uncertain` | 0 it is where the source puts it. 1 only its group is known: a fossil in a large group, or a living species or genus that came from a list. 2 the fossil is older than its group, so it was moved back along the line. 3 its group is not one branch. All but 0 are drawn with a dashed line |
| `line` | An extinct group on the line that leads to a living group |
| `ring` | Where the point is drawn, from 0 (center) to 1 (rim, today). In the file it is a place in time, 0 to 1. For points without a date this is **only a drawing position**, spaced evenly between dated points. It is not an estimate and must never be shown as an age |
| `end` | Where the last line inside ends: 1 is today, less for extinct organisms and groups with dated fossils |
| `tips`, `size`, `gone` | Organisms, points and extinct organisms inside |
| `late` | For an organism from the list `late`: what to say about it, and the source |

Flags: `extinct` 1, `form` 2 (a fossil named for one part only, such as a leaf or a tooth), `cross` 4 (a cross between species), `sample` 8 (a strain or
an unnamed sample, not a species), `unlisted` 16 (a living species with a name that neither the Catalogue of Life nor another list has), `fossilId` 32, `recent` 64 (died out after the year 1500, as the IUCN Red List says),
`doubt` 128 (the life span rests on unsure records only, a stray record was set aside, or more than 30 million years lie between two records).

## Dates

| `kind` | Meaning | What comes with it |
| --- | --- | --- |
| 0 | No date | `studies`, if studies date the split but none of their dates fits the splits and fossils around it |
| 1 | A key date, checked by hand | `key`: its place in `key_dates` in `sources.json` (what, oldest, youngest, kind, paper) |
| 2 | Published | `age` is the date that the map draws: the middle of the studies, or the closest date in their range that fits the splits and fossils around it. `studies`: what each study says, the oldest date first: `study` (its place in `sources.json`), `age`, and for a few `low` and `high`, the range that the study itself gives |
| 3 | Calculated by Duke and others 2026 | `age` only. Must look different from a published date |

`dated` in `meta.json` counts the splits of each kind. `unfit` in there is the number of splits without a date on the map for which there are studies.

**Life spans are not split dates.** They say when fossils were found. A species is at least as old as its oldest fossil and may be older.

## A tree file

Part 1 starts with the number of blocks, then for each block the number of branches and the number of points. A block holds the points below
one group: first its own branches, then the branches of those, and so on. Then, for all points in the file in that order:

2. the number of branches of each point
3. one state byte: bit 0 "the rest is in another file", bits 1 and 2 the kind of date, bits 3 and 4 `uncertain`, bit 5 `line`, bit 6 has a name, bit 7 has a life span
4. one byte of flags
5. the rank, one byte (named points only)
6. the fame, one byte (named points only)
7. for points with the rest in another file: tips, size, extinct, file, block
8. the drawing position, 16 bits (points with branches only)
9. dates. Kind 1: age, key. Kind 2: the age that the map draws (0 if none fits; the reader then gives the split the kind 0), number of studies, then for each study its place in `sources.json` × 4, plus a number that tells what follows: 0 nothing,
   because its age is the one that the map draws, 1 its age, 2 its age and the two limits of its own range, 3 these two limits only. Kind 3: age
10. life spans: youngest age of the last fossil, then the three steps up to the oldest age of the first one, then the number of finds
11. ids (named points only)
12. text, one line for each named point: name, common names, also, older names, page, nearly, with tabs between them. A point that only has `nearly` counts as named here, with an empty name and id 0

## A search file

Part 1 holds the number of groups and the size of each. Then for each entry: the step from the number before it, the rank, the fame, flags
(1 the name is not exactly one branch, 2 extinct, 4 sample), and a line of text: name, common names, older names.
In `search.json` a key is the start of a word. `key^` has only the best-known names, for short questions, and `key$` the names with exactly this word.

## meta.json: `placed`

Of the living members: `studied` have their place from a published study of relationships in Open Tree, and `unsure` are those whose `uncertain` is not 0. All others are where lists of species put them.

## changes.json

Made by `pipeline/changes.mjs` from `pipeline/curated/changes.json`, which is written by hand. `sources` has each source with its name and its address: a study by its DOI, or an entry of the Paleobiology Database. `list` has the changes, and `version` the version of the tree that the numbers belong to. In the texts, `*...*` is italic, and `[...](#...)` leads to an organism or a group. Behind each text stand the keys of its sources.

| Field | Value |
| --- | --- |
| `id`, `name` | A short word for the program, and the name on the map |
| `on` | In the file written by hand: the point that the line leads to, as an address. Two addresses mean the split where the lines of both part, for a point without a name. In the file for the website this is `at`, a number |
| `earlier` | `true` if the change may have begun before this piece of the line. The map says "or earlier" |
| `also` | Groups on the same line whose page and card tell about the change too, because people look for it there: hair on the page of the mammals, although it is older than them, or wings on the page of the insects, although the first insects had none. The page says which of the two it is |
| `short` | One short sentence for lists |
| `text` | What is new, and its sources |
| `facts` | `[label, text, sources...]`. The labels are "Why here", which every change has, "Oldest find", "Not settled" and "Lost again" |
| `lost` | `[group, sentence]`: groups behind the mark that lost it. The list on the pages in this group says so |
| `too` | `[group, name, text, sources...]`: something similar on another line, beside the mark, such as the threads of pterosaurs. The first sentence also stands alone, in lists |

## everyday.json

`words` has an entry for each disease and everyday word, made by `pipeline/everyday.mjs`:

| Field | Value |
| --- | --- |
| `word`, `also`, `find` | The main name, true second names ("lockjaw" for tetanus), and other words that should find it |
| `known` | How well known it is, as `fame` for organisms. Nearly all entries have the same value |
| `disease` | `true` for a disease |
| `parts` | What the list shows, part by part: `says` (sentences), `on` (organisms and groups by their scientific names), `viruses` (names in the official list), `source` and `page` (the name of the source and its address) |

An entry without `says` is simply one more name of its organisms. The file names no numbers of points, so a new build of the tree changes it only if an organism gets another name.

## spelling.bin

Three parts for the words in the order of the alphabet: how well known each one is (a byte from 0 to 15), how many letters it shares with the word before it (a byte), and the rest of its letters, one word per line.

## meta.json: `late`

Each entry is `[number, Open Tree id, text, source, life]`. The tree files list these organisms as living, but they are extinct. The reader marks them as extinct, counts them,
and ends their lines if `life` is given (`[oldest, younger limit, older limit, youngest, finds]`). The list comes from `pipeline/curated/extinct_late.csv`.

## meta.json: `fixed`

Each entry is `[number, id, rank, name]`. The tree files have a wrong rank for these groups, or none. `id` is an Open Tree id, or below zero for the Paleobiology Database. `rank` is a place in `ranks`, or -1 if the name does not
belong to this branch at all. The reader and the search apply it. The list comes from `pipeline/curated/groups_corrected.csv`.

## The facts

`facts.json` holds:

- `version`: the version of the tree that the facts belong to. The website refuses others
- `sources`: for each letter the name, use, license, address and citation of a source
- `areas`: Kew's codes for areas of plants, each as `[area, region, continent]`
- `uses`: the kinds of use of a plant
- `top`: like `in` below, for the whole tree

`facts/N.bin` has one line for each named point of `tree/N.bin` with facts: its row in that file, then the facts, with tabs between them. A fact is `key=` + letter of the source + value, such as `mass=c149000`. `tell()` in
`site/js/facts.js` puts them into words.

| Key | Value |
| --- | --- |
| `mass`, `maxmass` | Weight of a typical adult, or of the heaviest one, in grams |
| `body`, `maxlong`, `maxsvl`, `maxshell`, `maxstandard`, `maxfork`, `maxwide`, `maxmantle`, `maxcarapace`, `maxcarapacewide`, `maxbodylong` | Length in millimeters. The key says what was measured |
| `wings` | Wingspan of a butterfly in millimeters, `least-most` |
| `years` | Longest known life in years, then `w` in the wild or `c` in captivity |
| `food` | Birds and mammals: shares in percent, such as `warm90,fish10`. Reptiles: `animals`, `plants` or `both` |
| `feeds`, `eats`, `ate` | How a sea animal feeds, the plant family of caterpillars, the food of an extinct organism (`/` and a group: the source says it for that whole group) |
| `active` | `d` by day, `n` at night, `t` at dawn and dusk |
| `birth`, `pregnant`, `young`, `eggs`, `brood` | How the young come, days of pregnancy, young or eggs at a time, days until the eggs hatch |
| `home`, `env`, `water`, `zone`, `depth`, `moves`, `lived` | Where it lives. In `env`, `water` and `lived`: `l` land, `f` fresh water, `b` brackish water, `s` sea. `depth` is in meters |
| `form`, `climate`, `native`, `brought` | Plants: growth form, climate, codes of the areas where it is native, number of areas where people brought it |
| `use`, `poison` | Plants: uses as `kind:use`, and what the plant can poison |
| `shape`, `cell`, `air`, `warmth`, `found` | Microbes: shape, width x length of a cell in micrometers, oxygen, best temperature in °C, where they were found |
| `venom`, `danger` | Venomous, or how a sea animal can harm people |
| `by` | Who named it, for plants and fossils. For all others the website asks GBIF |
| `buried` | Extinct organisms: where the remains were buried, as codes such as `river,lake`, most frequent first. `most:` in front: at least three quarters of the places are of the first kind |
| `layers` | Rock formations of the finds with `;` between them, most frequent first. `+`: there are more |
| `type` | The fossil that the scientific name belongs to: `part\|state or province\|country`, each can be empty |
| `size` | Measured fossils with `;` between them, such as `skull.l:1355-1394x2`: the part, `l` long, `w` wide, `h` high or `d` across, millimeters, and how many were measured. `~` at the end: some values are averages |
| `way` | How a water animal lived, such as `bury`. `/` and a group: the source says it for that whole group |
| `eaten`, `moved`, `flew` | Food, movement and flight, worked out by researchers. `:` in `eaten` starts the evidence, such as `dung` |
| `weighs`, `weighs2` | Estimated weight: `grams/what it was worked out from`, or `least-most/…` for several animals. A number at the end is how many leg bones were measured. With `weighs2`, two sources differ and the page shows both |
| `page`, `pagefor`, `simple` | English Wikipedia article if the tree files have none or a wrong one (`-`: none), the name of what the article is about if that is another group, the article in simple English |
| `picture`, `picturefor` | File on Wikimedia Commons, and the name of what it shows if that is another group |
| `inat`, `link` | Id at iNaturalist, and at FishBase or SeaLifeBase |
| `pbdb` | Extinct species that have the number of another list on the tree: their number in the Paleobiology Database |
| `in` | Groups of a main rank directly inside this one, best known first: `number\|rank\|members\|extinct members\|fame\|name\|everyday name`, with `;` between them. `rank` counts from 0 (domain) to 6 (genus) |
| `cut` | If there are more than 400 of a rank, `in` lists only the best known. `rank:count` is how many there are |

## DNA

`dna.json` holds:

- `version`: the version of the tree that it belongs to
- `date`: the day of the newest genome in NCBI's list
- `living`, `seen`: how many living species the tree has, and how many of them have a genome in that list
- `people`: letters, genes and chromosomes of people, to compare with
- `start`: the years in `dna.bin` are counted from this one
- `sources`: for each letter the name, use, license, address, short citation (beside a fact) and full citation (`by`, in the credits)
- `papers`: DOI, then short citation, title and journal

`dna/N.bin` has the form of `facts/N.bin`. `tellDna()` in `site/js/dna.js` puts it into words. In the table, a letter in front of a value is its source: `G` NCBI, `V` Kew, `E` Genomes on a Tree, `J` a paper, `A`, `B` and `C` the collections of chromosome numbers.

| Key | Value |
| --- | --- |
| `entry` | The genome that the page shows: `entry in NCBI's list;level;other name;kind and name`. `level` is 0 or 1 in pieces, 2 put together into chromosomes, 3 read from end to end. `other name`: what NCBI calls the organism, if that is another name than here. The last part says what was read, such as `breed Hereford` or `strain S288C` |
| `letters` | How many letters were read. Missing if the entry holds both copies of each chromosome, or is much longer than the measured size |
| `genes` | Number of genes for proteins in NCBI's collection RefSeq. `;` and an entry: they were counted in this one, because RefSeq has no copy of the entry that the page shows, or only of an earlier version |
| `size` | Letters in one full set: measured (`V`, or `J` with `;DOI`), or estimated from sequencing (`E`) |
| `chromosomes` | Of an adult: `46`, `72-76` for a range, `24+` if at least one in ten papers says otherwise, `n7` for a moss, whose green plant has one set. An odd number of an animal is that of the males, which have one sex chromosome less |
| `first` | The year of the first genome in the list, or `year;DOI` (`J`) where a paper was earlier |
| `part` | The list has only an entry with a small part of the genome: this one. Then there is no `entry` |
| `told1`, `told2` … | What papers say about the DNA of an extinct organism, as rows in this order: `label;DOI;lead;text` (`J`). `lead` says what was read, in bold, and can be empty. `text` can hold more `;`, and its `*stars*` stand for the italics of names |

`dna.bin` has ten parts. Organisms are given by their numbers, as the steps between them. A year is one byte, counted from `start`. A living species has the year of its first genome, and that can be the one of a part of it: the wolf has the year of the dog.

1. living species with a genome, 2. their years
3. extinct species with a genome, 4. their years
5. strains, subspecies and other organisms below species that are not inside a species with a genome here, 6. their years
7. what each of those is, one byte: 0 a strain or sample, 1 a subspecies, 2 a variety, 3 a form
8. groups with a name that hold a living species with a genome, 9. how many living species each of them has
10. for each species of part 1, how many points it has inside

## How alike genes are

`site/js/alike.js` reads these files. `alike.json` holds:

- `version`: the version of the tree that it belongs to
- `release`, `month`: of Ensembl
- `source`: name, use, license, address, address of its page about the method (`method`), and the paper to cite (`by` in full, `short`, `doi`)
- `low`: a percentage. Below it, the number says little, and the files also have the shares of genes with a counterpart
- `genomes`: `[number, name, italic, fame, sets, parts]` for each organism, in the order of the numbers. `name`: what was compared, as the website writes it, and `italic` is 1 if that is a scientific name. `sets`: one bit for each set that holds it. `parts` is only there
  if Ensembl compares its sets of chromosomes one by one, and says how many these are
- `away`: `[number, number, ...]`: a species, and its strains in `genomes` that have another place on the tree
- `people`: the number of people
- `scale`: `[word, percent, number]`: others compared with people, for the scale in the box
- `closer`, `further`: the percentages of the rat and the dog, compared with people
- `whole`: `[number, number, percent, DOI]`: how much of the whole DNA of two species is the same, from a paper
- `papers`: DOI, then short citation, title and journal

`alike/N.bin` holds one set of Ensembl: 0 vertebrates, 1 insects, 2 protostomes, 3 plants, 4 fungi, 5 protists, 6 animals, 7 all life. Its members are in the order of `genomes`. The pairs are the first member with each later one, then the second with each later one, and so on. It has three parts:

1. the percentage of each pair, one byte. 0: no number, or an earlier set holds both, and the number is there
2. how many genes were compared, a varint for each pair with a number
3. for each pair below `low`: how many genes of the first and of the second have a counterpart in the other, in percent, one byte each

## landmarks.json

- `points`: `[number, rim, tips, fame, flags, rank, name, everyday names, other words that find it, oldest, youngest]`, best known first. `rim` is the place on the rim, counted in organisms.
  Flags: 1, 2 and 4 as in a search file, 8 a group, 16 the everyday names were picked by hand and replace those in the tree files.
- `pictures`: `[file, number, name, what it shows, author, license, page of the license, page of the picture, center x, center y, place in faces.jpg]`
- `ranges`: `[number, DOI, ...]`, the studies behind a fossil range that is not from the Paleobiology Database
- `mistaken`: numbers of fossil groups that have the fame and the Wikipedia page of a living group with the same name in the tree files

## The viruses

`site/js/virus/data.js` reads these three files. One unit of length is the room for one species. Places inside an island are counted from the middle of this island.

**`viruses/map.json`**, made by `pipeline/virus_map.py`:

| Field | Value |
| --- | --- |
| `release` | The official list that it belongs to |
| `realms` | `[name, species, radius, x, y, others]`. `x` and `y` are the point where its branches start. `others`: groups with the same members, each `[rank, name]`. The realm `?` holds what belongs to no realm |
| `places` | Where the middle of each island is, in a wide and in a tall window, and the `size` of all of them together |
| `groups` | The groups between realm and family: `[[[rank, name], ...], parent, realm, x, y]`. `parent` is a place in this list, or -1. Two ranks with the same members are one group with two names |
| `families` | `[name, realm, x, y, radius, species, parent, others, alone]`. Without a name: a genus that belongs to no family. `alone` is 1 for a subfamily that belongs to no family |
| `subfamilies` | Names |
| `genera` | `[name, family, x, y, radius, species, subfamily]`. `x` and `y` are counted from the middle of the family. `subfamily` is -1 if it belongs to none |
| `numbers` | The number at ICTV for every name in `realms`, `groups`, `families`, `subfamilies` and `genera`, in this order, each group with its other names after it. Without the letters `ICTV`, and with spaces between. What has no name here has no number. Favorites find a group by it, see [the README](README.md#viruses) |
| `genomes`, `origins` | The words of the official list for the genetic material, and for the kind of host. `(S)` means that the virus is only known from a sample |
| `at` | The place of each species: two 16-bit integers, little-endian, in units of 1/128, as base64 |
| `species` | One line for each, with tabs between: species, virus, short name, place in `genomes`, place in `origins`, GenBank numbers, number at ICTV. They stand in the order of the genera. Favorites find a species by its number |

A rank is a place in this list: kingdom, phylum, subphylum, class, order, suborder.

**`viruses/hosts.json`**, made by `pipeline/virus_hosts.py`:

- `version`: the version of the tree that the numbers belong to. `list` and `species`: the release of the official list, and how many species it has
- `hosts`: `[name, number at NCBI, number on the tree, how, more]`. The number on the tree is -1 if it is not there. `how` is a sum: 1 only its genus is on the tree, and `more` is the name of that. 2 the record names only a group, and `more` is its rank. 4 it is not one single branch on the tree
- `links`: one line for each species, in the order of `map.json`, with the places of its hosts in `hosts`

**`viruses/texts.json`**, written by hand:

- `sources`: `{ key: [name, address] }`
- `groups`: for a realm or another group, `short` (its best-known members, for the map), `says` (what it is) and `shares` (what its members have in common, `[text, [sources]]`). `{loose}` in a text is counted in the list: the species without a family
- `pages`: pages of viruses, the best known first:

| Field | Value |
| --- | --- |
| `species`, `name`, `also` | The official name, the name that people use, and other words that should find it |
| `wiki` | Title of the English Wikipedia article |
| `text`, `facts` | `[text, [sources]]` and `[label, text, [sources]]`. No source means the official list |
| `hosts`, `hostNote` | `[name, number at NCBI, how, source]`. `how`: empty, `carries` or `maybe`. And a remark about them |
| `shape` | For the drawing: what it looks like, width and height in nanometers as the page gives them (the middle of a range), and details, see `site/js/virus/shape.js`. With `unsized`, it is not to scale |
| `picture` | `file` in `site/img/viruses`, `face`: its place in `faces.jpg`, what it `shows`, `author`, `license`, `terms` (address of the license), `page` (where it is from), `at`: the part that must be seen. `stands`: what to say first if it does not show the virus. `looks: "whole"`: nothing of it may be cut off |

## TimeTree

TimeTree's dates are for approved people only and must never be written to this folder. The browser lays them over this tree after the sign-in. The file for that is described in [MEMBERS.md](MEMBERS.md). It
belongs to one version of this folder, so it has to be made again after every change here. On the website its dates have `kind` 4.
