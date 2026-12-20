// @vitest-environment jsdom
import { afterEach, expect, test } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { annualPrice, annualQuote } from '../src/utils/annualPlans.js'
import AnnualCalculator from '../src/components/AnnualCalculator.jsx'

afterEach(cleanup)

const PLANS = [
  { id: 1, name: 'Prueba Free', pricePerDay: 0, trialDays: 15 },
  { id: 2, name: 'Emprendedor', pricePerDay: 1, trialDays: 0 },
  { id: 3, name: 'Emprendedor Pro', pricePerDay: 1.5, trialDays: 0 },
]

test('precio anual con ~20 % de descuento sobre el precio diario normal', () => {
  expect(annualPrice(1)).toBe(289)
  expect(annualPrice(1.5)).toBe(429)
  expect(annualPrice(0)).toBe(null)
  expect(annualQuote(1.5)).toMatchObject({ regular: 547.5, savings: 118.5, perDay: 1.18, perMonth: 35.75, freeDays: 79 })
  expect(annualQuote(1)).toMatchObject({ regular: 365, savings: 76, freeDays: 76 })
})

test('el botón abre la calculadora (Pro por defecto) y se puede cambiar de plan', () => {
  render(<AnnualCalculator plans={PLANS} />)
  expect(screen.queryByText('Tu cálculo')).toBe(null)
  fireEvent.click(screen.getByRole('button', { name: /Hacer cálculo anual/ }))
  expect(screen.getByText('S/ 429')).toBeTruthy()
  expect(screen.getByText('S/ 118.50')).toBeTruthy()
  expect(screen.getByText(/79 días de servicio gratis/)).toBeTruthy()
  const link = screen.getByRole('link', { name: /Quiero mi plan anual/ })
  expect(decodeURIComponent(link.href)).toContain('plan anual Emprendedor Pro* (S/ 429 por 365 días)')
  fireEvent.click(screen.getByRole('tab', { name: 'Emprendedor' }))
  expect(screen.getByText('S/ 289')).toBeTruthy()
  expect(screen.getByText(/76 días de servicio gratis/)).toBeTruthy()
})

test('sin planes pagados no muestra nada', () => {
  const { container } = render(<AnnualCalculator plans={[PLANS[0]]} />)
  expect(container.innerHTML).toBe('')
})
