import { useEffect, useMemo, useRef, useState } from 'react'
import OrderItemsEditor from './OrderItemsEditor'
import { cleanItems, emptyItem } from '../utils/orderItems'
import AgencySearch from './AgencySearch'
import DatePicker from './DatePicker'
import { IconCalendar, IconCheck, IconChevronDown, IconWhatsapp } from './icons'
import { getKnownCouriers } from '../data/agencies'
import { DEPARTMENTS } from '../data/departments'
import { PAYMENT_METHODS } from '../data/paymentMethods'
import { generateAvailableDates } from '../utils/dates'
import { buildWhatsAppUrl } from '../utils/whatsapp'
import { extractCouriersFromRows, fetchAllSupabaseAgencies } from '../utils/supabaseAgencies'
import { cleanText, isNonEmpty, isValidDni, isValidPeruPhone, normalizePeruPhone } from '../utils/validation'
import { lookupCustomerByDni } from '../utils/orders'

// El listado de couriers no es fijo: además de los de fábrica (Shalom,
// Emtrafesa, Marvisur, Olva, Flores), un administrador puede sumar
// empresas nuevas desde el panel (Excel → Supabase, o el importador
// local) SIN tocar código — por eso se arma en tiempo real más abajo.
function buildDeliveryOptions(couriers) {
  return [
    { value: 'store', label: 'Retiro en tienda' },
    { value: 'home', label: 'Envío a domicilio' },
    ...couriers.map((c) => ({ value: `agency:${c.id}`, label: `Retiro en agencia ${c.label}` })),
    { value: 'agency:encomienda', label: 'Retiro en otra agencia / encomienda' },
  ]
}

function FieldLabel({ children, required }) {
  return (
    <label className="mb-1.5 block text-sm font-semibold text-ink">
      {children}
      {required && <span className="text-red-600"> *</span>}
    </label>
  )
}

function FieldError({ message }) {
  if (!message) return null
  return <p className="mt-1 text-xs text-red-600">{message}</p>
}

function TextField({ label, required, value, onChange, onBlur, error, placeholder, prefix, ...rest }) {
  return (
    <div>
      <FieldLabel required={required}>{label}</FieldLabel>
      <div
        className={`glass-field flex items-center gap-2 rounded-xl border px-3.5 py-3 transition ${
          error
            ? 'border-red-500'
            : 'border-slate-200 focus-within:border-brand-dark focus-within:ring-2 focus-within:ring-brand/25'
        }`}
      >
        {prefix && <span className="font-semibold text-muted">{prefix}</span>}
        <input
          value={value}
          onChange={onChange}
          onBlur={onBlur}
          placeholder={placeholder}
          className="min-w-0 flex-1 bg-transparent text-[15px] text-ink placeholder:text-muted focus:outline-none"
          {...rest}
        />
      </div>
      <FieldError message={error} />
    </div>
  )
}

function SelectField({
  label,
  required,
  value,
  onChange,
  onBlur,
  error,
  placeholder,
  options,
  icon: Icon = IconChevronDown,
  hint,
}) {
  return (
    <div>
      <FieldLabel required={required}>{label}</FieldLabel>
      <div
        className={`glass-field relative rounded-xl border transition ${
          error
            ? 'border-red-500'
            : 'border-slate-200 focus-within:border-brand-dark focus-within:ring-2 focus-within:ring-brand/25'
        }`}
      >
        <select
          value={value}
          onChange={onChange}
          onBlur={onBlur}
          className={`w-full appearance-none bg-transparent px-3.5 py-3 pr-10 text-[15px] focus:outline-none ${
            value ? 'text-ink' : 'text-muted'
          }`}
        >
          <option value="">
            {placeholder}
          </option>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
        <Icon className="pointer-events-none absolute right-3.5 top-1/2 h-4.5 w-4.5 -translate-y-1/2 text-muted" />
      </div>
      {hint && <p className="mt-1.5 text-xs text-muted">{hint}</p>}
      <FieldError message={error} />
    </div>
  )
}

