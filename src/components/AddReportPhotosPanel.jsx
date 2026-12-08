import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, ImagePlus, Loader2, UploadCloud, X } from 'lucide-react'
import { extractImagesFromZip, isImageFile, isZipFile, uploadReviewerPhotos } from '../utils/pstPhotos'
import { TIME_OF_DAY_RE, almatyDateOf, almatyTimeOf, formatDayRu } from '../utils/almatyTime'
import './AddReportPhotosPanel.css'

const formatSize = (bytes) => {
  if (!bytes) return ''
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`
  return `${Math.max(1, Math.round(bytes / 1024))} КБ`
}

function makeItem(file) {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    file,
    previewUrl: file.type?.startsWith('image/') ? URL.createObjectURL(file) : null,
  }
}

function DropSection({
  title,
  highlighted,
  items,
  busy,
  disabled,
  onFilesPicked,
  onRemove,
}) {
  const [dragging, setDragging] = useState(false)

  const handleChange = (e) => {
    const picked = Array.from(e.target.files || [])
    e.target.value = ''
    if (picked.length) onFilesPicked(picked)
  }

  const handleDrop = (e) => {
    e.preventDefault()
    setDragging(false)
    if (disabled || busy) return
    const dropped = Array.from(e.dataTransfer?.files || [])
    if (dropped.length) onFilesPicked(dropped)
  }

  return (
    <div className={`arp-section ${highlighted ? 'is-highlighted' : ''}`}>
      <div className="arp-section-head">
        <span>{title}</span>
        <span className="arp-count">{items.length}</span>
      </div>

      <label
        className={`arp-drop ${dragging ? 'is-dragging' : ''} ${busy ? 'is-busy' : ''}`}
        onDragOver={(e) => { e.preventDefault(); if (!disabled && !busy) setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
      >
        {busy ? <Loader2 size={16} className="spin" /> : <ImagePlus size={16} />}
        <span>{busy ? 'Распаковка архива...' : 'Выбрать фото или ZIP'}</span>
        <input
          type="file"
          accept="image/*,.zip,application/zip,application/x-zip-compressed"
          multiple
          disabled={disabled || busy}
          onChange={handleChange}
          hidden
        />
      </label>

      {items.length > 0 && (
        <div className="arp-previews">
          {items.map((item) => (
            <div key={item.id} className="arp-preview-item" title={`${item.file.name} (${formatSize(item.file.size)})`}>
              {item.previewUrl ? (
                <img src={item.previewUrl} alt={item.file.name} />
              ) : (
                <div className="arp-preview-fallback">{item.file.name.slice(-4)}</div>
              )}
              <button
                type="button"
                className="arp-preview-remove"
                onClick={() => onRemove(item.id)}
                disabled={disabled}
                aria-label="Убрать фото"
              >
                <X size={11} />
              </button>
              <div className="arp-preview-size">{formatSize(item.file.size)}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// reportOptions: [{ id, label, submittedAt }] when several reports of the day can take the photos.
export default function AddReportPhotosPanel({
  reportId,
  reportSubmittedAt,
  reportLocation,
  reportOptions = null,
  activeTab = 'before',
  onUploaded,
  onClose,
}) {
  const [targetId, setTargetId] = useState(() => Number(reportId))
  const [beforeItems, setBeforeItems] = useState([])
  const [afterItems, setAfterItems] = useState([])
  const [unzippingBefore, setUnzippingBefore] = useState(false)
  const [unzippingAfter, setUnzippingAfter] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  // Фото получают дату выбранного отчёта; время выбирает проверяющий, по умолчанию — время отчёта.
  const targetSubmittedAt = reportOptions?.find(opt => opt.id === targetId)?.submittedAt ?? reportSubmittedAt
  const reportDay = almatyDateOf(targetSubmittedAt)
  const [capturedTime, setCapturedTime] = useState(() => almatyTimeOf(targetSubmittedAt))
  const [isTimeEdited, setIsTimeEdited] = useState(false)

  useEffect(() => {
    setTargetId(Number(reportId))
  }, [reportId])

  useEffect(() => {
    if (!isTimeEdited) setCapturedTime(almatyTimeOf(targetSubmittedAt))
  }, [targetSubmittedAt, isTimeEdited])

  const liveItemsRef = useRef({ before: [], after: [] })
  useEffect(() => {
    liveItemsRef.current = { before: beforeItems, after: afterItems }
  }, [beforeItems, afterItems])

  useEffect(() => () => {
    const { before, after } = liveItemsRef.current
    ;[...before, ...after].forEach(item => {
      if (item.previewUrl) URL.revokeObjectURL(item.previewUrl)
    })
  }, [])

  const ingestFiles = (setter, setBusy) => async (picked) => {
    setError('')
    const zips = picked.filter(isZipFile)
    const plain = picked.filter(f => !isZipFile(f))
    const validImages = plain.filter(isImageFile)
    const skippedCount = plain.length - validImages.length

    if (validImages.length) {
      setter(prev => [...prev, ...validImages.map(makeItem)])
    }
    if (skippedCount > 0) {
      setError(`Пропущено файлов не-изображений: ${skippedCount}`)
    }

    if (zips.length) {
      setBusy(true)
      try {
        for (const zip of zips) {
          const extracted = await extractImagesFromZip(zip)
          if (extracted.length === 0) {
            setError(`В архиве «${zip.name}» не нашлось изображений`)
          } else {
            setter(prev => [...prev, ...extracted.map(makeItem)])
          }
        }
      } catch (err) {
        setError(`Не удалось распаковать архив: ${err.message}`)
      } finally {
        setBusy(false)
      }
    }
  }

  const removeItem = (setter) => (id) => {
    setter(prev => {
      const target = prev.find(x => x.id === id)
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl)
      return prev.filter(x => x.id !== id)
    })
  }

  const totalCount = beforeItems.length + afterItems.length
  const busy = unzippingBefore || unzippingAfter || submitting
  const isTimeValid = TIME_OF_DAY_RE.test(capturedTime)

  const handleSubmit = async () => {
    if (totalCount === 0 || busy || !isTimeValid || !reportDay) return
    setSubmitting(true)
    setError('')
    try {
      const result = await uploadReviewerPhotos({
        reportId: targetId,
        reportSubmittedAt: targetSubmittedAt,
        reportLocation,
        capturedTime,
        beforeFiles: beforeItems.map(x => x.file),
        afterFiles: afterItems.map(x => x.file),
      })
      ;[...beforeItems, ...afterItems].forEach(item => {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl)
      })
      setBeforeItems([])
      setAfterItems([])
      onUploaded?.(result.report, result.added)
    } catch (err) {
      setError(err?.message || 'Не удалось загрузить фотографии')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="arp-panel">
      <div className="arp-header">
        <div>
          <div className="arp-title">Дополнить отчёт фотографиями</div>
          <div className="arp-sub">
            Исходные фото клинера не изменяются — новые файлы добавятся в конец отчёта
          </div>
        </div>
        <button type="button" className="arp-close" onClick={onClose} disabled={submitting} title="Свернуть">
          <X size={15} />
        </button>
      </div>

      {Array.isArray(reportOptions) && reportOptions.length > 1 && (
        <label className="arp-report-select">
          <span>Добавить в отчёт:</span>
          <select value={targetId} onChange={e => setTargetId(Number(e.target.value))} disabled={submitting}>
            {reportOptions.map(opt => (
              <option key={opt.id} value={opt.id}>{opt.label}</option>
            ))}
          </select>
        </label>
      )}

      <div className="arp-when">
        <label htmlFor={`arp-time-${targetId}`} className="arp-when-label">Дата и время съёмки</label>
        <span className="arp-when-date" title="Дата отчёта, её нельзя изменить">
          {formatDayRu(reportDay) || '—'}
        </span>
        <input
          id={`arp-time-${targetId}`}
          type="time"
          className="arp-when-time"
          value={capturedTime}
          onChange={e => { setCapturedTime(e.target.value); setIsTimeEdited(true) }}
          disabled={submitting}
          required
        />
        <span className="arp-when-hint">дата — день отчёта, время по Алматы</span>
      </div>

      <div className="arp-grid">
        <DropSection
          title="До уборки"
          highlighted={activeTab === 'before'}
          items={beforeItems}
          busy={unzippingBefore}
          disabled={submitting}
          onFilesPicked={ingestFiles(setBeforeItems, setUnzippingBefore)}
          onRemove={removeItem(setBeforeItems)}
        />
        <DropSection
          title="После уборки"
          highlighted={activeTab === 'after'}
          items={afterItems}
          busy={unzippingAfter}
          disabled={submitting}
          onFilesPicked={ingestFiles(setAfterItems, setUnzippingAfter)}
          onRemove={removeItem(setAfterItems)}
        />
      </div>

      {error && (
        <div className="arp-error">
          <AlertTriangle size={14} />
          <span>{error}</span>
        </div>
      )}

      <div className="arp-actions">
        <button type="button" className="arp-btn-cancel" onClick={onClose} disabled={submitting}>
          Отмена
        </button>
        <button
          type="button"
          className="arp-btn-submit"
          onClick={handleSubmit}
          disabled={totalCount === 0 || busy || !isTimeValid || !reportDay}
        >
          {submitting ? (
            <><Loader2 size={14} className="spin" /> Загрузка...</>
          ) : (
            <><UploadCloud size={14} /> Добавить {totalCount > 0 ? `${totalCount} фото` : 'фото'}</>
          )}
        </button>
      </div>
    </div>
  )
}
