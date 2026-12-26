import Decimal from 'decimal.js';

export type BudgetLine = { description: string; quantity: string; unitPrice: string };
export type Adjustment = { description: string; amount: string; approved: boolean };

const zeroDigits = ['BIF', 'CLP', 'DJF', 'GNF', 'ISK', 'JPY', 'KMF', 'KRW', 'PYG', 'RWF', 'UGX', 'VND', 'VUV', 'XAF', 'XOF', 'XPF'];
const threeDigits = ['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND'];
export const currencyDigits = (currency: string) => (zeroDigits.includes(currency) ? 0 : threeDigits.includes(currency) ? 3 : 2);

const plain = /^\d{1,12}(\.\d{1,6})?$/;
const signed = /^-?\d{1,12}(\.\d{1,6})?$/;

/** Exact-decimal total. A missing quantity or price makes the total unknown, never zero. */
export function budgetTotal(lines: BudgetLine[], adjustments: Adjustment[], currency: string) {
  const digits = currencyDigits(currency);
  let sum = new Decimal(0);
  let missing = 0;
  let invalid = 0;
  for (const line of lines) {
    if (!line.quantity || !line.unitPrice) missing++;
    else if (!plain.test(line.quantity) || !plain.test(line.unitPrice)) invalid++;
    else sum = sum.plus(new Decimal(line.quantity).times(line.unitPrice));
  }
  for (const adjustment of adjustments) {
    if (!signed.test(adjustment.amount)) invalid++;
    else if (adjustment.approved) sum = sum.plus(adjustment.amount);
  }
  const total = missing || invalid || !lines.length ? null : sum.toDecimalPlaces(digits, Decimal.ROUND_HALF_UP).toFixed(digits);
  return { total, missing, invalid };
}

export function lineTotal(line: BudgetLine, currency: string) {
  if (!plain.test(line.quantity) || !plain.test(line.unitPrice)) return null;
  const digits = currencyDigits(currency);
  return new Decimal(line.quantity).times(line.unitPrice).toDecimalPlaces(digits, Decimal.ROUND_HALF_UP).toFixed(digits);
}

export const isOverCeiling = (total: string | null, ceiling: string) => !!total && !!ceiling && new Decimal(total).greaterThan(ceiling);