const initialState = {
  phone: '',
  deliveryMethod: '',
  fullName: '',
  dni: '',
  agency: null,
  manualAgencyName: '',
  manualAddress: '',
  address: '',
  department: '',
  provinceDistrict: '',
  reference: '',
  paymentMethod: '',
  notes: '',
  shippingDate: null,
}

/**
 * Aviso de tienda suspendida (suscripción vencida o cuenta desactivada):
 * el cliente puede ver el formulario pero no agendar; se le ofrece el
 * WhatsApp de la tienda para coordinar directamente. El candado real está
 * en el servidor (is_active_merchant en la política de `orders`).
 */
function SuspendedNotice({ merchant }) {
  const digits = String(merchant.whatsappNumber || '').replace(/\D/g, '')
  return (
    <div role="status" className="rounded-2xl border border-red-200 bg-red-50 p-4">
      <p className="text-sm font-bold text-red-700">Pedidos en pausa</p>
      <p className="mt-1 text-[13px] leading-relaxed text-red-700">
        {merchant.businessName || 'Esta tienda'} no está recibiendo pedidos por este formulario en este momento.
        Escríbele directamente por WhatsApp para coordinar tu compra.
      </p>
      {digits && (
        <a
          href={buildWhatsAppUrl(digits, '')}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-3 inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-[13px] font-bold text-white transition hover:bg-emerald-600"
        >
          <IconWhatsapp className="h-4 w-4" /> Escribir por WhatsApp
        </a>
      )}
    </div>
  )
}

