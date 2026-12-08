import JSZip from 'jszip'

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

function fileCapturedIso(file, fallbackIso) {
  if (file?.lastModified) {
    const d = new Date(file.lastModified)
    if (!Number.isNaN(d.getTime())) return d.toISOString()
  }
  return fallbackIso
}

export async function uploadReviewerPhotos({ reportId, beforeFiles = [], afterFiles = [] }) {
  const token = localStorage.getItem('token')
  if (!token) throw new Error('Требуется авторизация')
  if (!beforeFiles.length && !afterFiles.length) {
    throw new Error('Выберите хотя бы одно фото')
  }

  const nowIso = new Date().toISOString()
  const formData = new FormData()
  beforeFiles.forEach(file => {
    formData.append('before', file, file.name)
    formData.append('before_captured_at', fileCapturedIso(file, nowIso))
  })
  afterFiles.forEach(file => {
    formData.append('after', file, file.name)
    formData.append('after_captured_at', fileCapturedIso(file, nowIso))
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
