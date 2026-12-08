import JSZip from 'jszip'
import { TIME_OF_DAY_RE, almatyDateOf, almatyTimeToIso } from './almatyTime'
import { stampPhotoFile } from './photoStamp'

const API_URL = import.meta.env.VITE_API_URL || 'https://opu.ic-group.kz'

export const REVIEWER_PHOTO_ROLES = ['admin', 'auditor']

export function canAddReviewerPhotos(user) {
  return REVIEWER_PHOTO_ROLES.includes(user?.role)
}

export const IMAGE_EXT_RE = /\.(jpe?g|png|webp|heic|heif|gif|bmp)$/i

export function isZipFile(file) {
  return /\.zip$/i.test(file?.name || '')
    || file?.type === 'application/zip'
    || file?.type === 'application/x-zip-compressed'
}

export function isImageFile(file) {
  return Boolean(file?.type?.startsWith('image/') || IMAGE_EXT_RE.test(file?.name || ''))
}

// Распаковывает zip и вытаскивает из него только файлы-картинки (папки внутри
// архива игнорируем, всё складываем в один плоский список).
export async function extractImagesFromZip(zipFile) {
  const buffer = await zipFile.arrayBuffer()
  const zip = await JSZip.loadAsync(buffer)
  const entries = Object.values(zip.files).filter(f => !f.dir && !f.name.startsWith('__MACOSX/') && IMAGE_EXT_RE.test(f.name))
  const files = []
  for (const entry of entries) {
    const blob = await entry.async('blob')
    const name = entry.name.split('/').pop()
    if (!name || name.startsWith('._')) continue
    files.push(new File([blob], name, { type: blob.type || 'image/jpeg' }))
  }
  return files
}

export function countVisiblePhotos(photos, includeHidden = false) {
  const list = Array.isArray(photos) ? photos : []
  return includeHidden ? list.length : list.filter(p => !p?.hidden).length
}

// Фото проверяющего получают день отчёта и выбранное время (по Алматы), а не дату файла
// и не момент загрузки. Сервер сам считает момент из captured_time и дня отчёта;
// before/after_captured_at с тем же моментом нужны только серверу прежней версии.
// На каждое фото, как у клинера, наносится рамка: этот момент, адрес и город постомата отчёта.
export async function uploadReviewerPhotos({ reportId, reportSubmittedAt, reportLocation, capturedTime, beforeFiles = [], afterFiles = [] }) {
  const token = localStorage.getItem('token')
  if (!token) throw new Error('Требуется авторизация')
  if (!beforeFiles.length && !afterFiles.length) {
    throw new Error('Выберите хотя бы одно фото')
  }
  const reportDay = almatyDateOf(reportSubmittedAt)
  if (!reportDay) throw new Error('Не удалось определить дату отчёта')
  if (!TIME_OF_DAY_RE.test(capturedTime || '')) throw new Error('Укажите время съёмки')

  const capturedIso = almatyTimeToIso(reportDay, capturedTime)
  const stamp = { submittedAt: capturedIso, address: reportLocation?.address || '', city: reportLocation?.city || '' }
  const stampAll = (files) => Promise.all(files.map(async file => {
    try {
      return await stampPhotoFile(file, stamp)
    } catch (err) {
      throw new Error(`Не удалось обработать фото «${file.name}»: ${err.message}`)
    }
  }))
  const [stampedBefore, stampedAfter] = [await stampAll(beforeFiles), await stampAll(afterFiles)]

  const formData = new FormData()
  formData.append('captured_time', capturedTime)
  stampedBefore.forEach(file => {
    formData.append('before', file, file.name)
    formData.append('before_captured_at', capturedIso)
  })
  stampedAfter.forEach(file => {
    formData.append('after', file, file.name)
    formData.append('after_captured_at', capturedIso)
  })

  // Сырой fetch (не axios с Content-Type: application/json) — стабильно работает с FormData на iOS Safari и ПК.
  const response = await fetch(`${API_URL}/api/pst/${reportId}/reviewer-photos`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: formData,
  })

  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(data.error || `Сервер вернул ошибку ${response.status}`)
  }
  return data
}