export default function ShippingForm({ merchant, onSubmit, suspended = false, orderDetails = false }) {
  const [form, setForm] = useState(initialState)
  // Detalle del pedido (tiendas Pro): qué está comprando el cliente.
  const [items, setItems] = useState(() => [emptyItem()])
  const [touched, setTouched] = useState({})
  const [attempted, setAttempted] = useState(false)
  // "Te conocemos": aviso cuando el DNI ya compró antes en esta tienda.
  const [knownCustomer, setKnownCustomer] = useState(false)
  // Espejo de `form` para leer el valor actual después de un await, sin
  // depender del closure (que queda viejo) ni de efectos dentro del
  // updater de setForm (que React corre en fase de render).
  const formRef = useRef(form)
  const lastLookup = useRef('')
  formRef.current = form
  // Arranca con lo que ya se sabe sin red (de fábrica + local) y, apenas
  // responde Supabase, se suman los couriers nuevos que solo viven ahí.
  const [couriers, setCouriers] = useState(() => getKnownCouriers())
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState(null)

  useEffect(() => {
    let alive = true
    fetchAllSupabaseAgencies().then((rows) => {
      if (!alive) return
      setCouriers((prev) => {
        const knownIds = new Set(prev.map((c) => c.id))
        const extra = extractCouriersFromRows(rows, knownIds)
        return extra.length ? [...prev, ...extra] : prev
      })
    })
    return () => {
      alive = false
    }
  }, [])

  // Si el negociante restringió couriers en "Configuración", solo se
  // muestran esos; un `couriersActive` vacío significa "todos" (default de
  // cuentas nuevas que aún no lo configuraron).
  const visibleCouriers = useMemo(() => {
    if (!merchant.couriersActive?.length) return couriers
    return couriers.filter((c) => merchant.couriersActive.includes(c.id))
  }, [couriers, merchant.couriersActive])

  const deliveryOptions = useMemo(() => buildDeliveryOptions(visibleCouriers), [visibleCouriers])
  const availableDates = useMemo(() => generateAvailableDates(merchant), [merchant])

  const isAgencyFlow = form.deliveryMethod.startsWith('agency:')
  const courierId = isAgencyFlow ? form.deliveryMethod.split(':')[1] : null
  const isKnownCourier = courierId != null && couriers.some((c) => c.id === courierId)
  const isHome = form.deliveryMethod === 'home'
  const isStore = form.deliveryMethod === 'store'

  function set(field, value) {
    setForm((f) => ({ ...f, [field]: value }))
  }

  function markTouched(field) {
    setTouched((t) => ({ ...t, [field]: true }))
  }

  /**
   * Si el documento ya compró antes EN ESTA TIENDA, se completa el nombre
   * solo. Nunca pisa lo que la persona ya escribió: si el campo tiene algo,
   * se respeta.
   */
  async function autofillFromDni(dni) {
    const clean = String(dni || '').trim()
    // Al salir del campo con el mismo DNI no se vuelve a consultar: ocultar y
    // re-mostrar el aviso movía la página y el toque en el siguiente botón
    // (ej. la fecha) caía fuera de él.
    if (clean === lastLookup.current) return
    lastLookup.current = clean
    setKnownCustomer(false)
    if (clean.length < 8 || !merchant?.id) return
    const name = await lookupCustomerByDni(merchant.id, clean)
    if (!name) return
    const current = formRef.current
    if (String(current.dni || '').trim() !== clean) return // cambió mientras consultábamos
    if (String(current.fullName || '').trim()) return // ya escribió su nombre: no se pisa
    setForm((f) => ({ ...f, fullName: name }))
    setKnownCustomer(true)
  }

  function handleDeliveryMethodChange(e) {
    const value = e.target.value
    lastLookup.current = '' // el formulario se reinicia: el DNI se vuelve a consultar
    setKnownCustomer(false)
    setForm((f) => ({
      ...initialState,
      phone: f.phone,
      shippingDate: f.shippingDate,
      deliveryMethod: value,
    }))
  }

  function getErrors() {
    const e = {}
    if (!isValidPeruPhone(form.phone)) e.phone = 'Ingresa un WhatsApp válido (9 dígitos, empieza con 9).'
    if (!form.deliveryMethod) e.deliveryMethod = 'Selecciona cómo quieres recibir tu pedido.'

    if (isAgencyFlow) {
      if (isKnownCourier && !form.agency) e.agency = 'Busca y selecciona tu agencia.'
      if (!isKnownCourier && !isNonEmpty(form.manualAgencyName)) {
        e.manualAgencyName = 'Indica el nombre de la agencia.'
      }
      if (!isKnownCourier && !isNonEmpty(form.manualAddress)) {
        e.manualAddress = 'Indica la dirección de recojo.'
      }
      if (!isValidDni(form.dni)) e.dni = 'Ingresa un DNI (8 dígitos) o CE válido.'
    }

    if (isHome) {
      if (!isNonEmpty(form.address)) e.address = 'Ingresa la dirección exacta de entrega.'
      if (!form.department) e.department = 'Selecciona el departamento.'
      if (!isNonEmpty(form.provinceDistrict)) e.provinceDistrict = 'Indica la provincia y distrito.'
      if (!form.paymentMethod) e.paymentMethod = 'Selecciona un método de pago.'
    }

    if (form.deliveryMethod && !isNonEmpty(form.fullName)) e.fullName = 'Ingresa tu nombre y apellidos.'
    if (form.deliveryMethod && !form.shippingDate) e.shippingDate = 'Elige una fecha de envío.'

    return e
  }

  const errors = getErrors()
  const showError = (field) => Boolean((touched[field] || attempted) && errors[field])

  async function handleSubmit(e) {
    e.preventDefault()
    if (suspended || submitting) return
    setAttempted(true)
    setSubmitError(null)
    if (Object.keys(getErrors()).length > 0) return

    const agency = isKnownCourier
      ? form.agency
      : isAgencyFlow
        ? { label: form.manualAgencyName, address: form.manualAddress, reference: '' }
        : null

    // Todo texto libre sale limpio y con el mismo tope que exige la base.
    setSubmitting(true)
    const res = await onSubmit({
      phone: cleanText(form.phone, 20),
      deliveryMethod: isAgencyFlow ? 'agency' : form.deliveryMethod,
      courier: isAgencyFlow ? courierId : null,
      agency: agency
        ? {
            ...agency,
            label: cleanText(agency.label, 200),
            address: cleanText(agency.address, 300),
            reference: cleanText(agency.reference, 300),
          }
        : null,
      dni: cleanText(form.dni, 12),
      fullName: cleanText(form.fullName, 120),
      address: cleanText(form.address, 300),
      department: cleanText(form.department, 100),
      provinceDistrict: cleanText(form.provinceDistrict, 150),
      reference: cleanText(form.reference, 300),
      paymentMethod: cleanText(form.paymentMethod, 50),
      notes: cleanText(form.notes, 500),
      shippingDate: form.shippingDate,
      items: orderDetails ? cleanItems(items) : [],
    })
    setSubmitting(false)
    // En éxito, el componente padre cambia a la pantalla de resumen. Si algo
    // falló (anti-spam, red, suspensión), se avisa aquí sin perder los datos.
    if (res && !res.ok && !res.suspended) {
      setSubmitError(res.error || 'No se pudo enviar tu pedido. Revisa tu conexión e inténtalo de nuevo.')
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-5">
      {suspended && <SuspendedNotice merchant={merchant} />}
      <TextField
        label="Tu WhatsApp"
        required
        prefix="+51"
        type="tel"
        inputMode="numeric"
        maxLength={20}
        value={form.phone}
        placeholder="9XXXXXXXX"
        onChange={(e) => set('phone', normalizePeruPhone(e.target.value))}
        onBlur={() => markTouched('phone')}
        error={showError('phone') ? errors.phone : null}
      />

      <SelectField
        label="¿Cómo quieres recibir tu pedido?"
        required
        placeholder="Elige una opción…"
        value={form.deliveryMethod}
        onChange={handleDeliveryMethodChange}
        onBlur={() => markTouched('deliveryMethod')}
        error={showError('deliveryMethod') ? errors.deliveryMethod : null}
        options={deliveryOptions}
      />

      {isAgencyFlow && (
        <div className="animate-fade-in-up space-y-5">
          {isKnownCourier ? (
            <AgencySearch
              key={courierId}
              courierId={courierId}
              value={form.agency}
              onChange={(agency) => set('agency', agency)}
              error={showError('agency') ? errors.agency : null}
            />
          ) : (
            <>
              <TextField
                label="Nombre de la agencia"
            maxLength={200}
                required
                value={form.manualAgencyName}
                placeholder="Ej: Encomiendas El Rápido"
                onChange={(e) => set('manualAgencyName', e.target.value)}
                onBlur={() => markTouched('manualAgencyName')}
                error={showError('manualAgencyName') ? errors.manualAgencyName : null}
              />
              <TextField
                label="Dirección de recojo"
            maxLength={300}
                required
                value={form.manualAddress}
                placeholder="Av., calle, referencia…"
                onChange={(e) => set('manualAddress', e.target.value)}
                onBlur={() => markTouched('manualAddress')}
                error={showError('manualAddress') ? errors.manualAddress : null}
              />
            </>
          )}

          <TextField
            label="DNI/CE para Recoger"
            required
            value={form.dni}
            placeholder="Documento de identidad"
            onChange={(e) => {
              const value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12)
              set('dni', value)
              setKnownCustomer(false)
              autofillFromDni(value)
            }}
            onBlur={() => {
              markTouched('dni')
              autofillFromDni(form.dni)
            }}
            error={showError('dni') ? errors.dni : null}
          />
          {/* Recordatorio apenas el documento está completo (8 dígitos DNI o CE válido). */}
          {isValidDni(form.dni) && (
            <p role="note" className="animate-fade-in-up flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[13px] leading-relaxed font-semibold text-amber-800">
              <span aria-hidden="true">⚠️</span>
              Recuerda colocar correctamente tus datos, evita inconvenientes en el futuro. Revisa si colocaste los datos correctamente.
            </p>
          )}
        </div>
      )}

      {isHome && (
        <div className="animate-fade-in-up space-y-5">
          <TextField
            label="Dirección exacta de entrega"
            maxLength={300}
            required
            value={form.address}
            placeholder="Av./Jr./Calle, número, urbanización…"
            onChange={(e) => set('address', e.target.value)}
            onBlur={() => markTouched('address')}
            error={showError('address') ? errors.address : null}
          />
          <SelectField
            label="Departamento"
            required
            placeholder="Selecciona tu departamento…"
            value={form.department}
            onChange={(e) => set('department', e.target.value)}
            onBlur={() => markTouched('department')}
            error={showError('department') ? errors.department : null}
            options={DEPARTMENTS.map((d) => ({ value: d, label: d }))}
          />
          <TextField
            label="Provincia / Distrito"
            maxLength={150}
            required
            value={form.provinceDistrict}
            placeholder="Ej: Trujillo / El Porvenir"
            onChange={(e) => set('provinceDistrict', e.target.value)}
            onBlur={() => markTouched('provinceDistrict')}
            error={showError('provinceDistrict') ? errors.provinceDistrict : null}
          />
          <TextField
            label="Referencia para la entrega"
            maxLength={300}
            value={form.reference}
            placeholder="Ej: Frente al parque, casa color azul"
            onChange={(e) => set('reference', e.target.value)}
          />
          <SelectField
            label="Método de pago"
            required
            placeholder="Elige una opción…"
            value={form.paymentMethod}
            onChange={(e) => set('paymentMethod', e.target.value)}
            onBlur={() => markTouched('paymentMethod')}
            error={showError('paymentMethod') ? errors.paymentMethod : null}
            options={PAYMENT_METHODS}
          />
        </div>
      )}

      {(isAgencyFlow || isHome || isStore) && (
        <div className="animate-fade-in-up">
          {knownCustomer && (
            <p className="animate-fade-in-up mb-2.5 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-[13px] font-semibold text-emerald-700">
              <IconCheck className="h-4 w-4 shrink-0" />
              Te conocemos, completamos esto por ti :)
            </p>
          )}
          <TextField
            label="Nombre y Apellidos"
            maxLength={120}
            required
            value={form.fullName}
            placeholder="Tu nombre completo"
            onChange={(e) => set('fullName', e.target.value)}
            onBlur={() => markTouched('fullName')}
            error={showError('fullName') ? errors.fullName : null}
          />
        </div>
      )}

      {form.deliveryMethod && (
        <div className="animate-fade-in-up space-y-5">
          {orderDetails && (
            <fieldset className="rounded-2xl border border-slate-200 bg-surface/60 p-3.5">
              <legend className="px-1 text-sm font-bold text-navy">🛒 Detalle de tu pedido</legend>
              <p className="mb-2.5 text-xs text-muted">Opcional: anota qué productos pides, cuántos y su precio si lo sabes.</p>
              <OrderItemsEditor items={items} onChange={setItems} idPrefix="form-item" />
            </fieldset>
          )}
          <TextField
            label="Notas / Observaciones para el repartidor"
            maxLength={500}
            value={form.notes}
            placeholder="Opcional"
            onChange={(e) => set('notes', e.target.value)}
          />

          <DatePicker
            required
            label={isStore ? 'Fecha de Entrega' : 'Fecha de Envío'}
            placeholder="Elige una fecha…"
            hint={
              isStore
                ? '(Coordina con la tienda antes de ir a recoger tu pedido)'
                : '(El envío puede estar en 24 a 48 horas, consulta siempre la página web del establecimiento)'
            }
            value={form.shippingDate}
            onChange={(picked) => {
              set('shippingDate', picked)
              markTouched('shippingDate')
            }}
            error={showError('shippingDate') ? errors.shippingDate : null}
            options={availableDates}
          />
        </div>
      )}

      {suspended && (
        <p role="alert" className="text-[13px] leading-relaxed font-semibold text-red-700">
          Esta tienda no está recibiendo pedidos por ahora. Escríbele directamente por WhatsApp para coordinar tu compra.
        </p>
      )}

      {submitError && (
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[13px] font-semibold text-red-700">
          {submitError}
        </p>
      )}

      <button
        type="submit"
        disabled={suspended || submitting}
        className="btn btn-primary w-full py-3.5 text-[15px] disabled:cursor-not-allowed disabled:opacity-50"
      >
        {submitting ? 'Enviando…' : 'Agendar y ver resumen'}
        <IconCalendar className="h-5 w-5" />
      </button>
      {!suspended && (
        <p className="-mt-2 text-center text-[11.5px] text-muted">En el siguiente paso verás tu resumen y lo envías por WhatsApp.</p>
      )}
    </form>
  )
}
