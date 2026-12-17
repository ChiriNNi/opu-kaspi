import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEFAULT_RULES, VIEW_RU } from './config.js'
import { evaluateSet } from './photoSet.js'
import { GUIDE_SWITCH, HINTS, INSTRUCTION, VIEW_KK, guideHint, stepText } from './texts.js'

const KAZAKH_LETTER = /[әғқңөұүһі]/i
const isBilingual = (text) => Boolean(text?.kk?.trim() && text?.ru?.trim())
const shot = (view) => ({ view, isQr: view === 'qr', guided: true, confirmed: true })

test('every view the model knows has a Kazakh name', () => {
  assert.deepEqual(Object.keys(VIEW_KK).sort(), Object.keys(VIEW_RU).sort())
})

test('live hints come in Kazakh and Russian', () => {
  for (const hint of Object.values(HINTS)) assert.ok(isBilingual(hint), JSON.stringify(hint))
  assert.deepEqual(guideHint('dark', 'front'), HINTS.dark)
  assert.deepEqual(guideHint(null, 'roof'), { kk: 'Түсіріңіз: үсті', ru: 'Ракурс: крыша' })
  assert.deepEqual(guideHint('view:front', 'front'), { kk: 'Бұл емес, мынаны түсіріңіз: алдыңғы жағы', ru: 'Нужен ракурс: фасад' })
  assert.equal(guideHint(null, null), null)
  assert.equal(guideHint('unknown_flag', 'front'), null)
})

test('step labels, the switch and the instruction are bilingual', () => {
  assert.deepEqual(stepText('before', 2), { kk: 'Тазалауға дейін · 2-сурет', ru: 'До · фото 2' })
  assert.ok(isBilingual(stepText('after', 1)) && isBilingual(stepText('defect', 1)))
  for (const text of [...Object.values(GUIDE_SWITCH), INSTRUCTION.title, ...INSTRUCTION.steps]) {
    assert.ok(isBilingual(text), JSON.stringify(text))
    assert.match(text.kk, KAZAKH_LETTER)
  }
})

test('photo set advice is bilingual', () => {
  const result = evaluateSet([shot('front')], [shot('qr')], 'ПОЛНАЯ МОЙКА', DEFAULT_RULES)
  assert.ok(result.problems.length > 0)
  for (const problem of result.problems) assert.ok(isBilingual(problem.text), problem.code)
  const roof = result.problems.find((problem) => problem.code === 'need_roof')
  assert.deepEqual(roof.text, { kk: 'Тазалауға дейінгі сурет жоқ: үсті', ru: 'Нет фото «до»: крыша' })
})
