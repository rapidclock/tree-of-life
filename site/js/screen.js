// What kind of screen this is. The styles for phones are in css/phone.css, under the same conditions.

/** Tests without a browser have no screen to ask about. */
const ask = query => globalThis.matchMedia?.(query) ?? { matches: false, addEventListener() {} };

/** A phone held upright, or a window as narrow as that: pages come up from below, and the menu is a bar at the lower edge. */
export const slim = ask('(max-width: 759px) and (min-height: 481px), (max-width: 559px)');

/** A phone on its side, or a window as low as that: the layout of a computer, closer together. */
export const low = ask('(max-height: 480px) and (min-width: 560px)');

/** Fingers instead of a mouse. */
export const touch = ask('(pointer: coarse)');

/** Tells the styles how much of the page can be seen: a keyboard on the screen covers the lower part without making the page smaller. */
export function watchKeyboard() {
  const view = window.visualViewport, tell = () => document.documentElement.style.setProperty('--seen', `${Math.round(view.height)}px`);
  if (!view) return;
  view.addEventListener('resize', tell);
  tell();
}
