// @vitest-environment jsdom
import { beforeEach, expect, test } from 'vitest'
import {
  DEFAULT_REMIND_BEFORE,
  defaultReminderWhen,
  loadReminders,
  newReminder,
  remindBeforeLabel,
  remindBeforeOf,
  saveReminders,
  syncReminders,
} from '../src/utils/reminders.js'

beforeEach(() => localStorage.clear())

test('los recordatorios nuevos guardan su aviso previo; los antiguos valen 6 h', () => {
  const r = newReminder({ text: 'Llamar a la agencia', dueDate: '2026-12-21', dueTime: '10:00' })
  expect(r.remindBefore).toBe(DEFAULT_REMIND_BEFORE)
  expect(remindBeforeOf(newReminder({ text: 'x', remindBefore: 10 }))).toBe(10)
  expect(remindBeforeOf({ text: 'viejo' })).toBe(360)
  expect(remindBeforeOf(newReminder({ text: 'x', remindBefore: 0 }))).toBe(0)
  expect(remindBeforeLabel(30)).toBe('30 min antes')
  expect(remindBeforeLabel(1440)).toBe('1 día antes')
  expect(remindBeforeLabel(0)).toBe('')

  saveReminders('m', [r, newReminder({ text: 'raro', remindBefore: 'abc' })])
  const back = loadReminders('m')
  expect(back[0].remindBefore).toBe(60)
  expect(back[1].remindBefore).toBe(DEFAULT_REMIND_BEFORE)
})

test('la hora por defecto es el próximo cuarto de hora con 30 min de margen', () => {
  const w = defaultReminderWhen(new Date(2026, 11, 20, 10, 7).getTime())
  expect(w).toEqual({ date: '2026-12-20', time: '10:45' })
})

test('sincroniza remind_before y, si la base aún no tiene la columna, sube sin ella', async () => {
  const rows = new Map()
  let withColumn = false
  const client = {
    from: () => ({
      select: async () => ({ data: [...rows.values()], error: null }),
      upsert: async (list) => {
        if (!withColumn && list.some((x) => 'remind_before' in x)) {
          return { error: { code: 'PGRST204', message: "Could not find the 'remind_before' column of 'merchant_reminders' in the schema cache" } }
        }
        list.forEach((x) => rows.set(x.id, { ...x }))
        return { error: null }
      },
    }),
  }
  saveReminders('m', [newReminder({ text: 'A', dueDate: '2026-12-21', dueTime: '10:00', remindBefore: 30 })])
  await syncReminders('m', { getClient: async () => client })
  expect(rows.size).toBe(1)
  expect('remind_before' in [...rows.values()][0]).toBe(false)
  expect(loadReminders('m')[0].remindBefore).toBe(30)

  withColumn = true
  rows.clear()
  saveReminders('m', loadReminders('m').map((x) => ({ ...x, text: 'A2' })))
  await syncReminders('m', { getClient: async () => client })
  expect([...rows.values()][0].remind_before).toBe(30)
})
