# How the tree data is made

These scripts turn public databases into the files in `site/data`. The format of those files is in [DATA.md](DATA.md).

```
pip install numpy pandas pyarrow python-calamine pytest
python fetch.py            # downloads, about 5 GB. Two files need a hand, see the top of the script
./build.sh                 # about 17 minutes and 12 GB of memory
python -m pytest tests     # the date rules
node landmarks.mjs         # also a step of build.sh. Run it again after a change in its tables
node points.mjs && python facts.py   # also a step of build.sh. Run it again after a change in facts_left_out.csv or articles.csv: about 5 minutes and 7 GB
python virus_hosts.py      # also a step of build.sh. Run it again after every change of the tree, see "Viruses" below: about 1 minute and 4 GB
node everyday.mjs && node spelling.mjs   # the last step of build.sh. Run it again after every change of the tree, of a name or of its tables, see "Search" below: 10 seconds
node --test ../tests/data.test.mjs ../tests/site.test.mjs ../tests/facts.test.mjs ../tests/viruses.test.mjs ../tests/search.test.mjs   # the finished files
```

| Step | Script | What it does |
| --- | --- | --- |
| 0 | `fetch.py` | Downloads |
| 1 | `fossils.py` | Extinct species and their time ranges from the Paleobiology Database |
| 1 | `living.py`, `status.py` | Living species from Open Tree. Takes out fossils, samples and double names |
| 1b | `split_groups.py` | Named groups that are not one branch in Open Tree |
| 1c | `complete.py` | Living groups that Open Tree knows but leaves out, such as turret snails |
| 2 | `duke.py` | Calculated dates from Duke and others 2026 |
| 3 | `dates.py` | Published dates |
| 4 | `match.py` | Finds each fossil group in the living tree |
| 5 | `graft.py` | Puts the extinct species in |
| 6 | `settle.py` | Chooses between dates that contradict each other |
| 7 | `place.py` | Builds the finished tree |
| 8 | `names.py` | Common names |
| 9 | `layout.py` | Order, numbering and drawing positions |
| 10 | `write.py` | Writes the files |
| 11 | `landmarks.mjs` | Writes the list of well-known names and pictures, and corrects organisms that died out late and groups with a wrong rank |
| 12 | `points.mjs`, `points.py`, `wikidata.py`, `extinct.py`, `studies.py`, `facts.py` | Writes the facts for the pages of organisms and groups |
| 14 | `virus_hosts.py` | Finds the hosts of the viruses on the finished tree |
| 15 | `everyday.mjs`, `spelling.mjs` | Writes the diseases and everyday words for the search box, and the words for correcting spelling mistakes |

