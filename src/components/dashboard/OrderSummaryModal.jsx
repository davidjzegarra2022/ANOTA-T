import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { copyText } from '../../utils/clipboard'
import { orderSummarySections, orderSummaryText } from '../../utils/orderSummary'
import { updateOrderAmount, updateOrderItems } from '../../utils/orders'
import { cleanItems, itemsForEditing, itemsTotal, money } from '../../utils/orderItems'
import OrderItemsEditor from '../OrderItemsEditor'
import { IconCheck, IconCopy, IconX } from '../icons'
import { pageRule, readPrintFormat, savePrintFormat } from './PrintLabelsModal'
import CourierTicketPanel from './CourierTicketPanel'

function IconPrinter({ className }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d="M6 9V3h12v6" />
      <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
      <rect x="6" y="14" width="12" height="7" rx="1" />
    </svg>
  )
}

/**
 * Todo lo que el cliente final escribió en el formulario, en una sola
 * vista: para leerlo, copiarlo y pegarlo donde haga falta, o imprimirlo.
 *
 * La copia para imprimir va en un portal directo a <body>: Chromium NO
 * imprime el contenido dentro de un elemento `position: fixed` (el overlay
 * del modal), así que imprimir la tarjeta en su sitio salía en blanco. El
 * CSS de `#order-summary-print` (en index.css) esconde el resto al
 * imprimir y muestra solo esa copia.
 */
export default function OrderSummaryModal({ order, onClose, onAmountSaved, onOrderPatched, proEnabled = false }) {
  const [copied, setCopied] = useState(false)
  const [amount, setAmount] = useState(order.amount == null ? '' : String(order.amount))
  const [savingAmount, setSavingAmount] = useState(false)
  const [amountMsg, setAmountMsg] = useState(null)
  const amountDirty = (order.amount == null ? '' : String(order.amount)) !== amount.trim()

  async function handleSaveAmount() {
    setSavingAmount(true)
    setAmountMsg(null)
    const res = await updateOrderAmount(order.id, amount.trim())
    setSavingAmount(false)
    if (!res.ok) return setAmountMsg({ ok: false, text: res.error })
    order.amount = res.amount // refleja en el objeto que comparte la lista
    onAmountSaved?.(order.id, res.amount)
    setAmountMsg({ ok: true, text: 'Monto guardado' })
    setTimeout(() => setAmountMsg(null), 2000)
  }
  // Papel: térmica 10×15 o A4 (comparte el predeterminado con las etiquetas).
  const [paper, setPaperState] = useState(() => (readPrintFormat() === 'thermal' ? 'thermal' : 'a4'))

  function setPaper(value) {
    setPaperState(value)
    savePrintFormat(value === 'thermal' ? 'thermal' : 'a4x2')
  }
  const sections = orderSummarySections(order)
  // En pantalla, el detalle va en su propio panel (editable en Pro); al
  // imprimir y copiar sale como una sección más.
  const screenSections = sections.filter((s) => s.title !== 'Detalle del pedido')

  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  function handleCopy() {
    copyText(orderSummaryText(order)).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    })
  }

  return (
    <>
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-navy/60 p-0 sm:items-center sm:p-6">
      <button type="button" aria-label="Cerrar" onClick={onClose} className="absolute inset-0 print:hidden" />

      <div role="dialog" aria-modal="true" aria-labelledby="order-summary-title" className="relative flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <div className="flex items-start gap-3 border-b border-slate-200 px-4 py-3.5 sm:px-5 print:hidden">
          <div className="min-w-0 flex-1">
            <p id="order-summary-title" className="text-sm font-bold text-navy sm:text-base">Resumen del pedido</p>
            <p className="truncate font-mono text-xs text-brand-dark">{order.trackingCode}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="shrink-0 rounded-lg p-1.5 text-muted transition hover:bg-surface hover:text-navy"
          >
            <IconX className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
          {/* Monto del pedido (lo fija el negociante; alimenta los ingresos del Panel Pro). */}
          <div className="mb-4 rounded-xl border border-slate-200 bg-surface p-3 print:hidden">
            <label htmlFor="order-amount" className="text-[11px] font-bold tracking-wide text-muted uppercase">Monto del pedido (S/)</label>
            <div className="mt-1.5 flex gap-2">
              <div className="input-field flex items-center gap-1.5">
                <span className="font-semibold text-muted">S/</span>
                <input
                  id="order-amount"
                  inputMode="decimal"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, '').slice(0, 11))}
                  placeholder="0.00"
                  className="min-w-0 flex-1 bg-transparent focus:outline-none"
                />
              </div>
              <button type="button" onClick={handleSaveAmount} disabled={!amountDirty || savingAmount} className="btn btn-primary shrink-0">
                {savingAmount ? 'Guardando…' : 'Guardar'}
              </button>
            </div>
            {amountMsg && <p className={`mt-1 text-xs font-semibold ${amountMsg.ok ? 'text-emerald-700' : 'text-red-600'}`}>{amountMsg.text}</p>}
          </div>
          {order.deliveryMethod === 'agency' && String(order.courier).toLowerCase() === 'shalom' && (
            <CourierTicketPanel
              order={order}
              onUpdated={(patch) => {
                Object.assign(order, patch) // refleja en el objeto que comparte la lista
                onOrderPatched?.(order.id, patch)
              }}
            />
          )}
          <OrderItemsPanel
            order={order}
            proEnabled={proEnabled}
            onSaved={(items) => {
              order.items = items // refleja en el objeto que comparte la lista
              onOrderPatched?.(order.id, { items })
            }}
            onUseTotal={(total) => setAmount(total.toFixed(2))}
          />
          <SummaryBody sections={screenSections} />
        </div>

        <div className="flex flex-col gap-2 border-t border-slate-200 bg-surface px-4 py-3 sm:flex-row sm:px-5 print:hidden">
          <button type="button" onClick={handleCopy} className="btn btn-primary w-full sm:w-auto">
            {copied ? <IconCheck className="h-4 w-4" /> : <IconCopy className="h-4 w-4" />}
            {copied ? 'Copiado' : 'Copiar texto'}
          </button>
          <div className="flex w-full gap-2 sm:w-auto">
            <div className="inline-flex shrink-0 rounded-xl border border-slate-200 bg-white p-1" role="group" aria-label="Papel">
              {[
                ['a4', 'A4'],
                ['thermal', 'Térmica 10×15'],
              ].map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setPaper(value)}
                  aria-pressed={paper === value}
                  className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${paper === value ? 'bg-navy text-white' : 'text-muted hover:text-navy'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button type="button" onClick={() => window.print()} className="btn btn-outline flex-1 sm:flex-none">
              <IconPrinter className="h-4 w-4" /> Imprimir
            </button>
          </div>
        </div>
      </div>
    </div>

    {createPortal(
      <div id="order-summary-print" className={`print-root ${paper === 'thermal' ? 'summary-thermal' : ''}`}>
        <style>{pageRule(paper === 'thermal' ? 'thermal' : 'a4x2')}</style>
        <p className="mb-4 text-lg font-bold">Pedido {order.trackingCode}</p>
        <SummaryBody sections={sections} />
      </div>,
      document.body,
    )}
    </>
  )
}

