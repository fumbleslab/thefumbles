import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import Lenis from 'lenis';
import { $, $$, chrome, onState, get, reduced, num, usd } from './shared.js';
import './home.css';
import { poke } from './poke.js';
import { lookup } from './card.js';
import { checker } from './checker.js';
import { fumbleSVG } from './fumble.js';
import { MILESTONES, groupError, pct } from './math.js';

gsap.registerPlugin(ScrollTrigger, SplitText);
chrome('home');
checker($('#checker'));
poke($('#poke'));
lookup($('#lookup'), () => get('/api/holders').then((d) => d.rows));

// contract box in the hero
let token = null;
$('#ca-copy').addEventListener('click', async (e) => {
  try { await navigator.clipboard.writeText(token); e.target.textContent = 'Copied'; } catch { e.target.textContent = 'Copy failed'; }
  setTimeout(() => { e.target.textContent = 'Copy'; }, 1600);
});

// milestones + live wall
const stones = $('.stones'), wall = $('.wall');
let drawnCount = -1;
async function paint(s, err) {
  token = s?.token ?? null;
  $('#ca-v').textContent = token ?? (s ? 'CA at launch' : err ? 'Live data offline' : '…');
  $('#ca-copy').disabled = !token;
  $('#ca-buy').hidden = !token;
  if (token) $('#ca-buy').href = s.buyUrl;
  $('#ca-note').textContent = token
    ? `Robinhood Chain · mcap ${usd(s.market?.marketCapUsd)} · ${s.holders.indexing ? 'counting' : num(s.holders.count)} Fumbles`
    : `Robinhood Chain · launching on Pons${s?.launchAt ? ` · ${new Date(s.launchAt).toUTCString().slice(5, 22).replace(/ (\d\d:\d\d)$/, ', $1')} UTC` : ''}`;

  const have = s?.launched && !s.holders.indexing ? s.holders.count : 0;
  stones.innerHTML = MILESTONES.map((m) => `<li class="${have >= m.n ? 'done' : ''}"><span class="n">${m.n}</span><span class="t">${m.name}</span><span class="d">${m.note}</span><i style="--p:${Math.min(1, have / m.n)}"></i></li>`).join('');
  if (!s) { if (err) wall.innerHTML = '<p class="empty">Live data did not load. It retries on its own.</p>'; return; }
  if (!s.launched) { wall.innerHTML = '<p class="empty">The grid is empty. The first Fumbles arrive at launch.</p>'; return; }
  if (s.holders.indexing) { wall.innerHTML = '<p class="empty">Reading transfers from the chain…</p>'; return; }
  if (have === drawnCount) return;
  try {
    const { rows } = await get('/api/holders');
    drawnCount = have;
    wall.innerHTML = rows.length ? rows.slice(-48).map((r) => fumbleSVG(r.address, { size: 64 })).join('') : '<p class="empty">No wallets hold yet.</p>';
  } catch { wall.innerHTML = '<p class="empty">The holder list did not load. It retries on its own.</p>'; drawnCount = -1; }
}
paint(null, null);
onState(paint);

// loader: slanted progress line, gone when the hero art is ready (4 s at most)
// headings rise out of a mask, word by word (hero) and line by line (sections)
const heroWords = reduced ? [] : SplitText.create('.hero h1', { type: 'words', mask: 'words' }).words;
const loader = $('#loader');
const progress = { v: 0 };
const render = () => {
  $('#pct').textContent = `herding Fumbles ${String(Math.round(progress.v)).padStart(3, '0')}%`;
  $('b', loader).style.scale = `${progress.v / 100} 1`;
};
const creep = reduced ? null : gsap.to(progress, { v: 88, duration: 1.2, ease: 'power2.out', onUpdate: render });
let opened = false;
function open() {
  if (opened) return;
  opened = true;
  creep?.kill();
  if (reduced) { loader.remove(); return; }
  gsap.timeline()
    .to(progress, { v: 100, duration: 0.3, onUpdate: render })
    .to(loader, { autoAlpha: 0, duration: 0.4, onComplete: () => loader.remove() })
    .from('.art img', { scale: 1.14, duration: 2, ease: 'expo.out' }, '<')
    .from(heroWords, { yPercent: 110, stagger: 0.07, duration: 1.1, ease: 'expo.out' }, '<0.15')
    .from('.hero .eyebrow, .hero .lede, .hero .cta, .ca', { y: 18, autoAlpha: 0, stagger: 0.07, duration: 0.7, ease: 'power3.out' }, '<0.15');
}
const art = $('.art img');
if (art.complete) open(); else art.addEventListener('load', open, { once: true });
setTimeout(open, 4000);

if (!reduced) {
  const lenis = new Lenis({ anchors: true });
  lenis.on('scroll', ScrollTrigger.update);
  gsap.ticker.add((t) => lenis.raf(t * 1000));
  gsap.ticker.lagSmoothing(0);
  gsap.to('.art', { yPercent: 14, ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true } });
  $$('.block .head').forEach((h) => {
    const title = $('h2', h);
    SplitText.create(title, { type: 'lines', mask: 'lines', linesClass: 'split-line', autoSplit: true, onSplit: (self) => gsap.from(self.lines, { yPercent: 105, stagger: 0.08, duration: 1.1, ease: 'expo.out', scrollTrigger: { trigger: h, start: 'top 85%' } }) });
    gsap.from([...h.children].filter((c) => c !== title), { y: 24, autoAlpha: 0, stagger: 0.08, duration: 0.8, ease: 'power3.out', scrollTrigger: { trigger: h, start: 'top 85%' } });
  });
  gsap.from('.steps li', { y: 40, autoAlpha: 0, stagger: 0.12, duration: 0.7, ease: 'power3.out', scrollTrigger: { trigger: '.steps', start: 'top 85%' } });
  gsap.from('.poke-grid button', { scale: 0, rotate: -40, stagger: { each: 0.03, from: 'random' }, duration: 0.6, ease: 'back.out(2)', scrollTrigger: { trigger: '.poke-board', start: 'top 80%' } });
  gsap.fromTo('footer .big', { xPercent: 8 }, { xPercent: -4, ease: 'none', scrollTrigger: { trigger: 'footer', start: 'top bottom', end: 'bottom bottom', scrub: true } });
  addEventListener('load', () => ScrollTrigger.refresh());
}

// odds scene: scrubbing adds Fumbles one by one; the group error is the exact binomial value
{
  const dots = $$('.odds-row i'), nEl = $('#o-n'), eEl = $('#o-e');
  const show = (n) => {
    dots.forEach((d, i) => { d.classList.toggle('off', i >= n); d.classList.toggle('bad', n >= 3 && i === 1); });
    nEl.textContent = n;
    eEl.textContent = pct(groupError(n, 0.1));
  };
  if (reduced) show(17);
  else {
    gsap.matchMedia().add({ wide: '(min-width: 821px)', narrow: '(max-width: 820px)' }, (ctx) => {
      const state = { n: 1 };
      show(1);
      gsap.to(state, {
        n: 17, ease: 'none',
        onUpdate: () => show(Math.round(state.n)),
        scrollTrigger: { trigger: '.odds', start: ctx.conditions.wide ? 'center center' : 'top 18%', end: ctx.conditions.wide ? '+=900' : '+=520', pin: true, scrub: 0.4, anticipatePin: 1 },
      });
      return () => show(17);
    });
  }
}
