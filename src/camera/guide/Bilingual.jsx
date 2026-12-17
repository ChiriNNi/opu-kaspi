// Текст помощника на двух языках: казахский крупно, русский мелко под ним (см. texts.js).
export default function Bilingual({ text }) {
  if (!text) return null
  return (
    <span className="cg-bilingual">
      <span lang="kk">{text.kk}</span>
      <small lang="ru">{text.ru}</small>
    </span>
  )
}
