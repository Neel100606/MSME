/** Money is kept as NUMERIC(14,2) in Postgres. In JS we round to paise. */
const toPaise = (n) => Math.round(Number(n) * 100);
const round2 = (n) => Math.round(Number(n) * 100) / 100;
const fromNumeric = (v) => (v === null || v === undefined ? null : Number(v));

module.exports = { toPaise, round2, fromNumeric };
