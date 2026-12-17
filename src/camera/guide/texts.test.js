import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DEFAULT_RULES, VIEW_RU } from './config.js'
import { evaluateSet } from './photoSet.js'
import { GUIDE_SWITCH, HINTS, INSTRUCTION, VIEW_KK, guideHint, shootViewKk, stepText } from './texts.js'

const KAZAKH_LETTER = /[әғқңөұүһі]/i
const isBilingual = (text) => Boolean(text?.kk?.trim() && text?.ru?.trim())
const shot = (view) => ({ view, isQr: view === 'qr', guided: true, confirmed: true })

test('every view the model knows has a Kazakh name and a Kazakh "shoot it" phrase', () => {
  assert.deepEqual(Object.keys(VIEW_KK).sort(), Object.keys(VIEW_RU).sort())
  for (const view of Object.keys(VIEW_RU)) assert.match(shootViewKk(view), /түсіріңіз$/)
})

test('live hints come in Kazakh and Russian', () => {
  for (const hint of Object.values(HINTS)) assert.ok(isBilingual(hint), JSON.stringify(hint))
  assert.deepEqual(guideHint('dark', 'front'), HINTS.dark)
  assert.deepEqual(guideHint(null, 'roof'), { kk: 'Үстін түсіріңіз', ru: 'Ракурс: крыша' })
  assert.deepEqual(guideHint('view:front', 'front'), { kk: 'Алдыңғы жағын түсіріңіз', ru: 'Нужен ракурс: фасад' })
  assert.deepEqual(guideHint('view:side', 'side'), { kk: 'Оң-сол жағын / артын түсіріңіз', ru: 'Нужен ракурс: бок / зад' })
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
