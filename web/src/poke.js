// The hero toy: a repetition code you can poke. 17 Fumbles all know the answer is "yes".
import { fumbleSVG } from './fumble.js';

export function poke(root, n = 17) {
  const grid = root.querySelector('.poke-grid'), verdict = root.querySelector('.verdict'), count = root.querySelector('.count');
  const wrong = new Set();
  const seeds = Array.from({ length: n }, (_, i) => `poke-${i}`);
  grid.innerHTML = seeds.map((s, i) => `<button type="button" data-i="${i}" aria-pressed="false" aria-label="Fumble ${i + 1}, says yes">${fumbleSVG(s, { size: 80 })}</button>`).join('');
  const buttons = [...grid.children];
  function set(i, isWrong) {
    if (isWrong) wrong.add(i); else wrong.delete(i);
    const b = buttons[i];
    b.innerHTML = fumbleSVG(seeds[i], { size: 80, state: isWrong ? 'wrong' : 'ok' });
    b.setAttribute('aria-pressed', isWrong);
    b.setAttribute('aria-label', `Fumble ${i + 1}, says ${isWrong ? 'no' : 'yes'}`);
  }
  function judge() {
    const broken = wrong.size > n / 2;
    root.classList.toggle('broken', broken);
    verdict.textContent = broken ? 'No.' : 'Yes.';
    count.textContent = broken
      ? `${wrong.size} of ${n} are wrong. The group is fooled.`
      : wrong.size === 0 ? `All ${n} agree. Poke one.` : `${wrong.size} of ${n} are wrong. The group is still right. ${Math.floor(n / 2) + 1 - wrong.size} more would break it.`;
  }
  grid.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const i = Number(b.dataset.i);
    set(i, !wrong.has(i)); judge();
  });
  root.querySelector('[data-noise]').addEventListener('click', () => {
    buttons.forEach((_, i) => set(i, Math.random() < 0.25)); judge();
  });
  root.querySelector('[data-reset]').addEventListener('click', () => { buttons.forEach((_, i) => set(i, false)); judge(); });
  judge();
}
