# How the tree data is made

These scripts turn public databases into the files in `site/data`. The format of those files is in [DATA.md](DATA.md).

```
pip install numpy pandas pyarrow python-calamine pytest
python fetch.py            # downloads, about 9 GB. Two files need a hand, see the top of the script
./build.sh                 # about 35 minutes and 12 GB of memory
python -m pytest tests     # the rules, on small invented trees
node landmarks.mjs         # also a step of build.sh. Run it again after a change in its tables
node points.mjs && python facts.py   # also a step of build.sh. Run it again after a change of an everyday name, or in facts_left_out.csv, articles.csv or pictures_checked.csv: about 5 minutes and 7 GB
python dna.py              # also a step of build.sh. Run it again after a change in its tables, or for a newer list of genomes, see "DNA" below
python virus_hosts.py      # also a step of build.sh. Run it again after every change of the tree, see "Viruses" below: about 1 minute and 4 GB
node changes.mjs           # also a step of build.sh. Run it again after every change of the tree or of curated/changes.json: a few seconds
node everyday.mjs && node spelling.mjs   # the last step of build.sh. Run it again after every change of the tree, of a name or of its tables, see "Search" below: 10 seconds
node --test ../tests/data.test.mjs ../tests/site.test.mjs ../tests/facts.test.mjs ../tests/dna.test.mjs ../tests/alike.test.mjs ../tests/changes.test.mjs ../tests/viruses.test.mjs ../tests/search.test.mjs   # the finished files
```

| Step | Script | What it does |
| --- | --- | --- |
| 0 | `fetch.py` | Downloads |
| 1 | `fossils.py`, `finds.py` | Extinct species and their time ranges from the Paleobiology Database. `finds.py` corrects single finds first |
| 1 | `living.py`, `status.py`, `regroup.py`, `once.py`, `namesakes.py` | Living species from Open Tree. Corrects what hangs in a wrong group there (`regroup.py`), keeps each species once (`once.py`, and `namesakes.py` tells which species is meant if several got the same name), and takes out fossils and samples (`status.py` tells whether a species is alive) |
| 1b | `split_groups.py` | Named groups that are not one branch in Open Tree |
| 1c | `complete.py` | Living groups that Open Tree knows but leaves out, such as turret snails |
| 1d | `catalogue.py`, `lists.py`, `doubles.py` | Living species that the Catalogue of Life accepts and Open Tree does not have. `lists.py` reads the lists of species, and `doubles.py` tells whether a species is there already under another name |
| 2 | `duke.py` | Calculated dates from Duke and others 2026 |
| 3a | `dated_trees.py` | More published dates, from dated trees that the authors of 53 studies gave to Open Tree |
| 3b | `dates.py` | Published dates: what each study says about each split |
| 4 | `match.py` | Finds each fossil group in the living tree |
| 5 | `graft.py` | Puts the extinct species in |
| 6 | `settle.py` | Chooses between dates that contradict each other |
| 7 | `place.py` | Builds the finished tree |
| 8 | `names.py` | Common names |
| 8b | `apart.py` | Finds groups with only fossils here whose living members are elsewhere on the tree |
| 9 | `layout.py` | Order, numbering and drawing positions |
| 10 | `write.py`, `citations.py` | Writes the files, and short names of the studies for the cards |
| 11 | `landmarks.mjs` | Writes the list of well-known names and pictures, and corrects organisms that died out late and groups with a wrong rank |
| 11b | `changes.mjs` | Finds the places of what changed on each branch, such as jaws or feathers, on the finished tree |
| 12 | `points.mjs`, `points.py`, `wikidata.py`, `extinct.py`, `studies.py`, `facts.py` | Writes the facts for the pages of organisms and groups |
| 13 | `genomes.py`, `dna.py` | Writes the facts about DNA, and which species have a genome |
| 14 | `alike.py` | Writes how alike the genes of two species are. It runs as a part of `dna.py`. Its tables come from `count_genes.py` and `count_genes.c`, which ran once |
| 15 | `virus_hosts.py` | Finds the hosts of the viruses on the finished tree |
| 16 | `everyday.mjs`, `spelling.mjs` | Writes the diseases and everyday words for the search box, and the words for correcting spelling mistakes |

