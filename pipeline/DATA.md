# The data files

Everything the website loads is in `site/data`. `site/js/tree-data.js` reads it, in the browser and in Node.

| File | What it holds |
| --- | --- |
| `meta.json` | Version, totals, rank names, colors, the time scale, and `late`: extinct organisms that the tree files list as living |
| `landmarks.json` | About 7,300 well-known organisms and groups, and the pictures. The website keeps them in memory |
| `sources.json` | The data sources, every study behind a published date, and the hand-checked key dates with their papers (`papers`: DOI and short citation) |
| `tree/N.bin` | A piece of the tree. File 0 holds the root and the largest groups. The others are loaded when a group is opened |
| `search.json` | For each start of a word, the search file that holds it |
| `search/N.bin` | Names, with the number of the point each one leads to |

All `.bin` files are gzip files. Inside is a row of part lengths (32-bit, little-endian), then the parts one after the other.
Numbers in the parts are "varints": 7 bits to a byte, lowest first, and the top bit says that more follows.

## Points

A **point** is an organism (a tip), a named group, or a split without a name. Each point has a **number**: its place when the
whole tree is read branch by branch, so the points inside a group are the numbers that directly follow it. Numbers change with each
new build. To keep an organism (a favorite, for example), keep its **id**, not its number: an Open Tree id, or a Paleobiology Database id
when the flag `fossilId` is set.

Ages are in units of 100 years in the files and in millions of years in the reader.

The reader keeps what the map needs in columns, such as `tree.tips[p]`, where `p` is the row of a point that is loaded. `tree.number[p]` is its number, and `tree.locate(number)`
loads and returns the row. The rest comes from `tree.details(p)`.

| Field in the reader | Meaning |
| --- | --- |
| `name`, `rank`, `common`, `older` | Scientific name, rank, English names (the best one first), former names |
| `also` | Other groups that are the same point, because each has only one branch. Largest first |
| `nearly` | Groups that are not one branch in Open Tree, but nearly: `inside` is the share of the group that is here, `pure` the share of what is here that belongs to it, both in percent and at least 80. The daisy family is one. A point can have such a group and no name of its own |
| `page` | Title of the English Wikipedia page, or empty |
| `fame` | 0 to 255, from the number of Wikipedia languages. Used to order names |
| `kind`, `age` | The date of the split, see below |
| `life` | For extinct organisms: `first` and `last` (age of the oldest and of the youngest fossil, each as older and younger limit) and `finds`, the number of dated records |
| `uncertain` | 0 the place is known. 1 only a broad group is known. 2 the fossil is older than its group, so it was moved back along the line. 3 its group is not one branch |
| `line` | An extinct group on the line that leads to a living group |
| `ring` | Where the point is drawn, from 0 (center) to 1 (rim, today). In the file it is a place in time, 0 to 1. For points without a date this is **only a drawing position**, spaced evenly between dated points. It is not an estimate and must never be shown as an age |
| `end` | Where the last line inside ends: 1 is today, less for extinct organisms and groups with dated fossils |
| `tips`, `size`, `gone` | Organisms, points and extinct organisms inside |
| `late` | For an organism from the list `late`: what to say about it, and the source |

Flags: `extinct` 1, `form` 2 (a fossil named for one part only, such as a leaf or a tooth), `cross` 4 (a cross between species), `sample` 8 (a strain or
an unnamed sample, not a species), `unlisted` 16 (only Open Tree knows the name), `fossilId` 32, `recent` 64 (died out recently, no dated fossils),
`doubt` 128 (the life span rests on unsure records only, or a stray record was set aside).

## Dates

| `kind` | Meaning | What comes with it |
| --- | --- | --- |
| 0 | No date | |
| 1 | A key date, checked by hand | `key`: its place in `key_dates` in `sources.json` (what, oldest, youngest, kind, paper) |
| 2 | Published | `age` is the middle one of the studies, `low` and `high` the youngest and oldest study, `studies` their places in `sources.json` |
| 3 | Calculated by Duke and others 2026 | `age` only. Must look different from a published date |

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
9. dates. Kind 1: age, key. Kind 2: age, number of studies, then low and high if there is more than one, then the studies. Kind 3: age
10. life spans: youngest age of the last fossil, then the three steps up to the oldest age of the first one, then the number of finds
11. ids (named points only)
12. text, one line for each named point: name, common names, also, older names, page, nearly, with tabs between them. A point that only has `nearly` counts as named here, with an empty name and id 0

## A search file

Part 1 holds the number of groups and the size of each. Then for each entry: the step from the number before it, the rank, the fame, flags
(1 the name is not exactly one branch, 2 extinct, 4 sample), and a line of text: name, common names, older names.
In `search.json` a key is the start of a word. `key^` has only the best-known names, for short questions, and `key$` the names with exactly this word.

## meta.json: `late`

Each entry is `[number, Open Tree id, text, source, life]`. The tree files list these organisms as living, but they are extinct. The reader marks them as extinct, counts them,
and ends their lines if `life` is given (`[oldest, younger limit, older limit, youngest, finds]`). The list comes from `pipeline/curated/extinct_late.csv`.

## landmarks.json

- `points`: `[number, rim, tips, fame, flags, rank, name, everyday names, other words that find it, oldest, youngest]`, best known first. `rim` is the place on the rim, counted in organisms.
  Flags: 1, 2 and 4 as in a search file, 8 a group, 16 the everyday names were picked by hand and replace those in the tree files.
- `pictures`: `[file, number, name, what it shows, author, license, page of the license, page of the picture, center x, center y, place in faces.jpg]`
- `ranges`: `[number, DOI, ...]`, the studies behind a fossil range that is not from the Paleobiology Database
- `mistaken`: numbers of fossil groups that have the fame and the Wikipedia page of a living group with the same name in the tree files

## Adding TimeTree later

TimeTree's data is kept behind the login and must never be written to this folder. It can be laid over the public tree in the browser: a table
from point id to TimeTree's age, range, number of studies and NCBI id. Splits without a name can be found by two organisms inside them, on both
sides. Nothing here has to be rebuilt for that.