`virus_map.py` and `virus_layout.mjs` make the map of the viruses. They do not depend on the tree, and are only needed for a new official list, see [Viruses](#viruses).

## Rules

**Living species.** Open Tree decides how they are related. A species counts as living or extinct by the votes of the Catalogue of Life, the IUCN
Red List, the Paleobiology Database, DNA records and Open Tree itself.

**Groups that are not one branch.** Open Tree has thousands of named groups whose members are not all on one branch. If at least 80% of a group is on one branch, and at least 80% of
that branch belongs to the group, the branch carries the group's name together with both numbers. The daisy family is one. The others can only be found by searching, and lead to the closest branch.

**Extinct species.** The Paleobiology Database decides where they belong, not Open Tree, which puts *Tyrannosaurus* with the lizards. A fossil group is
matched to a living group by name only if both databases also agree on a larger group around it. If the exact place is not known, the species hangs from
the smallest group that the source supports and is marked as uncertain. A fossil that is older than its group goes on the line that leads to the group.

**Life spans.** They come from single fossil records, not from the summary in the database. For each species the oldest and the youngest fossil with a precise age are used. A lone record
far away from many others is set aside as a likely mistake. Genera without a named species use the summary. A few famous species have a range from a paper instead.

**Dates.** A date is hand-checked, published, calculated, or missing. A published date always wins over a calculated one. Nothing is estimated here.

- A split cannot be younger than a split inside it, or younger than a fossil inside it. Where published dates contradict each other, the largest set that fits together is kept, and a date with more studies counts for more.
- A calculated date is used only where it fits between the published ones.
- Points that Duke and others added to break up groups of unknown order are left out.

**What is left out on purpose.** `curated/date_studies_left_out.csv` lists studies whose dates are not used, with the reason. TimeTree's data, and every calculated date that leans on it, is not in this repository. `timetree.py` packs them for approved people, see [MEMBERS.md](MEMBERS.md).

## Facts

The facts of a page come from databases that researchers have published. `SOURCES` in `facts.py` lists them. The introduction, more pictures, the map and the risk of dying out are not stored: the browser asks for them (see `site/js/live`).
Facts that were written by hand from single studies are not made here. They are in `site/data/studies.json`, see [the main README](../README.md#facts-written-by-hand).

**Finding the right organism.** Every row of a source is matched by its scientific name, and only inside the group that the source is about: a row of a bird table can only lead to a bird. Former names count
if they lead to one species. If two rows lead to the same species and neither has its present name, both are left out. Wikidata covers all life, so there a name counts only if Wikidata and our tree also agree on a group around it. How
large that group may be depends on the kind of name, see `enough()` in `wikidata.py`. This is what keeps the snail *Ficus variegata* apart from the fig tree *Ficus variegata*.

**Which value.** The sources of a fact have a fixed order, and the first one is shown. If another source is too far away from it, for example more than 1.6 times for the weight, the fact is left out. Values that a source marks as
guessed or taken from a relative are never used.

**Extinct species.** The rows of the Paleobiology Database are matched by their number, so equal names play no role. `extinct.py` takes from it what single finds tell. `studies.py` takes what researchers worked out from other tables, which are matched by name like those of living organisms.

- *Where the remains were buried* and the *rock formations* come from the places of the finds. Finds whose name is unsure count only if there are no others.
- *Measured fossils* are measurements of single bones or shells, not of the whole animal. A value far from the others of the species or of its group is left out, because some were typed in ten times too large.
- *Food, home and way of life* are given for whole groups in the database. They are dropped if the group is larger than an order (for the way of life, larger than a family), apart from a few groups listed in `facts.py` and `extinct.py` that are known to be alike, if they do not fit its members (`curated/group_facts_left_out.csv`), or if the rock around the fossils says otherwise. What another source says of the species itself takes their place. Where the two homes contradict each other, the page shows none, and where two databases disagree about the food of a fossil mammal, only the broader word, such as "plants".
- *Weight* is never measured. The value says what it was worked out from. If two sources differ by more than 1.6 times, the page shows both, and by more than 3 times none.
- *Type specimen* leaves out the county and the age, because the database gives them for the place and not for this fossil.

**Who named it.** Brackets around an author mean that a species had another genus at first. The Paleobiology Database also puts them around the authors of groups, and of species that came back to their first genus. There they are taken away.

**What misleads is left out.**

- Domestic animals have no weight, because breeds differ too much.
- Mammals whose embryo rests for weeks or months, such as seals and bears, have no length of pregnancy.
- Birds that lay into the nests of others have no number of eggs.
- Single values that turned out to be wrong are in `curated/facts_left_out.csv`.

**Pictures and articles.** A picture or an article about a larger group or a part of a species is kept together with the name of what it is about, so that the page can say so. Maps, logos and diagrams are not used as pictures. A branch without a name of its own that is nearly one group, such as the oaks, has the article and the picture of that group. Where the search in `wikidata.py` finds no article, or a wrong one, `curated/articles.csv` names it.

## Viruses

Names, groups, genes and kinds of hosts come from the official list of viruses by the International Committee on Taxonomy of Viruses (ICTV): the Master Species List, and the Virus Metadata Resource with an example virus for each species. Which virus was found in which organism
comes from Virus-Host DB. What was written by hand is in `site/data/viruses/texts.json`, see [the main README](../README.md#viruses).

**After a change of the tree,** the hosts have to be found again, because the numbers of the points change. `virus_hosts.py` does that with the tables of `points.mjs`. The website does not show hosts of another version on the tree, and `tests/viruses.test.mjs` fails.

**Finding a host on the tree.** Virus-Host DB names each host by its number at NCBI, and Open Tree knows many of these numbers. But NCBI sometimes joins two records, and then a number can lead to another organism. So a number counts only if a name fits too. If it does not help, the name alone is looked up,
only in the right part of life, and for a species, a group smaller than a class must be around both. Where the two databases disagree, `curated/virus_hosts.csv` decides, and the script names new cases.

- A strain counts as its species. A subspecies, a variety or a form stands for itself if the tree has it, such as the dog.
- If the tree has only the genus of a host, the website shows the genus, and says so. It also says so if a record names only a whole group, or if a group is not one single branch, such as *E. coli*.

**Which records are left out.** Those of viruses that are not in the official list, those without a host or without evidence, those of viruses that are only known from a sample, so that nobody knows the host for certain, and those that contradict the official list, for example if that says only "bacteria" and the record names an animal.

**A mistake in the official list** is corrected in `GENOMES` in `virus_map.py`, with the reason.

**When a new official list comes out,** about once a year, change the addresses in `VIRUSES` in `fetch.py`, and `RELEASE`, `LIST` and `EXAMPLES` in `virus_map.py`. Then run this, in this order:

```
python fetch.py
python virus_map.py        # stops and says so if the groups have changed
node virus_layout.mjs      # finds places for what is new, and moves the rest as little as possible: a minute or two
python virus_map.py        # writes the new map
node points.mjs && python virus_hosts.py
node --test ../tests/viruses.test.mjs
```

Look at every island afterwards. Then read again what was written by hand, because groups get new names, and some are split, such as the realm Monodnaviria in 2026. The test names every text whose group or virus is not in the list any more. A new realm needs a color in `site/js/virus/color.js` and a text, and the number of realms in the test.

Viruses that somebody saved need nothing: a favorite finds its species by the number at ICTV. That stays the same when a species moves to another group or gets another name, and only changes when a species is split or joined with another. Then the name is tried.

## Search

The names themselves are in the files of `write.py`. `everyday.mjs` and `spelling.mjs` write what the search box needs besides them, see [the main README](../README.md#search). Run both after every change of the tree, of a name, of the list of viruses or of their tables, in this order. The test fails if one of the two files is not up to date:

```
node everyday.mjs && node spelling.mjs
node --test ../tests/search.test.mjs
```

**Diseases and everyday words.** `curated/diseases.csv` and `curated/everyday_words.csv` name each organism by its scientific name and its id. The lines at their top explain the columns. The id decides: if an organism has another name now, the website gets the new one, and the script says so. It stops if an organism is gone, or if its name leads to another one. Then correct the table.

**Words for the spelling correction.** They come from the everyday names of organisms with an article in at least 8 languages of Wikipedia, from the scientific names of those with at least 12, and from the best-known names, the diseases and the everyday words.

**What a mistake costs** (`COST` and `WEIGH` in `site/js/spelling.js`) was found by trying. Wikipedia leads thousands of misspelled or slightly different names, such as "Tyranosaurus", to the right article. Half of the 8,287 that were used served for adjusting the numbers, and the other half only for measuring. Of this second half, the right organism comes first for 88%, and for 90% if the organism has an article in at least 40 languages. If you change a number, also try names that are spelled right: they must not be corrected.

## Corrections by hand

All are in `curated/`, one row each, with the reason and the source.

| File | What it corrects |
| --- | --- |
| `alive_or_extinct.csv` | Species that the databases get wrong or disagree about |
| `fossil_groups.csv`, `fossil_species.csv` | Extinct groups and species that the Paleobiology Database files in the wrong place |
| `living_tree.csv` | Branches of the living tree that Open Tree leaves open |
| `ranges.csv` | Time ranges of well-known species, from papers |
| `same_species.csv` | One species under two names |
| `key_dates.csv` | The most important splits, such as the origin of animals |
| `common_names.csv` | Everyday names |
| `date_studies_left_out.csv` | Studies that are not used |
| `key_papers.csv` | The papers behind the key dates, as they are shown on the website |
| `groups_corrected.csv` | Groups with a wrong or missing rank, such as the primates, or with a name that belongs elsewhere |
| `articles.csv` | Wikipedia's article for organisms and groups where the automatic search finds none, or a wrong one, such as the horse and the snakes |
| `facts_left_out.csv` | Facts of a source that are wrong or mislead |
| `group_facts_left_out.csv` | Food and homes that the Paleobiology Database gives for a whole fossil group, and that do not fit all or some of its members |
| `regions.csv` | States and provinces as the Paleobiology Database writes them, and how the page writes them |
| `extinct_late.csv` | Extinct organisms that the databases list as living, mostly subspecies and species known from old DNA |
| `virus_hosts.csv` | Hosts of viruses for which NCBI and Open Tree have different names under one number: the same organism, or only the same genus |
| `well_known.csv` | Everyday names for search and map: what to show, and other words that should find it |
| `diseases.csv`, `everyday_words.csv` | Not corrections: diseases, and words that are not among the names of organisms, for the search box |
| `pictures.csv` | The pictures, with author, license and source |

## Sources and licenses

See `DATA` in `write.py` for the tree, and `SOURCES` in `facts.py` for the facts. The website shows the same lists. For the viruses, see `site/js/virus/about.js` and `texts.json`.
