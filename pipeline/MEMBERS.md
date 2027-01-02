# TimeTree's dates for approved people

TimeTree lets people use its data and cite it, but not pass it on. So its dates are not in this repository, in its history, or in any test. They are in
one file that the owner uploads to the database behind the sign-in, and `site/js/timetree.js` lays them over the public tree in the browser of each approved
person. Nothing in `site/data` changes.

## Making the file

Needs the finished tree in `site/data`, the names of Open Tree's taxonomy (`fetch.py` downloads it), and TimeTree's tree as a Newick file, which TimeTree gives on request.

```
node export.mjs ../.cache/work/public
python timetree.py <Newick file> <folder outside this repository> --calculated ../.cache/work/calculated_private.csv.gz --left-out ../.cache/work/dates_left_out.csv.gz
```

The script refuses to write inside this repository. The two tables are optional. Each build makes them anew. A row has the age of a split, and the ids of two living organisms whose lines meet there:

- `--calculated` is just as private as TimeTree: ages by Duke and others 2026 that lean on TimeTree's tree of 2015, which `duke.py` keeps apart from the public ones.
- `--left-out`: the published dates that `dates.py` leaves out because they are doubtful, see `curated/dates_left_out.csv`. For thousands of splits, the only study that TimeTree has is one of these. There the file has no date from TimeTree.

TimeTree's file can have a note behind each split, such as `[&&NHX:node_id=TT5:precomputed_ci_low=1.5:precomputed_ci_high=2.5:study_count=6]` (invented numbers). Then the result also has the numbers of studies and the intervals, see below.

The result, `timetree-dates.bin`, has about 1 MB. To check it: `TIMETREE_FILE=<path> node --test ../tests/timetree.test.mjs`. To use it: sign in on the website as the owner,
press the round button at the top right, then **Settings**, and choose **Add the file**.

**After every change of the tree in `site/data`** the file has to be made and uploaded again, because it names points by their number. A file for another version is refused, and the map then shows the public dates.

## Rules

**Which split is which.** The species of both trees are linked by name, also by former names and synonyms. A split of TimeTree belongs to a split here if both have the same members, counted over the species
that both trees have. Up to 5% may differ, because a few names stand for two organisms and the trees sometimes disagree about one species.

**Which date the map uses.** In this order, each only where it fits:

1. dates checked by hand,
2. TimeTree,
3. the studies in the public data,
4. dates that TimeTree adjusted (see below),
5. calculated dates.

A date fits if its split is not older than the split it came from, not younger than a split inside it, and not younger than a fossil inside it. A date that does not fit stays on the card, with the reason.

**Adjusted dates.** Where studies of neighboring splits contradict each other, TimeTree moves their dates until they fit, which gives several splits in a row the same age. Such a split is marked, and says so on its card. Splits for which TimeTree has no study of its own count the same.

**Studies and intervals.** What the notes mean, compared with TimeTree's website and its [questions and answers](https://timetree.org/faqs):

- `study_count` is the number of studies that date this split.
- `precomputed_ci_low` and `precomputed_ci_high` are TimeTree's confidence interval, which tells how much the studies differ. It lies evenly around the date that the studies give, and it is cut off at 0 (today) and at 4,290 million years. So it is not the range from the youngest to the oldest study, and single studies can lie outside it. Both are 0 if there is none.
- TimeTree says that it gives the interval from five studies on. The file has one for many splits with fewer, and for some without any study, and TimeTree's own pages show it for many splits with three or four. Our cards keep to the rule of five.
- The date in the tree is the one after TimeTree adjusted it, but the interval belongs to the date before that. So for an adjusted split the card also tells the middle of the interval, which is what the studies give. It does so for any number of studies, unless the interval was cut off.

## Format

A gzip file. It starts with the lengths of 8 parts (4 bytes each), then the parts follow. "Numbers" are variable-length integers, as in [DATA.md](DATA.md). Ages are in units of 100 years.
There is one row for each split that TimeTree dates, or whose date or place on the map differs from the public one.

| Part | What is in it |
| --- | --- |
| 1 | JSON: `format`, `tree` (the version in `meta.json`), `points`, `source`, `splits` (how many TimeTree dates), `ranges` (whether part 8 is filled), `dated` (how many splits have each kind of date on the map) |
| 2 | Numbers: how much higher the point's number is than that of the row before |
| 3 | One state byte for each row, see below |
| 4 | Places on the map, 2 bytes each, for rows with bit 7 |
| 5 | Numbers: calculated ages, for rows of kind 3 |
| 6 | Numbers: TimeTree's ages, for rows with bit 3 |
| 7 | Numbers: TimeTree's ids, for rows with bit 3. The page of split 5 is https://www.timetree.org/timetable/v6/tt5 |
| 8 | Numbers, for rows with bit 3: how many studies, then, unless that is 0, the youngest and the oldest limit of the interval (both 0 if TimeTree has none) |

| Bits of the state byte | Meaning |
| --- | --- |
| 0 to 2 | The date that the map uses: 0 none, 1 checked by hand, 2 published, 3 calculated, 4 TimeTree, 5 the one in the public files |
| 3 | TimeTree has a date |
| 4 | TimeTree adjusted it |
| 5 and 6 | Why the map does not use TimeTree's date: 0 it does, 1 the date checked by hand wins, 2 a fossil is older, 3 the dates around it do not fit |
| 7 | The split has a new place on the map |

In the database it is stored as `timetree/0`, `timetree/1` and so on, in pieces of up to 900,000 bytes, because a document can hold 1 MB. Each has `data`, `pieces` (how many there are), `version` (the same for all) and `savedAt`.
