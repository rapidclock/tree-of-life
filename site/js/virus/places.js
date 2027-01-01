// The menu on the name of the site, at the top left. It says where the visitor is, and leads to the whole tree or to all viruses.

import { number } from '../words.js';

const $ = selector => document.querySelector(selector);

export class Places {
  constructor(side) {
    const { app, does } = side, brand = $('#brand'), menu = $('#places');
    Object.assign(this, { side, brand, menu });
    const row = (id, name, note) => `<button type="button" role="menuitemradio" data-place="${id}">${brand.querySelector(`svg.of-${id}`).outerHTML}<span><b>${name}</b><small>${note}</small></span><svg class="here" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></button>`;
    menu.innerHTML = row('tree', 'Tree of Life', `${number(app.tree.meta.tips)} members, living and extinct`) + row('viruses', 'Viruses', 'On a map of their own');
    brand.onclick = () => (menu.hidden ? this.open() : this.close());
    menu.onclick = e => {
      const place = e.target.closest('[data-place]');
      if (!place) return;
      this.close();
      if (place.dataset.place === 'viruses') side.show();
      else does.home();
    };
    menu.onkeydown = brand.onkeydown = e => {
      const rows = [...menu.children], at = rows.indexOf(document.activeElement), step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (e.key === 'Escape' && !menu.hidden) this.close();
      else if (step) {
        if (menu.hidden) this.open();
        else rows[(at + step + rows.length) % rows.length].focus();
      } else return;
      e.preventDefault();
      e.stopPropagation();
    };
    document.addEventListener('pointerdown', e => {
      if (!e.target.closest('#places, #brand')) this.close(false);
    });
    menu.addEventListener('focusout', e => {
      if (e.relatedTarget && !e.relatedTarget.closest('#places, #brand')) this.close(false);
    });
  }

  /** How many viruses there are is only known after they have loaded. */
  tell(count) {
    this.menu.querySelector('[data-place="viruses"] small').textContent = `${number(count)} species, on a map of their own`;
  }

  open() {
    const { brand, menu, side } = this, here = side.on ? 'viruses' : 'tree';
    if (side.app.locked) return;
    for (const row of menu.children) row.setAttribute('aria-checked', row.dataset.place === here);
    menu.hidden = false;
    brand.setAttribute('aria-expanded', true);
    menu.querySelector(`[data-place="${here}"]`).focus({ preventScroll: true });
  }

  close(back = true) {
    const { brand, menu } = this;
    if (menu.hidden) return;
    menu.hidden = true;
    brand.setAttribute('aria-expanded', false);
    if (back) brand.focus({ preventScroll: true });
  }
}
