// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const ordersApi = vi.hoisted(() => ({ updateOrderItems: vi.fn(), updateOrderAmount: vi.fn() }))
vi.mock('../src/utils/orders', async (orig) => ({ ...(await orig()), ...ordersApi }))

import { cleanItems, itemsLines, itemsTotal } from '../src/utils/orderItems.js'
import { buildWhatsAppSummary } from '../src/utils/whatsapp.js'
import { orderSummaryText } from '../src/utils/orderSummary.js'
import OrderSummaryModal from '../src/components/dashboard/OrderSummaryModal.jsx'

afterEach(cleanup)

test('cleanItems limpia filas vacías, cantidades y precios raros', () => {
  const items = cleanItems([
    { name: '  Cartera  roja ', qty: '2', price: '45,5' },
    { name: '', qty: '3', price: '10' },
    { name: 'Billetera', qty: 'abc', price: 'x' },
    { name: 'Correa', qty: '0', price: '-4' },
  ])
  expect(items).toEqual([
    { name: 'Cartera roja', qty: 2, price: 45.5 },
    { name: 'Billetera', qty: 1, price: null },
    { name: 'Correa', qty: 1, price: null },
  ])
  expect(itemsTotal(items)).toBe(91)
  expect(itemsTotal([{ name: 'a', qty: 1, price: null }])).toBe(null)
  expect(itemsLines(items)).toEqual(['2 × Cartera roja — S/ 91.00', '1 × Billetera', '1 × Correa', 'Total: S/ 91.00'])
})

test('el mensaje de WhatsApp y el resumen copiable llevan el detalle', () => {
  const msg = buildWhatsAppSummary({ deliveryMethod: 'store', fullName: 'Ana', items: [{ name: 'Cartera', qty: '2', price: '50' }] }, { businessName: 'JT' })
  expect(msg).toContain('🛒 *Detalle del pedido:*')
  expect(msg).toContain('• 2 × Cartera — S/ 100.00')
  expect(msg).toContain('💰 *Total: S/ 100.00*')
  expect(buildWhatsAppSummary({ deliveryMethod: 'store', fullName: 'Ana' }, {})).not.toContain('Detalle')
  const text = orderSummaryText({ trackingCode: 'ANOTA-1', items: [{ name: 'Cartera', qty: 2, price: 50 }] })
  expect(text).toContain('DETALLE DEL PEDIDO\n1.: 2 × Cartera — S/ 100.00\nTotal: S/ 100.00')
})

const ORDER = { id: 9, trackingCode: 'ANOTA-9', status: 'pending', deliveryMethod: 'store', customerName: 'Ana', amount: null, items: [] }

test('Pro: en Ver resumen se agrega el detalle, se guarda y se usa el total como monto', async () => {
  ordersApi.updateOrderItems.mockResolvedValue({ ok: true, items: [{ name: 'Cartera', qty: 2, price: 50 }] })
  const patched = vi.fn()
  render(<OrderSummaryModal order={{ ...ORDER }} proEnabled onClose={() => {}} onOrderPatched={patched} />)
  expect(screen.getByText(/El cliente no escribió el detalle/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: '+ Agregar productos' }))
  fireEvent.change(screen.getByLabelText('Producto 1'), { target: { value: 'Cartera' } })
  fireEvent.change(screen.getByLabelText('Cantidad 1'), { target: { value: '2' } })
  fireEvent.change(screen.getByLabelText('Precio 1'), { target: { value: '50' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar detalle' }))
  await waitFor(() => expect(patched).toHaveBeenCalledWith(9, { items: [{ name: 'Cartera', qty: 2, price: 50 }] }))
  expect(ordersApi.updateOrderItems.mock.calls[0][1][0]).toMatchObject({ name: 'Cartera', qty: '2', price: '50' })
  const panel = await screen.findByRole('region', { name: /Detalle del pedido/ })
  await waitFor(() => expect(panel.textContent).toContain('Total: S/ 100.00'))
  fireEvent.click(screen.getByRole('button', { name: 'Usar como monto del pedido' }))
  expect(screen.getByLabelText('Monto del pedido (S/)').value).toBe('100.00')
})

test('sin Pro: se ve el detalle que mandó el cliente pero no se edita; si no hay, invita a mejorar', () => {
  render(<OrderSummaryModal order={{ ...ORDER, items: [{ name: 'Billetera', qty: 1, price: null }] }} onClose={() => {}} />)
  expect(screen.getByRole('region', { name: /Detalle del pedido/ }).textContent).toContain('Billetera')
  expect(screen.queryByRole('button', { name: 'Editar' })).toBe(null)
  cleanup()
  render(<OrderSummaryModal order={{ ...ORDER }} onClose={() => {}} />)
  expect(screen.getByText(/es parte del plan Emprendedor Pro/)).toBeTruthy()
})
