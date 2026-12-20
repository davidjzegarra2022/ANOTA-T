// Pedidos persistidos en Supabase (tabla `orders`). Antes ANOTA-T solo
// armaba un link de WhatsApp y no guardaba nada; ahora cada pedido que
// llena un cliente final queda registrado y ligado al negociante dueño del
// link — es lo que alimenta Envíos, Clientes y Panel Pro.
import { getSupabaseClient } from './supabaseClient'
import { cleanItems } from './orderItems'

function fromRow(row) {
  return {
    id: row.id,
    trackingCode: row.tracking_code,
    orderNumber: row.order_number,
    dailyNumber: row.daily_number,
    amount: row.amount == null ? null : Number(row.amount),
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    customerDni: row.customer_dni,
    deliveryMethod: row.delivery_method,
    courier: row.courier,
    agencyLabel: row.agency_label,
    agencyAddress: row.agency_address,
    agencyReference: row.agency_reference,
    address: row.address,
    department: row.department,
    provinceDistrict: row.province_district,
    reference: row.reference,
    paymentMethod: row.payment_method,
    notes: row.notes,
    sellerName: row.seller_name || '',
    shippingDate: row.shipping_date,
    status: row.status,
    createdAt: row.created_at,
    packedAt: row.packed_at || null,
    shippedAt: row.shipped_at || null,
    cancelledAt: row.cancelled_at || null,
    // Ticket y estado real en el courier (sql/2026-11-17-rastreo-shalom.sql).
    courierTrackingNumber: row.courier_tracking_number || '',
    courierTrackingCode: row.courier_tracking_code || '',
    courierStatus: row.courier_status || null,
    courierRegisteredAt: row.courier_registered_at || null,
    courierDeliveredAt: row.courier_delivered_at || null,
    courierCheckedAt: row.courier_checked_at || null,
    // Detalle del pedido (plan Pro, sql/2026-12-20-aviso-previo-y-detalle-de-pedido.sql).
    items: Array.isArray(row.items) ? cleanItems(row.items) : [],
  }
}

/**
 * Crea un pedido — lo llama el formulario público, sin sesión (cliente final).
 * Va por `submit_order` (security invoker: el INSERT sigue pasando por la
 * política RLS pública) porque el cliente no puede leer `orders`, y así
 * recibe el código de rastreo y el estado que fija el servidor.
 */
export async function createOrder(merchantId, form) {
  const supabase = await getSupabaseClient()
  if (!supabase) return { ok: false, error: 'Supabase no está configurado.' }
  const row = {
    merchant_id: merchantId,
    customer_name: form.fullName,
    customer_phone: form.phone,
    customer_dni: form.dni || null,
    delivery_method: form.deliveryMethod,
    courier: form.courier || null,
    agency_label: form.agency?.label || null,
    agency_address: form.agency?.address || null,
    agency_reference: form.agency?.reference || null,
    address: form.address || null,
    department: form.department || null,
    province_district: form.provinceDistrict || null,
    reference: form.reference || null,
    payment_method: form.paymentMethod || null,
    notes: form.notes || null,
    shipping_date: form.shippingDate?.value || null,
  }
  const { data, error } = await supabase.rpc('submit_order', { p: row })
  if (!error) {
    const created = data?.[0]
    // El vendedor viaja en el link (?v=<código>); el servidor lo valida contra
    // los vendedores registrados de la tienda. Se guarda con una RPC aparte para
    // no tocar `submit_order`: si la función todavía no existe en la base, el
    // pedido se guarda igual y solo queda sin vendedor.
    const sellerRef = form.sellerRef || form.sellerName
    if (sellerRef && created?.tracking_code) {
      try {
        await supabase.rpc('set_order_seller', { p_code: created.tracking_code, p_seller: sellerRef })
      } catch {
        // sin vendedor asignado
      }
    }
    // Detalle del pedido (solo tiendas Pro; el servidor lo vuelve a comprobar).
    const items = cleanItems(form.items)
    if (items.length && created?.tracking_code) {
      try {
        await supabase.rpc('set_order_items', { p_code: created.tracking_code, p_items: items })
      } catch {
        // el pedido queda guardado sin detalle
      }
    }
    return {
      ok: true,
      trackingCode: created?.tracking_code || null,
      orderNumber: created?.order_number ?? null,
      status: created?.status || 'pending',
    }
  }
  // Si la función aún no existe en esta base, guarda igual el pedido (sin código).
  if (error.code === 'PGRST202') {
    const res = await supabase.from('orders').insert(row)
    if (!res.error) return { ok: true, trackingCode: null, status: 'pending' }
    console.warn('[supabase] No se pudo guardar el pedido:', res.error.message)
    return { ok: false, error: res.error.message }
  }
  console.warn('[supabase] No se pudo guardar el pedido:', error.message)
  // Anti-spam del servidor: demasiados pedidos muy seguido.
  if (/rate_limited/i.test(error.message || '')) {
    return { ok: false, rateLimited: true, error: 'Enviaste varios pedidos muy seguido. Espera unos minutos e inténtalo de nuevo.' }
  }
  // 42501 = la política RLS lo rechazó: la tienda está suspendida.
  return { ok: false, error: error.message, suspended: error.code === '42501' }
}

