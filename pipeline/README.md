# How the tree data is made

These scripts turn public databases into the files in `site/data`. The format of those files is in [DATA.md](DATA.md).

```
pip install numpy pandas pytest
python fetch.py            # downloads, about 2 GB. Two files need a hand, see the top of the script
./build.sh                 # about 12 minutes and 12 GB of memory
python -m pytest tests     # the date rules
node landmarks.mjs         # also the last step of build.sh. Run it again after a change in its tables
node --test ../tests/data.test.mjs ../tests/site.test.mjs   # the finished files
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
| 11 | `landmarks.mjs` | Writes the list of well-known names and pictures, and corrects organisms that died out late |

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
| `extinct_late.csv` | Extinct organisms that the databases list as living, mostly subspecies and species known from old DNA |
| `well_known.csv` | Everyday names for search and map: what to show, and other words that should find it |
| `pictures.csv` | The pictures, with author, license and source |

## Sources and licenses

See `DATA` in `write.py`. The website shows the same list.
