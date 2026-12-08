// The 17 rules, shared by the server (to judge) and the site (to explain). Each returns
// [true|false, what was found] or null when the data is missing, which means the Fumble abstains.
const n1 = (v) => (Math.round(v * 100) / 100).toString(); // two decimals, so 5.04% never reads as a pass at 5%
const has = (v) => v !== null && v !== undefined;
const rule = (id, group, label, test) => ({ id, group, label, test });

export const RULES = [
  rule('top1', 'Holders', 'Biggest wallet holds 5% or less', (f) => has(f.top1) && [f.top1 <= 5, `Biggest wallet holds ${n1(f.top1)}%`]),
  rule('top10', 'Holders', 'Top 10 wallets hold 30% or less', (f) => has(f.top10) && [f.top10 <= 30, `Top 10 hold ${n1(f.top10)}%`]),
  rule('creator', 'Holders', 'Creator holds 5% or less', (f) => has(f.creatorShare) && [f.creatorShare <= 5, `Creator wallet holds ${n1(f.creatorShare)}%`]),
  rule('crowd', 'Holders', 'At least 50 holder wallets', (f) => has(f.wallets) && [f.wallets >= 50, `${f.wallets} wallets hold it`]),
  rule('gifts', 'Holders', 'Creator sent no tokens to other wallets', (f) => has(f.gifted) && [f.gifted === 0, f.gifted === 0 ? 'No transfers from the creator to wallets' : `Creator sent tokens to ${f.gifted} wallet(s)`]),
  rule('early', 'Holders', 'First-seconds buyers hold 15% or less', (f) => has(f.earlyShare) && [f.earlyShare <= 15, `First-seconds buyers hold ${n1(f.earlyShare)}%`]),
  rule('tax', 'Launch', 'Creator tax is 3% or less', (f) => has(f.taxPct) && [f.taxPct <= 3, `Creator tax is ${n1(f.taxPct)}%`]),
  rule('ticker', 'Launch', 'No older Pons token used this ticker', (f) => has(f.tickerTwins) && [f.tickerTwins === 0, f.tickerTwins === 0 ? 'First on Pons with this ticker' : `${f.tickerTwins} older token(s) with this ticker`]),
  rule('name', 'Launch', 'No older Pons token used this name', (f) => has(f.nameTwins) && [f.nameTwins === 0, f.nameTwins === 0 ? 'First on Pons with this name' : `${f.nameTwins} older token(s) with this name`]),
  rule('serial', 'Launch', 'Creator made at most 2 other tokens in 7 days', (f) => has(f.creatorOthers) && [f.creatorOthers <= 2, `${f.creatorOthers} other launch(es) in 7 days`]),
  rule('about', 'Launch', 'Has a real description', (f) => has(f.description) && [f.description >= 40, `Description is ${f.description} characters`]),
  rule('site', 'Links', 'Website answers', (f) => f.website && [!!f.website.ok, f.website.missing ? 'No website listed' : f.website.ok ? 'Website answers' : f.website.status ? `Website returned ${f.website.status}` : f.website.reason === 'only plain https' ? 'Website is not served over https' : 'Website did not answer']),
  rule('xlink', 'Links', 'Links to an X account', (f) => has(f.x) && ((ok) => [ok, ok ? 'X account linked' : f.x ? 'X link is not an account page' : 'No X link listed'])(/^https?:\/\/(www\.)?(x|twitter)\.com\/(?!i\/|search|intent|home)[A-Za-z0-9_]{1,15}\/?(\?.*)?$/.test(f.x))),
  rule('named', 'Links', 'Website mentions this token', (f) => has(f.siteNames) && [f.siteNames, f.siteNames ? 'Name or address found on the website' : 'Neither name nor address in the page source']),
  rule('alive', 'Trading', 'Traded in the last hour', (f) => has(f.minutesSinceTrade) && [f.minutesSinceTrade <= 60, `Last trade ${f.minutesSinceTrade < 90 ? `${Math.round(f.minutesSinceTrade)} min` : `${Math.round(f.minutesSinceTrade / 60)} h`} ago`]),
  rule('traders', 'Trading', 'At least 20 traders in the last 100 trades', (f) => has(f.traders) && [f.traders >= 20, `${f.traders} different traders`]),
  rule('whale', 'Trading', 'No single trader above 25% of recent volume', (f) => has(f.biggestTrader) && [f.biggestTrader <= 25, `Largest trader is ${n1(f.biggestTrader)}% of volume`]),
];

export function judge(facts) {
  const checks = RULES.map((r) => {
    const out = r.test(facts);
    return { id: r.id, group: r.group, label: r.label, vote: out ? (out[0] ? 'yes' : 'no') : 'abstain', found: out ? out[1] : 'Data not available' };
  });
  const count = (v) => checks.filter((c) => c.vote === v).length;
  const yes = count('yes'), no = count('no'), abstain = count('abstain');
  const verdict = yes + no < 9 ? 'unsure' : yes > no ? 'steady' : 'shaky';
  return { checks, yes, no, abstain, verdict };
}

export const VERDICTS = {
  steady: { title: 'Looks steady.', line: 'Most Fumbles found nothing odd.' },
  shaky: { title: 'Looks shaky.', line: 'Most Fumbles raised a hand.' },
  unsure: { title: "Can't tell.", line: 'Too few Fumbles could read their data.' },
};
