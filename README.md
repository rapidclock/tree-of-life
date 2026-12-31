# Tree of Life

An interactive tree of all known life, living and extinct, from today back to the last shared ancestor about 4.2 billion years ago.

| Folder | What is in it |
| --- | --- |
| `site/data` | The tree: about 2.5 million organisms, 170,000 of them extinct |
| `site` | The website: plain files, no build step and no libraries. `index.html`, `css`, `js`, fonts and pictures |
| `pipeline` | Scripts that make the data from public databases, and the corrections made by hand. Start with [its README](pipeline/README.md) |
| `tests` | Checks on the data, the search and the page itself. Run `node --test tests/*.test.mjs` (tried with Node 22) |

To see the website on your own computer, run `python3 -m http.server 8000 --directory site` and open http://localhost:8000.

## How the website works

| File in `site/js` | What it does |
| --- | --- |
| `main.js` | Puts everything together: opening things, addresses, the loop that draws each frame |
| `tree-data.js`, `bytes.js` | Load the tree piece by piece and keep it in plain columns |
| `scale.js` | The time scale, the periods of Earth's history, how ages are written |
| `camera.js`, `input.js` | Where the map is, and how mouse, trackpad, touch and keyboard move it |
| `scene.js`, `gl.js` | Choose which branches to draw, and draw them with WebGL 2 |
| `labels.js` | Names on the map |
| `timeline.js`, `sky.js` | The timeline on the right and the background |
| `search.js`, `finder.js`, `landmarks.js` | Search, its box, and the best-known names |
| `cards.js`, `words.js`, `about.js` | The texts: facts of groups, pages of organisms, dates and their sources |

What the map promises:

- A solid point is a published date and names its source. A hollow, fainter point is a date that researchers calculated. Everything else says that there is no date.
- The line of an extinct organism ends at its youngest fossil. The bright part covers the time from its oldest to its youngest fossil.
- A dashed line is a fossil whose exact place is uncertain.

The browser checks in `tests/page.test.mjs` need Playwright (`npm install --no-save playwright && npx playwright install chromium`). Without it they are skipped.

The data comes from the Open Tree of Life, the Paleobiology Database, the Catalogue of Life, Duke and others 2026, NCBI, Wikidata and GRIN Taxonomy.
`site/data/sources.json` lists them with their licenses, together with every study behind a published date.
