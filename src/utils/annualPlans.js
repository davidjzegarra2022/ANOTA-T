// Plan anual: 365 días pagados de una vez con ~20 % de descuento sobre el
// precio diario normal (que NO cambia). El precio se redondea hacia abajo a
// un número terminado en 9: S/ 1.00 x día → S/ 289; S/ 1.50 x día → S/ 429.
export const ANNUAL_DAYS = 365
export const ANNUAL_DISCOUNT = 0.2

/** Precio del plan anual en soles (o null si el plan es gratis). */
export function annualPrice(pricePerDay) {
  const regular = Number(pricePerDay) * ANNUAL_DAYS
  if (!Number.isFinite(regular) || regular <= 0) return null
  const discounted = regular * (1 - ANNUAL_DISCOUNT)
  return Math.max(9, Math.floor(discounted / 10) * 10 - 1)
}

/** Todo lo que muestra la calculadora anual, con cifras reales. */
export function annualQuote(pricePerDay) {
  const price = annualPrice(pricePerDay)
  if (price == null) return null
  const regular = Math.round(Number(pricePerDay) * ANNUAL_DAYS * 100) / 100
  const savings = Math.round((regular - price) * 100) / 100
  return {
    price,
    regular,
    savings,
    perDay: Math.round((price / ANNUAL_DAYS) * 100) / 100,
    perMonth: Math.round((price / 12) * 100) / 100,
    freeDays: Math.floor(savings / Number(pricePerDay)),
    percent: Math.round((savings / regular) * 100),
  }
}

/** 'S/ 547.50' o 'S/ 429' (sin decimales cuando es entero). */
export function soles(n) {
  const v = Number(n)
  return `S/ ${Number.isInteger(v) ? v : v.toFixed(2)}`
}
