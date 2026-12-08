import { $, chrome, onState, num } from './shared.js';
import './docs.css';
import { groupError, pct } from './math.js';
import { RULES } from './rules.js';

chrome('docs');
$('#rule-table').innerHTML = RULES.map((r, i) => `<tr><td>${i + 1}</td><td>${r.group}</td><td>${r.label}</td></tr>`).join('');
$('#vote-table').innerHTML = [1, 3, 17, 49, 97, 287].map((n) => `<tr><td>${n}</td>${[0.01, 0.1, 0.3].map((p) => `<td>${pct(groupError(n, p))}</td>`).join('')}</tr>`).join('');
onState((s) => {
  if (!s) return;
  $('#d-token').innerHTML = s.launched ? `<code>${s.token}</code> · <a href="${s.buyUrl}" rel="noopener" target="_blank">Pons page</a>` : 'Token opens at launch.';
  $('#d-count').textContent = s.launched && !s.holders.indexing ? num(s.holders.count) : '—';
  $('#d-block').textContent = s.holders.lastBlock ?? '—';
  if (s.vote) $('#d-vote').innerHTML = `<code>${s.vote.address}</code> · <a href="https://repo.sourcify.dev/contracts/full_match/4663/${s.vote.address}/" rel="noopener" target="_blank">Source on Sourcify</a> · ${s.vote.token ? `${s.vote.voters} voters, ${s.vote.fumbled} fumbled` : 'token set at launch'}`;
});