const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado']
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

function norm(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
}

function pad(n) {
  return String(n).padStart(2, '0')
}

/** Todas las formas en que alguien podría escribir una fecha/hora al buscar. */
function dateTerms(date, withTime) {
  if (!date || Number.isNaN(date.getTime())) return ''
  const d = pad(date.getDate())
  const m = pad(date.getMonth() + 1)
  const y = date.getFullYear()
  const parts = [`${y}-${m}-${d}`, `${d}/${m}/${y}`, `${d}/${m}`, `${d}-${m}`, WEEKDAYS[date.getDay()], MONTHS[date.getMonth()]]
  if (withTime) {
    const h = date.getHours()
    const h12 = h % 12 || 12
    const ampm = h < 12 ? 'am a.m. a. m.' : 'pm p.m. p. m.'
    parts.push(`${pad(h)}:${pad(date.getMinutes())}`, `${h}:${pad(date.getMinutes())}`, `${h12}:${pad(date.getMinutes())} ${ampm}`)
  }
  return parts.join(' ')
}

/** Hora en que el cliente envió el formulario, ej. "10:26 a. m.". */
export function orderTimeLabel(order) {
  if (!order?.createdAt) return ''
  return new Date(order.createdAt).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })
}

/** Fecha corta del envío del formulario, ej. "30/09". */
export function orderDayLabel(order) {
  if (!order?.createdAt) return ''
  const d = new Date(order.createdAt)
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`
}

/**
 * Búsqueda de Envíos: N° de pedido, código, cliente, WhatsApp, DNI, día y
 * hora (del envío del formulario y de la fecha de envío). Cada palabra
 * escrita tiene que aparecer. "#5", "n° 5" o "pedido 5" buscan EXACTAMENTE
 * el pedido número 5. Solo filtra en memoria: el texto nunca viaja a la
 * base de datos, así que no hay nada que inyectar.
 */
export function orderMatchesSearch(order, rawQuery, { daily = false } = {}) {
  let q = norm(rawQuery).trim().slice(0, 80)
  if (!q) return true
  const exact = q.match(/^(?:#|n[°o.º]?\s*|pedido\s*(?:n[°o.º]?\s*)?)(\d+)$/)
  // En Envíos se busca por el número del día (el que se ve en la lista).
  if (exact) return Number(exact[1]) === Number(daily ? order.dailyNumber : order.orderNumber)
  const created = order.createdAt ? new Date(order.createdAt) : null
  const shipping = order.shippingDate ? new Date(order.shippingDate + 'T00:00:00') : null
  const haystack = norm(
    [
      daily ? (order.dailyNumber != null ? `#${order.dailyNumber}` : '') : order.orderNumber != null ? `#${order.orderNumber} ${order.orderNumber}` : '',
      order.trackingCode,
      order.customerName,
      order.customerPhone,
      order.customerDni,
      order.sellerName,
      order.courier,
      order.agencyLabel,
      order.address,
      ORDER_STATUS_LABELS[order.status],
      dateTerms(created, true),
      dateTerms(shipping, false),
    ].join(' '),
  )
  return q.split(/\s+/).every((word) => haystack.includes(word))
}

// Perú no tiene horario de verano: un día de Lima va de 00:00 a 24:00 en UTC-5.
const LIMA_OFFSET = '-05:00'

