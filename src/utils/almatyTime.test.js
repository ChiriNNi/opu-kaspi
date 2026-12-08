import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TIME_OF_DAY_RE, almatyDateOf, almatyTimeOf, almatyTimeToIso, formatDayRu } from './almatyTime.js'

// Sent at 02:30 Almaty on 27.11, which is still 26.11 in UTC: the report day is the Almaty one.
const LATE_NIGHT_REPORT = '2026-11-26T21:30:00.000Z'

test('the report day and time are taken in Almaty, not in UTC or the browser zone', () => {
  assert.equal(almatyDateOf(LATE_NIGHT_REPORT), '2026-11-27')
  assert.equal(almatyTimeOf(LATE_NIGHT_REPORT), '02:30')
  assert.equal(formatDayRu('2026-11-27'), '27.11.2026')
})

test('a chosen time lands on the report day in Almaty (UTC+5)', () => {
  assert.equal(almatyTimeToIso('2026-11-27', '09:15'), '2026-11-27T04:15:00.000Z')
  assert.equal(almatyTimeToIso('2026-11-27', '00:00'), '2026-11-26T19:00:00.000Z')
  assert.equal(almatyTimeToIso('2026-11-27', '23:59'), '2026-11-27T18:59:00.000Z')
  assert.equal(almatyDateOf(almatyTimeToIso('2026-11-27', '23:59')), '2026-11-27')
})

test('bad input gives empty values, and the time format is strict HH:MM', () => {
  assert.equal(almatyDateOf('not a date'), '')
  assert.equal(almatyTimeOf(undefined), '')
  assert.equal(formatDayRu(''), '')
  for (const ok of ['00:00', '09:15', '23:59']) assert.ok(TIME_OF_DAY_RE.test(ok), ok)
  for (const bad of ['24:00', '9:15', '09:60', '', 'noon']) assert.ok(!TIME_OF_DAY_RE.test(bad), bad)
})
