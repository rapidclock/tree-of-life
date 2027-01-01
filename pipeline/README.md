# How the tree data is made

These scripts turn public databases into the files in `site/data`. The format of those files is in [DATA.md](DATA.md).

```
pip install numpy pandas pyarrow python-calamine pytest
python fetch.py            # downloads, about 5 GB. Two files need a hand, see the top of the script
./build.sh                 # about 17 minutes and 12 GB of memory
python -m pytest tests     # the date rules
node landmarks.mjs         # also a step of build.sh. Run it again after a change in its tables
node points.mjs && python facts.py   # the last step of build.sh. Run it again after a change in facts_left_out.csv or articles.csv: about 5 minutes and 7 GB
node --test ../tests/data.test.mjs ../tests/site.test.mjs ../tests/facts.test.mjs   # the finished files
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
| `well_known.csv` | Everyday names for search and map: what to show, and other words that should find it |
| `pictures.csv` | The pictures, with author, license and source |

## Sources and licenses

See `DATA` in `write.py` for the tree, and `SOURCES` in `facts.py` for the facts. The website shows the same lists.
