// Serves the website for the browser tests, with some of its files replaced.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, normalize } from 'node:path';

export let chromium, devices;
try {
  ({ chromium, devices } = createRequire(import.meta.url)('playwright'));
} catch { /* not installed */ }

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

/** `instead`: { path in site: text to serve in its place }. Returns { home, close }. */
export async function serve(instead = {}, port = 0) {
  const server = createServer(async (request, response) => {
    const path = normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname)).replace(/\/$/, '/index.html');
    try {
      const body = instead[path] ?? await readFile(new URL(`../../site${path}`, import.meta.url));
      response.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' }).end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise(ready => server.listen(port, '127.0.0.1', ready));
  return { home: `http://localhost:${server.address().port}/`, close: () => server.close() };
}

export const launch = () => chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

/** Takes the place of site/js/account.js: someone on the guest list is always signed in, and nothing goes to Firebase. Favorites stay in the browser. */
export const ALWAYS_IN = `
export const connect = async () => {};
export const watch = tell => tell({ id: 'test', email: 'guest@example.com', name: 'Guest' });
export const lookUp = async () => ({ owner: false });
export const readGuests = async () => [], addGuest = async () => true, removeGuest = async () => {};
export const readDates = async () => null;
export const signIn = async () => {}, signOut = signIn, deletion = () => signIn, saveDates = signIn, problem = () => 'test';
export const readFavorites = async () => localStorage.getItem('favorites');
export const changeFavorites = async (id, change) => {
  localStorage.setItem('favorites', change(localStorage.getItem('favorites')));
  return localStorage.getItem('favorites');
};
`;
