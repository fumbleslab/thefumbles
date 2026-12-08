// Repetition code with majority vote: the exact chance the group answer is wrong
// when each of n members is independently wrong with probability p.
export function groupError(n, p) {
  if (n < 1) return NaN;
  const m = n % 2 ? n : n - 1; // an even group drops one so there is never a tie
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  let logC = 0, sum = 0;
  for (let k = 0; k <= m; k++) {
    if (k > 0) logC += Math.log(m - k + 1) - Math.log(k);
    if (k > m / 2) sum += Math.exp(logC + k * Math.log(p) + (m - k) * Math.log1p(-p));
  }
  return Math.min(1, sum);
}

// Sizes borrowed from real error-correcting codes (physical qubits, data + check).
export const MILESTONES = [
  { n: 17, name: 'Distance 3', note: 'Smallest surface code that fixes one error: 9 data + 8 check qubits.' },
  { n: 49, name: 'Distance 5', note: 'Surface code that fixes two errors: 25 data + 24 check qubits.' },
  { n: 97, name: 'Distance 7', note: 'Surface code that fixes three errors: 49 data + 48 check qubits.' },
  { n: 288, name: 'The Gross code', note: 'IBM research code [[144,12,12]]: 144 data + 144 check qubits.' },
];

export const pct = (x) => (x === 0 ? '0%' : x < 1e-6 ? `${(x * 100).toExponential(1)}%` : x < 0.001 ? `${(x * 100).toFixed(4)}%` : `${(x * 100).toFixed(x < 0.1 ? 2 : 1)}%`);