`virus_map.py` and `virus_layout.mjs` make the map of the viruses. They do not depend on the tree, and are only needed for a new official list, see [Viruses](#viruses).

## Rules

**Living species.** Open Tree decides how they are related. It joins published studies of relationships, and fills in everything else from lists of species. Only about 7% of its species are in one of these studies. The others hang from the group that the lists give,
in most cases their genus. `placed` in `meta.json` counts both, and the page about the map says so.

**Each species once.** Open Tree puts its names together from many lists, so it has tens of thousands of species twice. `once.py` finds them: under an older name (*Scinax carnevallii* and *Ololygon carnevallii* are one tree frog),
with another ending (*acer* and *acris*), as a part of another species ("Canis lupus familiaris"), or as a form of a fungus beside its own species.

- The Catalogue of Life decides which name is the accepted one. For names that it does not know, its extended release and NCBI are asked. If NCBI, the DNA database, has both as different species, then both stay.
- NCBI itself has some species twice, because the genus changed or because of the spelling. If the second word and its author are the same, and both names are in one family, order or class, it is one species. Spellings that differ more, such as *Atta columbica* and *Atta colombica*, are in
  `curated/two_spellings.csv`, because nearly the same word can also be another species of the same author. So are older names for which NCBI gives no author.
- Some species are there twice although the Catalogue does not say so, because it accepts both names or knows only one of them. Then NCBI can tell: it has *Eilema sororcula* and *Eilema sororculum* as names of one moth. The second word has to be the same, and its author too (`twice` in `namesakes.py`).
  For an older name that came back with another genus, the author in brackets counts: "(Vahl) Endl., 1841" is the plant that Vahl described in 1790.
- The Catalogue has about 3,000 species under two accepted names, such as *Chromis pacifica* and *Pycnochromis pacifica*, one fish. `doubles.py` joins them if both go back to the same first name by the same people, or if they differ only in an ending that goes with the genus.
- Names in different kingdoms are never joined. Animals, plants and fungi can have the same name, and the same genus name too. What hangs in a wrong kingdom by mistake is in `curated/wrong_group.csv`.
- The accepted name stays. If a study has placed only the older name, the accepted one takes that place.
- The names that go are kept as other names, so that the search finds them. The numbers that go lead to the one that stays, so that studies, articles and old links still find it.
- **What happened to each name** is in `living.tsv` in the work folder.

**One name for two species.** Two people can give the same name to different species, and later one of the two gets another name. *Ploceus superciliosus* was the first name of the white-browed sparrow-weaver, and another author gave it to the compact weaver.
So an older name alone does not tell which species the tree has. `namesakes.py` decides it by what is known about the entry: the other names that NCBI gives for the same DNA, the number of its record in Index Fungorum or in the World Register of Marine Species, and the author
of the name in the list that Open Tree has it from. What no list can tell is in `curated/namesakes.csv`. Most of its rows come from the DNA records themselves: who sent them in, for which study, and from which country.

**Alive or extinct.** `status.py` asks these in turn. The first one that knows the species decides:

1. `curated/alive_or_extinct.csv`, species that we looked up in a paper.
2. The Red List of the IUCN, under any name that it gives for the species. What it calls extinct died out after the year 1500. Such a species stays among the living ones, ends at the rim of the map and is marked.
3. `curated/seen_alive.csv`, about 400 species that somebody has seen or caught alive although the lists call them extinct or say nothing. Most are sea snails, mussels, moss animals and corals.
4. The Catalogue of Life and the Paleobiology Database. The second one knows fossils best and often has no note that a sea animal is still alive. So where they disagree, DNA records and the age of the youngest fossil count as well.

**Fossils from museums.** Many names of Open Tree come from the labels of museums, by way of GBIF, and those labels did not say that the specimen is a fossil. So about 7,750 fossils stood among the living organisms: *Nucula nokonis*, a clam from the
Cretaceous, and 65 kinds of fossil leaves called *Phyllites*. GBIF has such a name only for fossils, a type specimen among them, and no list of living species has it, apart from a few dozen that stand on a list by mistake. They are in `curated/fossil_types.csv`, with the number and the age of the fossils, and
`living.py` takes them out. The label "fossil" alone is not enough: some museums use it for a whole department, which also keeps living moss animals and seed shrimps. So for such groups an old age or a list that calls the name extinct is needed as well.

**Species from a list.** Open Tree's tree does not have every known species. `catalogue.py` adds those that the Catalogue of Life accepts as living, and those that died out after the year 1500. A list tells the genus of a species, but not its closest relatives. So
the species hangs from its genus and is marked as uncertain, which gives it a dashed line. If the tree does not have the genus, the genus comes too. It hangs from its family, or from the smallest larger group that the tree has.

- **Nothing may be there twice.** A species is left out if the tree has it under another name, or may have it. If this is sure, the accepted name is added to what is there, so that the search finds it.
- **Names that no list explains.** About 338,000 names on the tree are unknown to the Catalogue. Some of them are an accepted species with a spelling mistake (*Bradybaena radicidola* for *Bradybaena radicicola*) or under another genus
  (*Amphimallon altifrons* for *Maghrebotrogus altifrons*). So each new species is compared with the names of its family that have the same second word, and with those of its genus that have nearly the same one. If no other species of its
  order has this word, the names of its superfamily are compared too. The author and the year tell whether it is one species. If nobody knows who gave the other name, the species is left out. Many of these names came from GBIF, which has
  taken them out of its list since then. So `fetch.py` asks GBIF and Index Fungorum for about 25,000 single records.
  What no rule can settle is in `curated/one_or_two.csv`.
- **Mistakes of the Catalogue.** It is put together from many lists, and about 200 species came in twice, once with a spelling mistake: *Bactrocera pantabanganiae* and *patabanganiae*. A few names are no species at all, such as *Aporinellus speca* for "spec. A". They are in
  `curated/catalogue_mistakes.csv`, and are left out.
- **Accepted names take the place of older ones.** Many accepted species are on the tree under an older name only, such as the sperm whale as *Physeter catodon*. The Catalogue alone is not enough to change that, because some of its lists are old. So one of these has to be true too (`under_older_names` in
  `catalogue.py`):
  1. Wikipedia has its page about the species under the accepted name, or Wikidata gives the page that name, and not the older one.
  2. The species stands in the genus of its accepted name already.
  3. Wikipedia tells nothing, and NCBI uses the accepted name and not the older one. This also counts if Wikipedia has a page for each of the two names, as for *Hibiscus sabdariffa*.
  4. The older name has led it into a wrong family, such as *Malassezia furfur*, a yeast of our skin, as *Cryptococcus ovalis*.
  5. Open Tree knows both names.

  For the last two, the older name stays if only NCBI speaks, and for that one. The species goes to the genus of its accepted name, but what a study has placed keeps its place. The search still finds the older name. Species that are on the tree only in parts, such as strains, get their accepted name as well
  (`rename_parts`).

  And if the name here is the accepted one of another species, then it always gives way. *Astyanax multidens* on the tree is the fish of Eigenmann, which is *Makunaima multidens* now. Pearson gave the same name to another fish, and that one is added. Such names are in `curated/namesakes.csv`.
- **Equal names.** A genus in both lists is the same one only if the groups around it match too. *Ficus* is a fig tree and a sea snail.
- **Fossils with the name of something alive.** The other lists are asked by name whether a species that the Catalogue calls extinct is alive. *Ficus concinna* is a living fig and also a fossil snail. So `curated/catalogue_fossils.csv` has such fossils by their number.
- **Scattered groups.** If most of a family is inside one of its genera here, the others do not belong into that genus. A new point without a name then holds them all. `hang.py` has these rules, also for `complete.py` and `regroup.py`.
- **Articles and facts.** Wikidata gives the numbers of the Catalogue for many articles. What each of these numbers stands for on the tree is in `catalogue_numbers.pkl`, because a name alone does not tell: *Cooksonia* is an early land plant and a butterfly.
  `names.py` uses it, so run that step again after this one.
- **What happened to each species** is in `catalogue.tsv` in the work folder.

**Groups that are not one branch.** Open Tree has thousands of named groups whose members are not all on one branch. If at least 80% of a group is on one branch, and at least 80% of
that branch belongs to the group, the branch carries the group's name together with both numbers. The daisy family is one. The others can only be found by searching, and lead to the closest branch.

**Groups without members.** Open Tree has about 1,100 groups at the end of a branch, with nothing in them. Most are old names, such as Prosobranchia for some of the snails, or their members stand somewhere else, such as those of the fish family Paedocyprididae.
`catalogue.py` takes them out, because they are no organisms. Two kinds stay, because their members are only not listed: those with DNA, such as the archaea called Hadesarchaea, and genera that the Catalogue accepts and has no species of.

**Extinct species.** The Paleobiology Database decides where they belong, not Open Tree, which puts *Tyrannosaurus* with the lizards. A fossil group is
matched to a living group by name only if both databases also agree on a larger group around it. If the exact place is not known, the species hangs from
the smallest group that the source supports and is marked as uncertain. A fossil that is older than its group goes on the line that leads to the group.
Some species are in the database twice, for example with two spellings or under two genera. They are joined only if nothing speaks against it, because one author
can give two species the same name (`same_species` and `same_name` in `fossils.py`). If a newer study uses the other one of the two names, it is in `curated/fossil_species.csv`.

**Group names from the fossil database.** It has names for branches with living members that Open Tree does not have, such as Pinnipedia for the seals. But it lists only few of the living members of many groups, so that the name would stand at a small part of
them: Passeres, the songbirds, at the cotingas, and Lacertilia, the lizards, at a single tegu. So `place.py` uses a name only if two thirds of the living species that the database puts in the group are inside the branch. In addition, each name was compared with the members that
the Catalogue of Life, Open Tree's own list and Wikidata give the group. `curated/group_names.csv` has the names that stay out because of that, such as Botaurinae, the bitterns, at one of their genera. The extinct species of such a group are where they would be anyway.

**Groups with only fossils here.** About 2,000 groups of the fossil database have only fossils on the tree although some of their members are alive. The family of the oranges, Rutaceae, is not one branch in Open Tree, so its fossils hang from the nearest larger group that
is known. The website must not call it an extinct family. `apart.py` asks the Paleobiology Database, Open Tree's list and the Catalogue of Life for living species in such a group. It compares the larger groups around a name too, because *Parkinsonia* is an ammonite and also a
tree. What the lists do not tell, or get wrong, is in `curated/living_groups.csv`.

**Fossils of living species.** The Paleobiology Database has some living species as extinct ones, because it knows them under an older name: *Aspitrigla cuculus* is the red gurnard, *Chelidonichthys cuculus*. If the Catalogue of Life has
the name as an older one of a living species, and the same author gave it, then it is that species, and the fossil entry is left out. If other authors gave it, then a fossil and a living organism share one name, and both are on the map. The rimu tree of New
Zealand, *Dacrydium cupressinum*, and a fossil of that name are such a pair.

**Life spans.** They come from single fossil records, not from the summary in the database. For each species the oldest and the youngest fossil with a precise age are used. A lone record
far away from many others is set aside as a likely mistake. Genera without a named species use the summary. A few famous species have a range from a paper instead.
If more than 30 million years lie between two finds of a species, one of them is probably another species, and often nobody knows which. Then the page says that some of the records are unsure.

The database has three kinds of mistakes in these ages, and `finds.py` corrects the ones we know. Some finds belong to another species, mostly because one name was given twice: two clams were called *Pecten simplex*, so the older one, now
*Palaeolima simplex*, seemed to have lived for 300 million years. Such finds do not count (`curated/finds_left_out.csv`). Some sites have a wrong age (`curated/site_ages.csv`), and so have nine units of geological time (`curated/time_units.csv`).

**Dates.** A date is hand-checked, published, calculated, or missing. A published date always wins over a calculated one. Nothing is estimated here.

- Each study that dates a split keeps its own date, and the card lists them all. The map draws the middle of them. Papers often reuse the dated tree of another paper, so two studies with the same age (within 0.1%) count once.
- A split cannot be younger than a split inside it, or younger than a fossil inside it. Where published dates contradict each other, the largest set that fits together is kept, and a date with more studies counts for more.
- Where the middle of several studies does not fit, the map draws the closest date that does, but only within the range of these studies. Where there is none, the split has no moment on the map. Its card then says that the dates disagree, and still lists the studies.
- A calculated date is used only where there is no published one, and only if it fits between the published ones.
- Points that Duke and others added to break up groups of unknown order are left out.

**Where published dates come from.** Most are in the collection of Duke and others (`node_ages.json`), which took them from dated trees in Open Tree. `curated/dated_trees.csv` adds 53 studies with dated trees in Open Tree that the collection does
not have, and says how they were chosen. A split of such a tree belongs to a split here if both hold the same species. `curated/single_dates.csv` has dates that we read in a paper.

**What is left out on purpose.** A wrong date misleads more than no date. So three tables list what is not used:

- `curated/date_studies_left_out.csv` has whole studies, for example those with other units than millions of years, or those that were corrected later.
- `curated/dates_left_out.csv` has parts of studies: one of two trees, or a single date at the wrong split.
- `curated/date_limits.csv` says between which ages we use the dates of a study. `date_limits.py` works it out by comparing the study with all others, and explains the rule: where less than half of its dates of some age lie within a factor of
  two of the middle of the others, they are not used. The largest case is Zanne and others 2013, the source of most plant dates in the collection. Its dates under 10 million years are often far from what other studies find. Inside genera
  these are the ones under 5 and over 20 million years. The rule is for this study and for the 53 added ones. The other studies of the collection are used as they are. By the same rule they would lose about 1,000 dates more, and where they disagree with others, the card shows it.

A calculated date that leans on one of these is left out too. TimeTree's data, and every calculated date that leans on it, is not in this repository. `timetree.py` packs them for approved people, see [MEMBERS.md](MEMBERS.md).

After a change in `dated_trees.csv` or in one of the first two tables, run `dated_trees.py` and `date_limits.py` by hand, and look at what changed in `date_limits.csv` before you build.

## Facts

The facts of a page come from databases that researchers have published. `SOURCES` in `facts.py` lists them. The introduction, more pictures, the map and the risk of dying out are not stored: the browser asks for them (see `site/js/live`).
Facts that were written by hand from single studies are not made here. They are in `site/data/studies.json`, see [the main README](../README.md#facts-written-by-hand).

**Finding the right organism.** Every row of a source is matched by its scientific name, and only inside the group that the source is about: a row of a bird table can only lead to a bird. Former names count
if they lead to one species. If two rows lead to the same species and neither has its present name, both are left out. Wikidata covers all life, so there a name counts only if Wikidata and our tree also agree on a group around it. How
large that group may be depends on the kind of name, see `enough()` in `wikidata.py`. This is what keeps the snail *Ficus variegata* apart from the fig tree *Ficus variegata*.

**Which value.** The sources of a fact have a fixed order, and the first one is shown. If another source is too far away from it, for example more than 1.6 times for the weight, the fact is left out. Values that a source marks as
guessed or taken from a relative are never used.

**Extinct species.** The rows of the Paleobiology Database are matched by their number, so equal names play no role. About 130 extinct species have the number of another list on the tree, among them famous ones such as the woolly mammoth and the dodo. They are found by name, inside the same phylum and class, and `pbdb` keeps the number for the map of their finds. `extinct.py` takes from it what single finds tell. `studies.py` takes what researchers worked out from other tables, which are matched by name like those of living organisms.

- *Where the remains were buried* and the *rock formations* come from the places of the finds. Finds whose name is unsure count only if there are no others. For land animals of the last 2.6 million years, the word "marine" does not count: the database also has it for caves and rivers of that time, and for the floor of the North Sea, which was land.
- *Measured fossils* are measurements of single bones or shells, not of the whole animal. A value far from the others of the species or of its group is left out, because some were typed in ten times too large.
- *Food, home and way of life* are given for whole groups in the database. They are dropped if the group is larger than an order (for the way of life, larger than a family), apart from a few groups listed in `facts.py` and `extinct.py` that are known to be alike, if they do not fit its members (`curated/group_facts_left_out.csv`), or if the rock around the fossils says otherwise. What another source says of the species itself takes their place. Where the two homes contradict each other, the page shows none, and where two databases disagree about the food of a fossil mammal, only the broader word, such as "plants".
- *Weight* is never measured. The value says what it was worked out from. If two sources differ by more than 1.6 times, the page shows both, and by more than 3 times none.
- *Type specimen* leaves out the county and the age, because the database gives them for the place and not for this fossil.

**Who named it.** Brackets around an author mean that a species had another genus at first. The Paleobiology Database also puts them around the authors of groups, and of species that came back to their first genus. There they are taken away. For an extinct species from another list, the author is used only if the Catalogue of Life has none, because the page asks GBIF for that one.

**What misleads is left out.**

- Domestic animals have no weight, because breeds differ too much.
- Mammals whose embryo rests for weeks or months, such as seals and bears, have no length of pregnancy.
- Birds that lay into the nests of others have no number of eggs.
- Single values that turned out to be wrong are in `curated/facts_left_out.csv`. A species can be listed there under its former name, and by its id if another organism has the same name: the fossil plant *Annularia* had the iNaturalist number of a living snail.

**Which organism an article is about.** Wikidata has numbers of Open Tree and of the Catalogue of Life for many articles, but some of them belong to another organism with the same name: *Sphenacodon* is a forerunner of the mammals, and its number led to a fish. So `names.py` compares
the scientific name, and the groups that Wikidata puts around an entry, with the place on the tree (`Around` and `Meant`). Each article goes to one organism only, or to a group and its only member.

**Everyday names.** The title of an article is an everyday name only if it is no scientific name. Wikipedia often uses a newer or older one than our lists (*Saxatilia frenata* for *Crenicichla frenata*), or spells it in another way. `is_latin` in `names.py` finds these titles: the Catalogue of Life or the article's entry in Wikidata has it as a scientific name, or no list of English names knows its words. The search finds such a name as another scientific name. The genus alone ("Psychotria" for one of 2,000 species) and the name of a form or a group of species are no everyday names either, and a name that five or more species share says only what kind of thing they are. Names set by hand are in `curated/common_names.csv`.

The lists of names have mistakes of their own, and these rules take care of them:

- NCBI often gives a genus the name of its best-known species, such as "bobcats" for *Lynx*. Such a name is not used if it fits only half of the species with everyday names, or fewer. "Onion" is right for *Allium*, because most of its species are called onions of some kind.
- The Catalogue says under which rules a scientific name was given, those for animals, for plants and fungi, or for bacteria. So *Stenella*, a genus of fungi, does not get the names of the dolphins.
- GRIN has Chinese names in our letters among the English ones, and NCBI some German and French ones. The syllables of Chinese tell the first kind. A name of the second kind is one that the Catalogue only has in another language, and that no other list has in English.
- Brackets, quotation marks without a partner and the word "genus" at the end are taken away. Spelling mistakes of the lists are in `curated/misspelled_names.csv`.
- Former names are kept by the scientific name. If two organisms share one, `curated/former_names_of_another.csv` says which former name belongs to only one of them.

**Pictures and articles.** A picture or an article about a larger group or a part of a species is kept together with the name of what it is about, so that the page can say so. One of the two names has to begin with the other one, or the entry has a single word, because many entries have another name of the same organism: *Canis lupus rufus* is the red wolf, *Canis rufus* (`of_another` in `wikidata.py`). A branch without a name of its own that is nearly one group, such as the oaks, has the article and the picture of that group. Wikidata has an entry for each name of a species, and the one of a new name is often empty. What it lacks comes from the entry of a former name, unless another organism here has that name today: the picture of the camphor tree, *Camphora officinarum*, is still at *Cinnamomum camphora*. It can also come from the entry with the article, which sometimes has a name with a mistake (*Padina proovenica* for *Padina pavonica*). Where the search in `wikidata.py` finds no article, or a wrong one, `curated/articles.csv` names it.

**Which picture is the right one?** About one in a hundred pictures of Wikidata shows something else: the entry of the extinct seabird *Pelagornis sandersi* had a picture of *Pelagornis miocaenus*. `pictures.py` leaves such pictures out. Then the page takes the photo of iNaturalist or the picture of a relative, and says so.

- Two things tell what a picture shows: the name of its file, and what Wikimedia Commons says in its structured data (`items/shown.csv`). A picture is left out if one of them names another species and none names this one, or if both name two near relatives, because then somebody has found a mistake in one of them.
- Another name of the same species is no other species. Older names come from the tree and from the Catalogue of Life. A plate that shows an insect on a plant is right even if Commons names only the plant.
- Lists put many animals into different groups. So a picture of a group is only left out if it shows another genus, or another group of the same rank. A genus whose species have moved to another genus loses the picture of such a species.
- If an organism is the only member of its genus or family here, its page can use the picture of that group, and says so. But not one that is known to show another animal, except another species of the same genus: the page of the fossil bird *Anchigyps* showed a living Egyptian vulture.
- A genus of animals can have the same name as one of plants or fungi, and Wikidata sometimes gives both the same picture: the butterflies *Perrotia* had one of the fungus *Perrotia flammea*. So a name in another kingdom rules a picture out if the genus is the same. Any other plant or fungus there can be what the organism sits on.
- Maps, logos, family trees and whole books are no pictures (`is_picture`). A pressed plant, another scan or a diagram is used if there is nothing else.
- `curated/pictures_checked.csv` goes before all of this. It has pictures that no rule can find, such as the tortoise of another continent at an extinct tortoise of the Galápagos Islands, right ones that the rule would leave out, pictures that Wikimedia Commons marks as inaccurate or out of date, and for some well-known extinct species a better picture than the one of Wikidata. It also says if nobody knows which species of its genus a picture shows. Then the page says that it can show another one.

**Articles of fossils.** Many numbers of the Paleobiology Database in Wikidata were added by name alone, so a fossil can lead to a living organism that has its name: *Brachyodus* is a relative of the hippos and also a moss. The groups around an entry are compared with the place of the fossil, and another kingdom, phylum or order of insects rules it out (`another_fossil` in `names.py`). If all that both share is a very wide group, such as the animals, then the name has to be the same and nothing else may speak for another organism (`same_organism` in `wikidata.py`). Lists do not agree about the place of the first animals and of the seed ferns, so for them a different group is no proof.

## DNA

Which organisms have a genome, and most of the facts about it, come from the list of genomes of NCBI (`assembly_summary_genbank.txt`). New ones are added every day. To get a newer list, delete `.cache/raw/genomes`, `.cache/raw/ncbi` and
`.cache/raw/ncbi.tgz`, then run `python fetch.py genomes` and `python dna.py`. This changes only `dna.json`, `dna.bin`, `alike.json` and the folders `dna` and `alike` in `site/data`, so it can be done at any time. It needs the files of `points.mjs` in the work folder. Read what it prints: it
names rows of the tables below that do not fit the new list any more. Then run `node --test tests/tours.test.mjs`: it tells if a number in the tour about DNA has to change.

**What counts as a genome.** An entry that is meant to be whole (`genome_rep` is `Full`), unless NCBI notes that it is from another organism than it says, or from a mix of several. Some of them hold only a small part all the same. `pieces()` finds them by comparing with relatives and with the smallest genomes that exist.

**Finding the right organism.** NCBI has a number for each species, and Open Tree knows many of them. But a name can belong to two species, and NCBI sometimes joins two species under one number. So the name goes first, and only inside the same kingdom:
the name in the list, NCBI's newest name, the number if a name fits too, former names of our tree, and NCBI's other names, except those that NCBI uses for another species today. If several species have had a name, or if the number leads to another species,
the second word of the name decides. It stays with a species that is moved to another genus: *Podospora anserina* is *Triangularia anserina*. NCBI puts a genus in brackets as long as a species waits for its right one, so *[Clostridium] scindens* is no other name.
Brackets around the whole name mean that a strain is something else, so its genome does not count for the species. What no rule can solve is in `curated/genome_namesakes.csv`. The comments in `genomes.py` explain each step, and `tests/test_dna.py` has an example of each.

**Which genome a page shows.** NCBI's own choice for the species, or else the most complete and newest one. Genes are shown if RefSeq has them for this genome or for another one of the same organism that is about as long. Entries with both copies of
each chromosome have no number of letters here, because it cannot be compared with others.

**Sizes.** Plants have Kew's measured sizes, and if there are several, they must agree. Measured sizes of animals come from the papers themselves, and a paper is used only if its numbers fit finished genomes. Where nothing was measured and there is no genome in the
list, an animal has the estimate of the Darwin Tree of Life project, if it is between half and twice the size of its relatives. This was tried with 75 animals that have both an estimate and a genome put together into chromosomes: 64 estimates were within a quarter of
it, 72 within a half, and none was off by two times. If a genome is much longer than the measured size, the measured size wins if several measurements agree, or else neither is shown. A genome that was read from end to end needs no measured size.

**Chromosomes.** For plants, at least three papers must have the number, and at least three of five papers must agree. For animals, a count under the microscope must fit the chromosomes in NCBI's genome. Birds have counts under the microscope only, because their
tiny chromosomes are often missing in genomes.

**The first genome.** The year of the oldest entry for the same species, or for a part of it, that has at least a tenth of today's letters. NCBI's list misses some early genomes, such as the human one of 2001. For these, `curated/first_genomes.csv` has the paper.

**Breeds and varieties.** In NCBI's list, these fields often hold authors, places or numbers of samples. So pages of animals and plants name only what is in `curated/breeds.csv`. For microbes, the strain is shown if it has a number in its name.

**Extinct species.** Most of their genomes are not in NCBI's list, and names in archives of DNA can be wrong. So what the pages say about them is written by hand in `curated/extinct_dna.csv`, each row from a paper. These are its rules:

- Only what a published paper says whose full text was read. Afterwards, each sentence is held against the paper a second time. What the authors call likely or possible is not told as certain.
- The first row says what was read, and from what. It is called `Genome` if most of the genome was read, with `Read` if that was done three times over or more, and `Read with gaps` if it was less. Everything smaller is called `DNA read`, such as that of the mitochondria. Proteins are not DNA.
- If an organism has a genome in NCBI's list, the row `Genome` comes from there. Then the rows here have other names, such as `Read from` and `Another genome`. `dna.py` tells when a newer list makes that necessary.
- "Closest living relative" only if the paper compared it with the living ones. No dates of splits: they belong to the cards of the splits.
- Nothing that the page already says under "Facts", see [the main README](../README.md#facts-written-by-hand).
- Of some extinct animals, the tree has only the genus. Then the rows stand under its name, such as *Mullerornis*.
- If DNA puts an animal in another place than the tree does, its row says so, such as that of *Miracinonyx trumani*. `dna.py` names every row with the words "this tree" at the end of its run, because the next tree may show the animal elsewhere.

## How alike genes are

Where two lines meet, the trace says how alike the genes of the two are. These percentages are worked out here, from the comparison of genes in Ensembl, release 116 of June 2026. Ensembl compares the genes of about 1,100 organisms of this tree, in eight sets such as vertebrates or plants.
It finds the genes of two species that come from one gene of their last common ancestor, and says how much of the proteins is the same.

`count_genes.py` read Ensembl's lists (31 GB) and wrote the tables in `ensembl/` (1.6 MB). This was done once, and a new tree does not need it again. `alike.py` finds the organisms on the tree, leaves out what would mislead, and writes `alike.json` and `alike/N.bin`.

**The number.** Only genes that both organisms have exactly once count, because for others it is not clear which two belong together. Ensembl has two percentages for such a pair: how much of the one protein and of the other is the same. The higher one is used, which is that of the shorter protein, because
lists of genes often hold only a piece of a protein. The number for two organisms is that of the middle gene: half of the genes are more alike, and half are less.

**One set for each pair.** The number for the same two organisms can differ by up to 2 points between two sets. So it always comes from the same one, the most special set that holds both. To find out which genes are the oldest, Ensembl adds a few organisms from elsewhere to some sets, such as a fly to the vertebrates. They do not
count there (`OUTSIDERS`), because the set of all life was made for organisms that are so far apart.

**Too few genes.** There is no number from fewer than 100 genes, or if less than four in ten of the genes that two organisms share are there once in both. That happens after a whole genome was doubled, as in salmon and carp. The middle one of the genes that are left is then up to 12 points too low. Plants have doubled their genomes so
often that this shows only below two in ten. The set of all life has no such limit, because its organisms are so far apart that few genes are ever left once in both.

**Genomes that mislead** are in `curated/ensembl_left_out.csv`. To find them, each genome was compared with its closest relatives, the smallest branch around it that holds at least five others: to organisms outside that branch, all of them should be about equally alike. Left out are

- genomes with only a part of their genes: genes of organisms outside the branch have a counterpart there less than half as often as in the relatives. Parasites and microbes that live inside others stay, because they have really lost many genes.
- drafts in many small pieces whose numbers are 3 points or more below those of the relatives: eleven mammals whose genes were listed between 2006 and 2009, and three single-celled organisms.
- two lists that hold only the small second nucleus of an alga.

**Finding the right organism.** As in step 13, with the same `Finder`. A strain or a breed goes by the name of its species, unless it has an everyday name. Where the tree has a strain in another species than NCBI, the website names the species that NCBI has, because that is what was compared.
Many strains of microbes are in another place on the tree than their species. `elsewhere()` links the two, so that a trace with the species has the numbers of its strain.

**Wheat and a few other plants** have several sets of chromosomes, and Ensembl compares these one by one. Here each of these plants is one organism, and its number is that of all pairs of genes together. A gene can then be in several pairs, so the website does not speak of genes there, but of pairs of genes.

**Everything else gets a range.** Most organisms have no number of their own. Then close relatives stand in, and the website says "Probably" and shows from where to where their numbers go. How relatives are chosen is in `site/js/alike.js`. `tests/alike.test.mjs` leaves out each organism in turn and compares the range with the
real number: about nine in ten are inside, and nearly all are at most 3 points away.

**Compared with others.** `count_genes.py` compares its counts with Ensembl's own statistics and prints the differences: at most 18 genes for two organisms, and 69 in the insects. Papers found nearly the same percentages, for example 88.2% for people and mice (doi 10.1371/journal.pbio.1000112, here 87.7%). Some are in
`tests/alike.test.mjs`.

**The whole DNA.** For four well-known pairs, `curated/whole_dna.csv` adds how much of all the DNA is the same, as a paper says it. This is another number than that of the genes, so the website always says which of the two it is.

For a newer release of Ensembl, change `RELEASE` and `GENOMES` in `count_genes.py`, run it, and look for genomes that mislead again. The addresses and names in `alike.py` have to fit as well.

## Viruses

Names, groups, genes and kinds of hosts come from the official list of viruses by the International Committee on Taxonomy of Viruses (ICTV): the Master Species List, and the Virus Metadata Resource with an example virus for each species. Which virus was found in which organism
comes from Virus-Host DB. What was written by hand is in `site/data/viruses/texts.json`, see [the main README](../README.md#viruses).

**Numbers.** ICTV gives every species and every group a number that stays. The list has those of all species, but of the groups only those that just got another name or were taken out. The numbers of all groups are in the ontology that ICTV and the EVORA project make of the list ([Lieutaud and others 2026](https://doi.org/10.1093/gigascience/giag089)), and EMBL-EBI's Ontology Lookup Service gives them out. `virus_map.py` compares them with the list, and stops if they do not fit.

**After a change of the tree,** the hosts have to be found again, because the numbers of the points change. `virus_hosts.py` does that with the tables of `points.mjs`. The website does not show hosts of another version on the tree, and `tests/viruses.test.mjs` fails.

**Finding a host on the tree.** Virus-Host DB names each host by its number at NCBI, and Open Tree knows many of these numbers. But NCBI sometimes joins two records, and then a number can lead to another organism. So a number counts only if a name fits too. If it does not help, the name alone is looked up,
only in the right part of life, and for a species, a group smaller than a class must be around both. Where the two databases disagree, `curated/virus_hosts.csv` decides, and the script names new cases.

- A strain counts as its species. A subspecies, a variety or a form stands for itself if the tree has it, such as the dog.
- If the tree has only the genus of a host, the website shows the genus, and says so. It also says so if a record names only a whole group, or if a group is not one single branch, such as *E. coli*.

**Which records are left out.** Those of viruses that are not in the official list, those without a host or without evidence, those of viruses that are only known from a sample, so that nobody knows the host for certain, and those that contradict the official list, for example if that says only "bacteria" and the record names an animal.

**A mistake in the official list** is corrected in `GENOMES` in `virus_map.py`, with the reason.

**When a new official list comes out,** about once a year, change the addresses in `VIRUSES` and the file name `VIRUS_GROUPS` in `fetch.py`, and `RELEASE`, `LIST`, `EXAMPLES` and `GROUPS` in `virus_map.py`. Then run this, in this order:

```
python fetch.py
python virus_map.py        # stops and says so if the groups have changed
node virus_layout.mjs      # finds places for what is new, and moves the rest as little as possible: a minute or two
python virus_map.py        # writes the new map
node points.mjs && python virus_hosts.py
node --test ../tests/viruses.test.mjs
```

If `virus_map.py` says that the numbers of the groups do not fit the list, they may be from another release: the service gives out only its newest one, which can come later than the list. Then delete the file with the numbers, and run `fetch.py` again some days later.

Look at every island afterwards. Then read again what was written by hand, because groups get new names, and some are split, such as the realm Monodnaviria in 2026. The test names every text whose group or virus is not in the list any more. A new realm needs a color in `site/js/virus/color.js` and a text, and the number of realms in the test.

**What people have saved** needs no work, and nothing of it gets lost. A favorite finds its species or its group by the number at ICTV. That stays the same when it gets another name, another rank or another place, and the card with the favorites shows both names, the new one and the one under which it was saved. If a species or a group is split, joined with another one or taken out, its number is gone. Then the name is tried, and the card says what happened. At the end, `virus_map.py` names everything that has another name now, and everything whose number is gone. `tests/viruses.test.mjs` tries all of this with an official list that we made up.

## What changed on each branch

The texts are written by hand in `curated/changes.json`, see [the main README](../README.md#what-changed-on-the-large-branches). They name their places by addresses, such as `#Aves.o81461`, because the numbers of the points change with every version of the tree. `changes.mjs` finds the points and writes `site/data/changes.json`. It stops if an address is gone or has another name.

**After a change of the tree,** run it and then `tests/changes.test.mjs`. The website does not show the texts of another version. If the test fails, a group has moved to the other side of a mark. Then read the text about it again, above all "Why here", before you change the place, the text or the test.

## Search

The names themselves are in the files of `write.py`. `everyday.mjs` and `spelling.mjs` write what the search box needs besides them, see [the main README](../README.md#search). Run both after every change of the tree, of a name, of the list of viruses or of their tables, in this order. The test fails if one of the two files is not up to date:

```
node everyday.mjs && node spelling.mjs
node --test ../tests/search.test.mjs
```

**Everyday names by hand.** `curated/well_known.csv` gives well-known organisms and groups an everyday name if the lists that we use have none, or not the usual one. `landmarks.mjs` reads it, so run that first. Keep to these rules:

- Only names that people really use, each one from the article about the organism or from another source.
- The name of a group must fit the members that it has in our tree. They can differ from those in its article, so look at them.
- A wide group is named after its best-known members, and the name ends with "and relatives": "Willows, violets, spurges and relatives". The search box knows such names by this ending.
- A name that is only used sometimes belongs to the words that lead to the organism (`find`), not to its names.

**Diseases and everyday words.** `curated/diseases.csv` and `curated/everyday_words.csv` name each organism by its scientific name and its id. The lines at their top explain the columns. The id decides: if an organism has another name now, the website gets the new one, and the script says so. It stops if an organism is gone, or if its name leads to another one. Then correct the table.

**Words for the spelling correction.** They come from the everyday names of organisms with an article in at least 8 languages of Wikipedia, from the scientific names of those with at least 12, and from the best-known names, the diseases and the everyday words.

**What a mistake costs** (`COST` and `WEIGH` in `site/js/spelling.js`) was found by trying. Wikipedia leads thousands of misspelled or slightly different names, such as "Tyranosaurus", to the right article. Half of the 8,287 that were used served for adjusting the numbers, and the other half only for measuring. Of this second half, the right organism comes first for 88%, and for 90% if the organism has an article in at least 40 languages. If you change a number, also try names that are spelled right: they must not be corrected.

## Corrections by hand

All are in `curated/`, one row each, with the reason and the source.

| File | What it corrects |
| --- | --- |
| `alive_or_extinct.csv` | Species that the databases get wrong or disagree about. `both` means that a living and an extinct species have the same name |
| `seen_alive.csv` | Species that are alive, although a list calls them extinct or no list knows. With the numbers of GBIF's records that show it |
| `marked_living.csv` | Extinct species that the Paleobiology Database marks as living, each with what shows that it is extinct |
| `fossil_groups.csv`, `fossil_species.csv` | Extinct groups and species that the Paleobiology Database files in the wrong place or lists twice |
| `fossils_left_out.csv` | Entries of that database that are not shown, because the same organism is there already or the finds belong to something else |
| `living_tree.csv` | Branches of the living tree that Open Tree leaves open |
| `group_names.csv` | Names of the Paleobiology Database for branches with living members: which ones are needed, such as the eudicots and the seals, and which ones stay out of the map and the search, because they would stand at only a part of their group |
| `living_groups.csv` | Groups with only fossils on the tree: do they have living members? Only what the lists do not tell or get wrong |
| `wrong_group.csv` | Living species and groups that Open Tree has in a wrong group or twice, such as crickets among the bird lice. The notes at its top say how they were found |
| `ranges.csv` | Time ranges of well-known species, from papers |
| `finds_left_out.csv` | Single finds that the Paleobiology Database gives to the wrong species, or that are far too old or too young for it |
| `site_ages.csv` | Fossil sites with a wrong age in that database |
| `time_units.csv` | Units of geological time with wrong numbers in that database, such as the Noginskian |
| `same_species.csv` | One species under two names |
| `namesakes.csv` | Names that two people gave to different species: which of them Open Tree has. Also entries that are a cross between two species |
| `one_or_two.csv` | Accepted species and names on the tree that look alike: are they one species or two? |
| `fossil_types.csv` | Names of fossils in museums that Open Tree has among the living organisms. The notes at its top say how they were found |
| `catalogue_fossils.csv` | Accepted species of the Catalogue of Life that are only known as fossils, but would come in as living ones, mostly because another organism has the same name |
| `catalogue_mistakes.csv` | Names that the Catalogue of Life accepts although they are no species of their own: spelling mistakes, and "species A" |
| `two_spellings.csv` | Species that NCBI has twice, in two spellings or in two genera |
| `key_dates.csv` | The most important splits, such as the origin of animals |
| `common_names.csv` | Everyday names |
| `misspelled_names.csv` | Spelling mistakes in the lists that the everyday names come from |
| `former_names_of_another.csv` | Former names that belong to another organism with the same scientific name |
| `date_studies_left_out.csv` | Studies whose dates are not used |
| `dates_left_out.csv` | Single dates, or one of a study's trees, that are not used |
| `date_limits.csv` | Between which ages the dates of a study are used. Made by `date_limits.py`, not by hand |
| `dated_trees.csv` | Dated trees of Open Tree that we add to the collection of published dates |
| `single_dates.csv` | Dates that we read in a paper |
| `study_citations.csv` | How some studies are cited, for example with the journal where Open Tree still names the preprint |
| `key_papers.csv` | The papers behind the key dates, as they are shown on the website |
| `groups_corrected.csv` | Groups with a wrong or missing rank, such as the primates, or with a name that belongs elsewhere |
| `articles.csv` | Wikipedia's article for organisms and groups where the automatic search finds none, or a wrong one, such as the horse and the snakes |
| `pictures_checked.csv` | Pictures that show the right organism although a rule says no, pictures of something else that no rule can find, and inaccurate drawings of extinct animals. The notes at its top explain the columns |
| `facts_left_out.csv` | Facts of a source that are wrong or mislead |
| `group_facts_left_out.csv` | Food and homes that the Paleobiology Database gives for a whole fossil group, and that do not fit all or some of its members |
| `genomes.csv` | Genomes that were chosen by hand, such as that of a wolf for the wolf, where NCBI's choice is a dog |
| `genome_namesakes.csv` | NCBI's numbers that lead to two species with the same name |
| `breeds.csv` | Breeds and varieties that the pages name |
| `genome_sizes.csv`, `first_genomes.csv` | Measured genome sizes of animals and of the fern with the largest genome known, and first genomes that NCBI's list misses, each from a paper |
| `extinct_dna.csv` | What papers say about the DNA of extinct species |
| `dna_papers.csv` | The papers behind these three tables, as the website names them |
| `ensembl_left_out.csv` | Genomes in Ensembl that would give wrong numbers of how alike genes are |
| `whole_dna.csv` | How much of the whole DNA of two species is the same, each from a paper |
| `regions.csv` | States and provinces as the Paleobiology Database writes them, and how the page writes them |
| `extinct_late.csv` | Extinct organisms that the databases list as living, mostly subspecies and species known from old DNA |
| `virus_hosts.csv` | Hosts of viruses for which NCBI and Open Tree have different names under one number: the same organism, or only the same genus |
| `well_known.csv` | Everyday names for search and map: what to show, and other words that should find it |
| `changes.json` | Not corrections: what changed on each branch, such as jaws or feathers |
| `diseases.csv`, `everyday_words.csv` | Not corrections: diseases, and words that are not among the names of organisms, for the search box |
| `pictures.csv` | The pictures, with author, license and source |

## Sources and licenses

See `DATA` in `write.py` for the tree, `SOURCES` in `facts.py` and `dna.py` for the facts, and `SOURCE` in `alike.py` for how alike genes are. The website shows the same lists. For the viruses, see `site/js/virus/about.js` and `texts.json`.