/**
 * «Detalle del pedido»: lo que compró el cliente. En el plan Pro se puede
 * escribir o corregir aquí; en los demás planes se ve (si el cliente lo llenó)
 * y se invita a mejorar el plan.
 */
function OrderItemsPanel({ order, proEnabled, onSaved, onUseTotal }) {
  const saved = cleanItems(order.items)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(() => itemsForEditing(saved))
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  const total = itemsTotal(saved)

  async function save() {
    setBusy(true)
    setMsg(null)
    const res = await updateOrderItems(order.id, draft)
    setBusy(false)
    if (!res.ok) return setMsg({ ok: false, text: res.error })
    onSaved(res.items)
    setEditing(false)
    setMsg({ ok: true, text: 'Detalle guardado' })
    setTimeout(() => setMsg(null), 2000)
  }

  if (!proEnabled && !saved.length) {
    return (
      <div className="mb-4 flex items-center gap-2 rounded-xl border border-dashed border-slate-300 px-3 py-2.5 text-xs text-muted print:hidden">
        <span aria-hidden="true">🛒</span>
        <span className="min-w-0 flex-1">El <b className="text-navy">detalle del pedido</b> (productos, cantidades y total) es parte del plan Emprendedor Pro.</span>
      </div>
    )
  }

  return (
    <section aria-labelledby="order-items-title" className="mb-4 rounded-xl border border-brand/40 bg-brand/5 p-3 print:hidden">
      <div className="flex items-center justify-between gap-2">
        <p id="order-items-title" className="text-[11px] font-bold tracking-wide text-navy uppercase">🛒 Detalle del pedido</p>
        {proEnabled && !editing && (
          <button
            type="button"
            onClick={() => {
              setDraft(itemsForEditing(saved))
              setEditing(true)
            }}
            className="text-xs font-bold text-brand-dark hover:underline"
          >
            {saved.length ? 'Editar' : '+ Agregar productos'}
          </button>
        )}
      </div>

      {editing ? (
        <div className="mt-2">
          <OrderItemsEditor items={draft} onChange={setDraft} idPrefix="summary-item" />
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={save} disabled={busy} className="btn btn-primary !py-2 text-xs">
              {busy ? 'Guardando…' : 'Guardar detalle'}
            </button>
            <button type="button" onClick={() => setEditing(false)} className="btn btn-outline !py-2 text-xs">
              Cancelar
            </button>
          </div>
        </div>
      ) : saved.length ? (
        <>
          <ul className="mt-2 divide-y divide-slate-200/70 text-sm">
            {saved.map((it, i) => (
              <li key={i} className="flex items-baseline justify-between gap-3 py-1.5">
                <span className="min-w-0 break-words text-ink">
                  <b className="font-mono">{it.qty}</b> × {it.name}
                </span>
                {it.price != null && <span className="shrink-0 font-mono text-[13px] text-ink">{money(it.qty * it.price)}</span>}
              </li>
            ))}
          </ul>
          {total != null && (
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-300 pt-2">
              <p className="text-sm font-bold text-navy">
                Total: <span className="font-mono">{money(total)}</span>
              </p>
              {Number(order.amount) !== total && (
                <button type="button" onClick={() => onUseTotal(total)} className="text-xs font-bold text-brand-dark hover:underline">
                  Usar como monto del pedido
                </button>
              )}
            </div>
          )}
        </>
      ) : (
        <p className="mt-1.5 text-xs text-muted">El cliente no escribió el detalle. Puedes agregarlo tú.</p>
      )}
      {msg && <p className={`mt-1.5 text-xs font-semibold ${msg.ok ? 'text-emerald-700' : 'text-red-600'}`}>{msg.text}</p>}
    </section>
  )
}

function SummaryBody({ sections }) {
  return (
    <div className="space-y-4">
      {sections.map((section) => (
        <section key={section.title}>
          <p className="text-[11px] font-bold tracking-wide text-muted uppercase">{section.title}</p>
          <dl className="mt-1.5 space-y-1.5">
            {section.fields.map(([label, value]) => (
              <div key={label} className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
                <dt className="shrink-0 text-xs text-muted sm:w-44">{label}</dt>
                <dd className="min-w-0 text-sm break-words text-ink">{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  )
}
