# Tree of Life

An interactive tree of all known life, living and extinct, from today back to the last shared ancestor about 4.2 billion years ago.

| Folder | What is in it |
| --- | --- |
| `site/data` | The tree: about 2.5 million organisms, 170,000 of them extinct |
| `site` | The website: plain files, no build step and no libraries. `index.html`, `css`, `js`, fonts and pictures |
| `pipeline` | Scripts that make the data from public databases, and the corrections made by hand. Start with [its README](pipeline/README.md) |
| `firestore.rules` | Who may read and write what in the database behind the sign-in |
| `tests` | Checks on the data, the search, the trace, the favorites, the sign-in and the page itself. Run `node --test tests/*.test.mjs` (tried with Node 22) |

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
| `trace.js`, `trace-card.js` | Where the lines of up to five organisms or groups meet, and the panel that shows it |
| `favorites.js`, `favorites-card.js` | What someone keeps, in categories, and the card with it |
| `door.js`, `account.js`, `firebase-config.js` | Signing in on the opening page, the account card, and everything that talks to Firebase |
| `timetree.js` | Lays TimeTree's dates over the tree, for approved people |

What the map promises:

- A solid point is a published date and names its source. A hollow, fainter point is a date that researchers calculated. Everything else says that there is no date, or that the dates disagree.
- The line of an extinct organism ends at its youngest fossil. The bright part covers the time from its oldest to its youngest fossil.
- A dashed line is a fossil whose exact place is uncertain.

The trace keeps these promises too. If the point where lines meet has no date, it says so and names the closest dates around it. An address such as `#trace/Panthera_leo.o563151/Panthera_tigris.o42314` opens a trace.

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

- **To approve someone**, add a document to `approved` whose ID is their Google account's email address, all in small letters. It needs no fields. Delete it to shut them out. The addresses belong only there, never in this repository.
- **TimeTree's dates** are only for approved people, and TimeTree does not allow passing its data on. They are never in this repository. [MEMBERS.md](pipeline/MEMBERS.md) explains how the file is made. The owner adds it from the account card at the top right of the map.
- **If you change `firestore.rules`,** paste it into the Rules tab again. Changing the file here does nothing by itself.
- **Favorites** are one short text for each person, in the collection `favorites`. A change is made on what the database holds at that moment, so two devices do not undo each other's changes. Deleting a sign-in deletes them too.
- **If you change what is stored,** change the Privacy text in `site/js/about.js` too.

## Publishing

`.github/workflows/site.yml` checks every pull request. A push to `main` is checked the same way and then published to GitHub Pages, at https://rapidclock.github.io/tree-of-life/. This needs one setting: **Settings > Pages > Source: GitHub Actions**.

## Tests

`tests/page.test.mjs`, `tests/trace-page.test.mjs` and `tests/account.test.mjs` run in a real browser and need Playwright (`npm install --no-save playwright && npx playwright install chromium`). `tests/account.test.mjs` and `tests/rules.test.mjs` also need a pretend
Firebase on your own computer. It needs Java 21 or later:

```sh
npx firebase-tools@15.40.0 emulators:start --project demo-tree-of-life --only auth,firestore
```

What is missing is skipped. All dates from TimeTree in the tests are invented.

## Sources

The data comes from the Open Tree of Life, the Paleobiology Database, the Catalogue of Life, Duke and others 2026, NCBI, Wikidata and GRIN Taxonomy.
`site/data/sources.json` lists them with their licenses, together with every study behind a published date.
