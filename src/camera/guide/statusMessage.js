// Что сказать клинеру, когда помощник не проверяет кадры: text — { kk, ru }. null — говорить нечего.
const SHOOT_AS_USUAL = { kk: 'Әдеттегідей түсіре беріңіз.', ru: 'Снимайте как обычно.' }

const withShootAsUsual = (kk, ru) => ({ kk: `${kk} ${SHOOT_AS_USUAL.kk}`, ru: `${ru} ${SHOOT_AS_USUAL.ru}` })

export function statusMessage({ modelStatus, loadedBytes = 0, downloadSizeMb, stopped }) {
  if (stopped === 'slow') {
    return { text: withShootAsUsual('Көмекші өшірілді: телефон үлгермейді.', 'Помощник выключен: телефон не справляется.'), canRetry: false }
  }
  if (stopped) {
    return { text: withShootAsUsual('Көмекші қатеге байланысты өшірілді.', 'Помощник выключен из-за ошибки.'), canRetry: false }
  }
  if (modelStatus === 'failed') {
    return {
      text: withShootAsUsual('Көмекші жүктелмеді, түсіру бұрышы тексерілмейді.', 'Помощник не загрузился, ракурс не проверяется.'),
      canRetry: true,
    }
  }
  if (modelStatus === 'loading') {
    const loaded = Math.floor(loadedBytes / 1e6)
    const isDownloading = loaded < downloadSizeMb
    const progressKk = isDownloading ? `${loaded} / ≈${downloadSizeMb} МБ` : 'іске қосылуда'
    const progressRu = isDownloading ? `${loaded} из ≈${downloadSizeMb} МБ` : 'запускается'
    return {
      text: withShootAsUsual(
        `Көмекші жүктелуде: ${progressKk}. Әзірге түсіру бұрышы тексерілмейді.`,
        `Помощник загружается: ${progressRu}. Пока ракурс не проверяется.`,
      ),
      canRetry: false,
    }
  }
  return null
}