/** Fecha de hoy en Lima como 'YYYY-MM-DD'. */
export function limaTodayIso(now = new Date()) {
  return new Date(now.getTime() - 5 * 3600 * 1000).toISOString().slice(0, 10)
}

function nextDayIso(iso) {
  const d = new Date(iso + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

/**
 * Pedidos del negociante logueado. `createdFrom` / `createdTo` ('YYYY-MM-DD',
 * ambos incluidos) filtran por el DÍA EN QUE EL CLIENTE LLENÓ EL FORMULARIO
 * (hora de Lima, de 00:00 a 24:00). La fecha de envío es solo informativa.
 */
export async function fetchMyOrders({ createdFrom, createdTo, status, search, dailySearch = false } = {}) {
  const supabase = await getSupabaseClient()
  if (!supabase) return []
  let query = supabase.from('orders').select('*').order('created_at', { ascending: false })
  if (createdFrom) query = query.gte('created_at', `${createdFrom}T00:00:00${LIMA_OFFSET}`)
  if (createdTo) query = query.lt('created_at', `${nextDayIso(createdTo)}T00:00:00${LIMA_OFFSET}`)
  if (status) query = query.eq('status', status)
  const { data, error } = await query
  if (error) {
    console.warn('[supabase] No se pudo leer los pedidos:', error.message)
    return []
  }
  const rows = (data || []).map(fromRow)
  return search?.trim() ? rows.filter((o) => orderMatchesSearch(o, search, { daily: dailySearch })) : rows
}

/** Guarda el N° de orden y el código del ticket del courier (Shalom). Vacío = borrar. */
export async function updateCourierTicket(id, number, code) {
  const supabase = await getSupabaseClient()
  if (!supabase) return { ok: false, error: 'Supabase no está configurado.' }
  const n = String(number || '').replace(/\D/g, '')
  const c = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  if ((n || c) && (!/^\d{8,12}$/.test(n) || !/^[A-Z0-9]{4}$/.test(c))) return { ok: false, error: 'El N° de orden tiene 8 a 12 dígitos y el código 4 caracteres (están en el ticket).' }
  const { error } = await supabase.from('orders').update({ courier_tracking_number: n || null, courier_tracking_code: c || null }).eq('id', id)
  if (error) return { ok: false, error: /courier_tracking/.test(error.message) ? 'Falta activar el rastreo en Supabase (SQL de rastreo Shalom).' : error.message }
  return { ok: true, number: n, code: c }
}

/** Consulta el estado real en Shalom (bajo demanda, ver api/rastrear-shalom.js). */
export async function consultCourier(orderId, { force = false } = {}) {
  const supabase = await getSupabaseClient()
  const { data } = (await supabase?.auth.getSession()) || {}
  const token = data?.session?.access_token
  if (!token) return { ok: false, mensaje: 'Vuelve a iniciar sesión.' }
  const res = await fetch('/api/rastrear-shalom', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ order_id: orderId, force }),
  }).catch(() => null)
  if (!res) return { ok: false, mensaje: 'Sin conexión.' }
  const body = await res.json().catch(() => ({}))
  if (!res.ok || !body.ok) return { ok: false, mensaje: body.mensaje || 'No se pudo consultar Shalom en este momento.' }
  return body
}

/** ¿La tienda ya recibió al menos un pedido? (solo cuenta, no trae datos) */
export async function hasAnyOrder() {
  const supabase = await getSupabaseClient()
  if (!supabase) return false
  const { count, error } = await supabase.from('orders').select('id', { count: 'exact', head: true })
  if (error) return false
  return (count || 0) > 0
}

/**
 * Fija/edita el monto (S/) de un pedido propio. `amount` null = sin monto.
 * La política update_own exige auth.uid()=merchant_id, así que solo el
 * dueño del pedido puede cambiarlo.
 */
export async function updateOrderAmount(id, amount) {
  const supabase = await getSupabaseClient()
  if (!supabase) return { ok: false, error: 'Supabase no está configurado.' }
  const value = amount === '' || amount == null ? null : Number(amount)
  if (value != null && (!Number.isFinite(value) || value < 0 || value > 99999999)) return { ok: false, error: 'Monto inválido.' }
  const { error } = await supabase.from('orders').update({ amount: value }).eq('id', id)
  if (error) return { ok: false, error: error.message }
  return { ok: true, amount: value }
}

