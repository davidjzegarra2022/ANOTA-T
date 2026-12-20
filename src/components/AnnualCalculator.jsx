import { useState } from 'react'
import { annualQuote, soles } from '../utils/annualPlans'
import { isProPlan } from '../utils/plans'
import { supportWhatsAppUrl } from '../utils/support'

/**
 * Botón «Hacer cálculo anual» de la página principal. Abre una calculadora
 * que compara pagar día a día (precio normal, sin cambios) con el plan anual
 * de 365 días. Todas las cifras salen de los precios reales de cada plan.
 */
export default function AnnualCalculator({ plans }) {
  const paid = (plans || []).filter((p) => !p.trialDays && Number(p.pricePerDay) > 0)
  const [open, setOpen] = useState(false)
  const [planId, setPlanId] = useState(null)
  if (!paid.length) return null
  const plan = paid.find((p) => p.id === planId) || paid.find(isProPlan) || paid[paid.length - 1]
  const q = annualQuote(plan.pricePerDay)
  const pro = isProPlan(plan)

  return (
    <div className="mt-10">
      <div className="flex flex-col items-center">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls="calculo-anual"
          className="group inline-flex items-center gap-3 rounded-2xl bg-[linear-gradient(90deg,#ffc400,#ffd54c)] px-7 py-4 text-left text-navy shadow-[0_10px_30px_rgba(233,170,0,.45),0_0_0_6px_rgba(255,196,0,.18)] transition hover:-translate-y-0.5 hover:shadow-[0_14px_36px_rgba(233,170,0,.55),0_0_0_8px_rgba(255,196,0,.22)] motion-safe:animate-[pulse_3s_ease-in-out_infinite] motion-safe:hover:animate-none"
        >
          <span className="text-2xl" aria-hidden="true">🧮</span>
          <span>
            <span className="block text-lg leading-tight font-extrabold">{open ? 'Ocultar cálculo anual' : 'Hacer cálculo anual'}</span>
            <span className="block text-xs font-bold opacity-75">Descubre cuánto ahorras pagando el año</span>
          </span>
        </button>
        {!open && <p className="mt-2 text-[13px] text-muted">Hasta {soles(Math.max(...paid.map((p) => annualQuote(p.pricePerDay).savings)))} de ahorro al año 💸</p>}
      </div>

      {open && (
        <div id="calculo-anual" className="animate-fade-in-up mx-auto mt-6 max-w-[980px] overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-[0_24px_60px_rgba(7,29,45,.18)]">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-navy px-5 py-4 text-white sm:px-6">
            <div>
              <p className="text-xl font-extrabold">
                Tu cálculo <span className="text-brand">anual</span>
              </p>
              <p className="text-[13px] text-slate-300">365 días de servicio · precios en soles</p>
            </div>
            <div role="tablist" aria-label="Plan" className="flex gap-1 rounded-xl bg-white/10 p-1">
              {paid.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  role="tab"
                  aria-selected={p.id === plan.id}
                  onClick={() => setPlanId(p.id)}
                  className={`rounded-lg px-3 py-1.5 text-[13px] font-bold transition ${p.id === plan.id ? 'bg-brand text-navy' : 'text-slate-300 hover:text-white'}`}
                >
                  {p.name}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6">
            <div className="rounded-2xl border border-slate-200 p-4 sm:p-5">
              <p className="text-xs font-extrabold tracking-wide text-muted">PAGANDO DÍA A DÍA</p>
              <p className="mt-1 text-4xl font-extrabold text-slate-500 line-through decoration-red-400/70 decoration-2">{soles(q.regular)}</p>
              <dl className="mt-2 text-sm text-slate-600">
                <Row label={`${soles(plan.pricePerDay)} × 365 días`} value={soles(q.regular)} />
                <Row label="Renovar cada mes" value="12 veces" />
                <Row label="Riesgo de corte por olvido" value="Sí" last />
              </dl>
            </div>
            <div className="relative rounded-2xl border-2 border-emerald-600 bg-emerald-50 p-4 sm:p-5">
              <span className="absolute -top-3 right-4 rounded-full bg-emerald-600 px-3 py-1 text-[11px] font-extrabold text-white">TU MEJOR OPCIÓN</span>
              <p className="text-xs font-extrabold tracking-wide text-muted uppercase">Plan anual {plan.name.replace(/^Emprendedor\s*/i, '') || plan.name}</p>
              <p className="mt-1 text-4xl font-extrabold text-navy">{soles(q.price)}</p>
              <dl className="mt-2 text-sm text-slate-600">
                <Row label="Equivale por día" value={soles(q.perDay)} />
                <Row label="Equivale por mes" value={soles(q.perMonth)} />
                <Row label="Pagas" value="1 sola vez" last />
              </dl>
            </div>
          </div>

          <div className="mx-5 grid items-center gap-3 rounded-2xl bg-[linear-gradient(90deg,#14532d,#166534)] p-4 text-white sm:mx-6 sm:grid-cols-[auto_1fr] sm:gap-x-5 sm:p-5">
            <p className="text-4xl leading-none font-extrabold text-emerald-200 sm:text-5xl">{soles(q.savings)}</p>
            <div>
              <p className="text-[15px] leading-snug font-semibold">
                quedan en tu bolsillo cada año: <b className="text-brand">{q.freeDays} días de servicio gratis</b> ({q.percent} % menos).
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5 text-xs font-bold">
                <span className="rounded-full bg-white/15 px-2.5 py-1">🎁 {(q.freeDays / 30).toFixed(1).replace('.0', '')} meses gratis</span>
                <span className="rounded-full bg-white/15 px-2.5 py-1">🔒 Precio congelado 12 meses</span>
                <span className="rounded-full bg-white/15 px-2.5 py-1">🔕 Sin cortes</span>
              </div>
            </div>
            <a
              href={supportWhatsAppUrl('annual', { planName: plan.name, price: soles(q.price) })}
              target="_blank"
              rel="noopener noreferrer"
              className={`rounded-xl px-5 py-3.5 text-center text-[15px] font-extrabold text-navy transition hover:brightness-105 sm:col-span-2 ${pro ? 'bg-brand' : 'bg-white'}`}
            >
              Quiero mi plan anual →
            </a>
          </div>
          <p className="px-6 pt-3 pb-5 text-center text-xs text-muted">
            {paid
              .filter((p) => p.id !== plan.id)
              .map((p) => {
                const o = annualQuote(p.pricePerDay)
                return `${p.name}: ${soles(o.price)} al año en vez de ${soles(o.regular)} → ahorras ${soles(o.savings)}. `
              })
              .join('')}
            Pago por Yape, Plin o transferencia. Se activa por 365 días desde el pago.
          </p>
        </div>
      )}
    </div>
  )
}

function Row({ label, value, last }) {
  return (
    <div className={`flex justify-between gap-3 py-1.5 ${last ? '' : 'border-b border-dashed border-slate-200'}`}>
      <dt>{label}</dt>
      <dd className="font-bold text-ink">{value}</dd>
    </div>
  )
}
