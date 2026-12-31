# Tree of Life

An interactive tree of all known life, living and extinct, from today back to the last shared ancestor about 4.2 billion years ago.

| Folder | What is in it |
| --- | --- |
| `site/data` | The tree: about 2.5 million organisms, 170,000 of them extinct |
| `site/js` | Code of the website. So far only the reader for the data files |
| `pipeline` | Scripts that make the data from public databases, and the corrections made by hand. Start with [its README](pipeline/README.md) |
| `tests` | Checks on the finished data. Run `node --test tests/data.test.mjs` |

The data comes from the Open Tree of Life, the Paleobiology Database, the Catalogue of Life, Duke and others 2026, NCBI, Wikidata and GRIN Taxonomy.
`site/data/sources.json` lists them with their licenses, together with every study behind a published date.
