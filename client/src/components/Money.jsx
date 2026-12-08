import { formatINR } from '../lib/format';

/** Shows an amount in rupees, colouring negatives red. */
export default function Money({ value, className = '' }) {
  const n = Number(value) || 0;
  return <span className={`${n < 0 ? 'text-red-600' : ''} ${className}`}>{formatINR(n)}</span>;
}
