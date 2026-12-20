import { MAX_ITEMS, cleanItems, emptyItem, itemsTotal, money } from '../utils/orderItems'
import { IconTrash } from './icons'

/**
 * Filas de «Detalle del pedido»: producto, cantidad y precio unitario
 * (opcional), con el total al pie. Lo usan el formulario del cliente y el
 * resumen del pedido en el panel. `items` es la lista en forma de texto
 * (como en los inputs); `onChange` recibe la lista nueva.
 */
export default function OrderItemsEditor({ items, onChange, idPrefix = 'item' }) {
  const total = itemsTotal(cleanItems(items))

  function update(i, patch) {
    onChange(items.map((it, j) => (j === i ? { ...it, ...patch } : it)))
  }
  function remove(i) {
    const next = items.filter((_, j) => j !== i)
    onChange(next.length ? next : [emptyItem()])
  }

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-[minmax(0,1fr)_3.75rem_5.5rem_2rem] gap-1.5 px-0.5 text-[10.5px] font-bold tracking-wide text-muted uppercase">
        <span>Producto</span>
        <span className="text-center">Cant.</span>
        <span>Precio c/u</span>
        <span />
      </div>
      {items.map((it, i) => (
        <div key={i} className="grid grid-cols-[minmax(0,1fr)_3.75rem_5.5rem_2rem] items-center gap-1.5">
          <input
            id={`${idPrefix}-name-${i}`}
            value={it.name}
            onChange={(e) => update(i, { name: e.target.value })}
            maxLength={120}
            placeholder={i === 0 ? 'Ej.: Cartera roja' : 'Producto'}
            aria-label={`Producto ${i + 1}`}
            className="input-field min-w-0 !px-2.5 !py-2 text-[13px]"
          />
          <input
            value={it.qty}
            onChange={(e) => update(i, { qty: e.target.value.replace(/[^\d.,]/g, '').slice(0, 7) })}
            inputMode="decimal"
            aria-label={`Cantidad ${i + 1}`}
            className="input-field min-w-0 !px-1.5 !py-2 text-center text-[13px]"
          />
          <input
            value={it.price}
            onChange={(e) => update(i, { price: e.target.value.replace(/[^\d.,]/g, '').slice(0, 10) })}
            inputMode="decimal"
            placeholder="S/ —"
            aria-label={`Precio ${i + 1}`}
            className="input-field min-w-0 !px-2 !py-2 text-[13px]"
          />
          <button
            type="button"
            onClick={() => remove(i)}
            aria-label={`Quitar producto ${i + 1}`}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-red-50 hover:text-red-600"
          >
            <IconTrash className="h-4 w-4" />
          </button>
        </div>
      ))}
      <div className="flex items-center justify-between gap-2 pt-0.5">
        <button
          type="button"
          onClick={() => onChange([...items, emptyItem()])}
          disabled={items.length >= MAX_ITEMS}
          className="text-[13px] font-bold text-brand-dark hover:underline disabled:opacity-50"
        >
          + Agregar producto
        </button>
        {total != null && (
          <p className="text-[13px] text-muted">
            Total: <b className="font-mono text-ink">{money(total)}</b>
          </p>
        )}
      </div>
    </div>
  )
}