/** Guarda el detalle del pedido (lo edita el negociante en Ver resumen). */
export async function updateOrderItems(id, items) {
  const supabase = await getSupabaseClient()
  if (!supabase) return { ok: false, error: 'Supabase no está configurado.' }
  const clean = cleanItems(items)
  const { error } = await supabase.from('orders').update({ items: clean.length ? clean : null }).eq('id', id)
  if (error) {
    if (/items/i.test(`${error.message} ${error.details || ''}`) && /column|schema/i.test(error.message)) {
      return { ok: false, error: 'Falta correr el SQL del detalle de pedido en Supabase (sql/2026-12-20-aviso-previo-y-detalle-de-pedido.sql).' }
    }
    return { ok: false, error: error.message }
  }
  return { ok: true, items: clean }
}

export async function updateOrderStatus(id, status) {
  const supabase = await getSupabaseClient()
  if (!supabase) return { ok: false, error: 'Supabase no está configurado.' }
  const { error } = await supabase.from('orders').update({ status }).eq('id', id)
  if (error) return { ok: false, error: error.message }
  return { ok: true }
}

/**
 * Elimina pedidos del negociante logueado (la política RLS solo deja borrar
 * los propios). Devuelve cuántos se borraron de verdad.
 */
export async function deleteOrders(ids) {
  const supabase = await getSupabaseClient()
  if (!supabase) return { ok: false, error: 'Supabase no está configurado.' }
  if (!ids?.length) return { ok: true, deleted: 0 }
  const { data, error } = await supabase.from('orders').delete().in('id', ids).select('id')
  if (error) return { ok: false, error: error.message }
  return { ok: true, deleted: data?.length || 0 }
}

/** Consulta pública de UN pedido por su código de rastreo (sin login, sin exponer datos personales). */
export async function trackOrderByCode(code) {
  const supabase = await getSupabaseClient()
  if (!supabase) return { ok: false, error: 'Supabase no está configurado.' }
  const { data, error } = await supabase.rpc('track_order_by_code', { p_code: String(code || '').trim() })
  if (error) return { ok: false, error: error.message }
  const row = data?.[0]
  if (!row) return { ok: false, error: 'No encontramos ningún pedido con ese código.' }
  return {
    ok: true,
    order: {
      trackingCode: row.tracking_code,
      deliveryMethod: row.delivery_method,
      courier: row.courier,
      agencyLabel: row.agency_label,
      shippingDate: row.shipping_date,
      status: row.status,
      createdAt: row.created_at,
      businessName: row.business_name,
      // Llegan con sql/2026-11-04-horas-de-estado.sql (antes: undefined).
      packedAt: row.packed_at || null,
      shippedAt: row.shipped_at || null,
      cancelledAt: row.cancelled_at || null,
      courierStatus: row.courier_status || null,
      courierRegisteredAt: row.courier_registered_at || null,
      courierDeliveredAt: row.courier_delivered_at || null,
      courierCheckedAt: row.courier_checked_at || null,
    },
  }
}

// Solo 4 estados (la base de datos no acepta otros):
//   pending   → la orden de compra ingresa
//   packed    → los artículos ya fueron embalados
//   shipped   → el pedido salió a la agencia
//   cancelled → el pedido se detiene
export const ORDER_STATUS_LABELS = {
  pending: 'Pendiente',
  packed: 'Empacado',
  shipped: 'Enviado',
  cancelled: 'Cancelado',
}

/**
 * "Te conocemos": nombre del cliente que ya compró antes con ese documento
 * EN ESTA TIENDA. Va por una función security definer porque `orders` no es
 * legible públicamente, y devuelve solo el nombre (ver README → seguridad).
 * `null` si el documento no está registrado o no se pudo consultar.
 */
export async function lookupCustomerByDni(merchantId, dni) {
  const clean = String(dni || '').trim()
  if (!merchantId || clean.length < 8) return null
  const supabase = await getSupabaseClient()
  if (!supabase) return null
  const { data, error } = await supabase.rpc('lookup_customer_by_dni', {
    p_merchant_id: merchantId,
    p_dni: clean,
  })
  if (error) return null
  return data || null
}
