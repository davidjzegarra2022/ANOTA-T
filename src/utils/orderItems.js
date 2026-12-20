// Detalle del pedido (plan Pro): qué compró el cliente — producto, cantidad y
// precio unitario (opcional). Se guarda en orders.items como una lista JSON
// plana: [{ name, qty, price }]. Ver sql/2026-12-20-aviso-previo-y-detalle-de-pedido.sql.

export const MAX_ITEMS = 50

export function emptyItem() {
  return { name: '', qty: '1', price: '' }
}

function toNumber(v) {
  if (v === '' || v == null) return null
  const n = Number(String(v).replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/**
 * Limpia lo que escribió el cliente: quita filas sin producto, cantidades
 * raras (pasan a 1) y precios inválidos (quedan vacíos). Devuelve la forma
 * que se guarda en la base.
 */
export function cleanItems(items) {
  // eslint-disable-next-line no-control-regex -- se quitan a propósito
  const txt = (v) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120)
  return (Array.isArray(items) ? items : [])
    .map((it) => {
      const name = txt(it?.name)
      const q = toNumber(it?.qty)
      const p = toNumber(it?.price)
      return {
        name,
        qty: q != null && q > 0 && q <= 99999 ? Math.round(q * 100) / 100 : 1,
        price: p != null && p >= 0 && p <= 9999999 ? Math.round(p * 100) / 100 : null,
      }
    })
    .filter((it) => it.name)
    .slice(0, MAX_ITEMS)
}

/** Total del detalle (solo cuenta las filas con precio). null si ninguna lo tiene. */
export function itemsTotal(items) {
  const priced = (items || []).filter((it) => it.price != null && it.price !== '')
  if (!priced.length) return null
  return Math.round(priced.reduce((sum, it) => sum + Number(it.qty || 1) * Number(it.price), 0) * 100) / 100
}

export function money(n) {
  return `S/ ${Number(n || 0).toFixed(2)}`
}

/** '2 × Cartera roja — S/ 91.00' */
export function itemLine(it) {
  const qty = Number(it.qty || 1)
  const base = `${qty} × ${it.name}`
  return it.price != null && it.price !== '' ? `${base} — ${money(qty * Number(it.price))}` : base
}

/** Líneas listas para un mensaje o un resumen (con el total al final si hay precios). */
export function itemsLines(items) {
  const clean = cleanItems(items)
  if (!clean.length) return []
  const total = itemsTotal(clean)
  return [...clean.map(itemLine), ...(total != null ? [`Total: ${money(total)}`] : [])]
}

/** Del formato guardado (números) al de edición (texto en los inputs). */
export function itemsForEditing(items) {
  const list = cleanItems(items).map((it) => ({ name: it.name, qty: String(it.qty), price: it.price == null ? '' : String(it.price) }))
  return list.length ? list : [emptyItem()]
}
