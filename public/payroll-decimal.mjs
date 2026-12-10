// Rational values are internal only. Public API and persistent monetary fields remain integer kopecks.
// Convert the canonical decimal spelling of a JSON number, rather than its binary IEEE fraction.
export const zero = [0n, 1n];
function gcd(a, b) {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b) [a, b] = [b, a % b];
  return a || 1n;
}
function fraction(n, d) {
  if (d === 0n) throw new RangeError('division by zero');
  if (d < 0n) { n = -n; d = -d; }
  const g = gcd(n, d);
  return [n / g, d / g];
}
export function decimal(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new TypeError('finite JSON number required');
  const match = /^(-?)(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(String(value));
  if (!match) throw new TypeError('invalid decimal');
  const [, sign, int, frac = '', exponent = '0'] = match;
  const power = Number(exponent) - frac.length;
  const n = BigInt(int + frac) * (sign ? -1n : 1n);
  return power >= 0 ? fraction(n * 10n ** BigInt(power), 1n) : fraction(n, 10n ** BigInt(-power));
}
export const add = (a,b) => fraction(a[0]*b[1]+b[0]*a[1],a[1]*b[1]);
export const sub = (a,b) => fraction(a[0]*b[1]-b[0]*a[1],a[1]*b[1]);
export const mul = (a,b) => fraction(a[0]*b[0],a[1]*b[1]);
export const div = (a,b) => fraction(a[0]*b[1],a[1]*b[0]);
export function compare(a,b) {
  const n = a[0]*b[1]-b[0]*a[1];
  return n < 0n ? -1 : n > 0n ? 1 : 0;
}
// Round once at the end of each payable component, ties away from zero.
export function round([n,d]) {
  const sign = n < 0n ? -1n : 1n;
  if (n < 0n) n = -n;
  const rounded = sign * ((2n*n+d)/(2n*d));
  const value = Number(rounded);
  if (!Number.isSafeInteger(value)) throw new RangeError('amount exceeds exact integer range');
  return value;
}
export const numeric = ([n,d]) => Number(n)/Number(d);
