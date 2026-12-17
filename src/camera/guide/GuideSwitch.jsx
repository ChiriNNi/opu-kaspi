import { GUIDE_SWITCH, INSTRUCTION } from './texts'
import Bilingual from './Bilingual'
import './CameraGuide.css'

// Пояснение, инструкция и выключатель помощника в форме отчёта. Это единственный способ узнать о помощнике и выключить
// его без ссылки: общего чата у клинеров нет. Тексты на казахском и русском (texts.js).
export default function GuideSwitch({ isOn, onChange }) {
  return (
    <div className="cg-switch">
      <Bilingual text={isOn ? GUIDE_SWITCH.on : GUIDE_SWITCH.off} />
      {isOn && (
        <details className="cg-instruction">
          <summary><Bilingual text={INSTRUCTION.title} /></summary>
          <ol>
            {INSTRUCTION.steps.map((step) => <li key={step.ru}><Bilingual text={step} /></li>)}
          </ol>
        </details>
      )}
      <button type="button" onClick={() => onChange(!isOn)}>
        <Bilingual text={isOn ? GUIDE_SWITCH.turnOff : GUIDE_SWITCH.turnOn} />
      </button>
    </div>
  )
}
