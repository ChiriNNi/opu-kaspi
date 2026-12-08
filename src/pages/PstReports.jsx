import { useEffect, useState, useCallback, useRef } from 'react'
import api from '../api'
import * as XLSX from 'xlsx'
import JSZip from 'jszip'
import {
  Search, ChevronUp, ChevronDown, ChevronsUpDown,
  X, ArrowLeft, ArrowRight, MapPin, RefreshCw,
  Eye, Building2, Download, ImageDown, UploadCloud,
  CheckCircle2, AlertTriangle, ImagePlus, Loader2
} from 'lucide-react'
import DatePicker from '../components/DatePicker'
import AddReportPhotosPanel from '../components/AddReportPhotosPanel'
import { canAddReviewerPhotos, countVisiblePhotos, extractImagesFromZip, isZipFile } from '../utils/pstPhotos'
import { useStore } from '../store'
import './PstReports.css'

const formatDate = (val) => {
  if (!val) return '—'
  return new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit'
  }).format(new Date(val))
}

const COLUMNS = [
  { key: 'id',              label: 'ID',          width: 55,  sortable: true },
  { key: 'location_id',    label: 'ID поста',    width: 90,  sortable: true },
  { key: 'submitted_at',   label: 'Дата/Время',  width: 140, sortable: true },
  { key: 'city',           label: 'Город',       width: 110, sortable: true },
  { key: 'branch',         label: 'Филиал',      width: 130, sortable: false },
  { key: 'address',        label: 'Адрес',       width: 230, sortable: false },
  { key: 'install_place',  label: 'Тип',         width: 90,  sortable: false },
  { key: 'distance_meters',label: 'Дист.',       width: 65,  sortable: false },
  { key: 'before_count',   label: 'До',          width: 50,  sortable: false },
  { key: 'after_count',    label: 'После',       width: 55,  sortable: false },
  { key: 'drive_count',    label: 'Архив',       width: 55,  sortable: false },
  { key: 'work_type',      label: 'Тип работы',  width: 130, sortable: false },
]

async function downloadReportZip(reportId, label = '') {
  const detail = await api.get(`/pst/${reportId}`)
  const d = detail.data.report || detail.data
  const dt = new Date(d.submitted_at)
  const dateStr = `${String(dt.getDate()).padStart(2,'0')}.${String(dt.getMonth()+1).padStart(2,'0')}.${dt.getFullYear()}`
  const timeStr = `${String(dt.getHours()).padStart(2,'0')}-${String(dt.getMinutes()).padStart(2,'0')}`
  const safe = s => String(s || '').replace(/[\/\\:*?"<>|]/g, '').trim()
  const folder = label || `${dateStr}_${timeStr}_ID${safe(d.location_id)}`

  const zip = new JSZip()

  const photoToUrl = (p) => {
    if (p?.driveId) return `https://drive.google.com/uc?export=download&id=${p.driveId}`
    if (p?.path) {
      const rel = p.path.replace('/home/icgroup/uploads/', '')
      return `https://opu.ic-group.kz/api/pst/img?p=${encodeURIComponent(rel)}`
    }
    return p?.dataUrl || null
  }

  const addPhoto = async (p, name) => {
    try {
      const url = photoToUrl(p)
      if (!url) return
      if (url.startsWith('data:')) {
        const [, b64] = url.split(',')
        zip.file(`${folder}/${name}`, b64, { base64: true })
      } else {
        const r = await fetch(url)
        if (r.ok) zip.file(`${folder}/${name}`, await r.blob())
      }
    } catch {}
  }

  await Promise.all([
    ...(d.before_photos || []).map((p, i) => addPhoto(p, `до_${i+1}.jpg`)),
    ...(d.after_photos  || []).map((p, i) => addPhoto(p, `после_${i+1}.jpg`)),
  ])

  const blob = await zip.generateAsync({ type: 'blob' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${folder}.zip`
  a.click()
  URL.revokeObjectURL(a.href)
}

function SortIcon({ col, sortBy, sortDir }) {
  if (!col.sortable) return null
  if (sortBy !== col.key) return <ChevronsUpDown size={13} className="sort-icon muted" />
  return sortDir === 'asc'
    ? <ChevronUp size={13} className="sort-icon active" />
    : <ChevronDown size={13} className="sort-icon active" />
}

const pstPhotoUrl = (photo, mode = 'full') => {
  if (photo?.driveId) {
    const size = mode === 'thumb' ? 'w400' : 'w2400'
    return `https://drive.google.com/thumbnail?id=${photo.driveId}&sz=${size}`
  }
  if (photo?.path) {
    const rel = photo.path.replace('/home/icgroup/uploads/', '')
    return `/api/pst/img?p=${encodeURIComponent(rel)}`
  }
  return photo?.dataUrl || null
}

// Полноэкранный просмотрщик с пинч-зумом (touch), зумом колесом мыши и двойным тапом/кликом.
// Слушатели wheel/touchmove навешаны вручную через addEventListener(passive:false) —
// синтетические onWheel/onTouchMove в React пассивны, и preventDefault() в них не срабатывает,
// из-за чего страница скроллится вместо зума фото.
function ZoomableLightbox({ photos, index, label, onClose }) {
  const [i, setI] = useState(index || 0)
  const [scale, setScale] = useState(1)
  const [pos, setPos] = useState({ x: 0, y: 0 })
  const dragRef = useRef(null)
  const pinchRef = useRef(null)
  const stageRef = useRef(null)
  const scaleRef = useRef(1)
  const posRef = useRef({ x: 0, y: 0 })

  useEffect(() => { scaleRef.current = scale }, [scale])
  useEffect(() => { posRef.current = pos }, [pos])

  const reset = () => { setScale(1); setPos({ x: 0, y: 0 }) }
  const prev = (e) => { e?.stopPropagation(); reset(); setI(v => (v - 1 + photos.length) % photos.length) }
  const next = (e) => { e?.stopPropagation(); reset(); setI(v => (v + 1) % photos.length) }

  useEffect(() => {
    const handler = e => {
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowLeft') prev()
      else if (e.key === 'ArrowRight') next()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [onClose, photos.length])

  const clampScale = (s) => Math.min(5, Math.max(1, s))
  const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)

  useEffect(() => {
    const el = stageRef.current
    if (!el) return

    const onWheel = (e) => {
      e.preventDefault()
      const next = clampScale(scaleRef.current - e.deltaY * 0.0015)
      setScale(next)
      if (next === 1) setPos({ x: 0, y: 0 })
    }

    const onTouchStart = (e) => {
      if (e.touches.length === 2) {
        pinchRef.current = { startDist: dist(e.touches), startScale: scaleRef.current }
      } else if (e.touches.length === 1 && scaleRef.current > 1) {
        dragRef.current = { x: e.touches[0].clientX - posRef.current.x, y: e.touches[0].clientY - posRef.current.y }
      }
    }
    const onTouchMove = (e) => {
      if (e.touches.length === 2 && pinchRef.current) {
        e.preventDefault()
        const factor = dist(e.touches) / pinchRef.current.startDist
        setScale(clampScale(pinchRef.current.startScale * factor))
      } else if (e.touches.length === 1 && dragRef.current) {
        e.preventDefault()
        setPos({ x: e.touches[0].clientX - dragRef.current.x, y: e.touches[0].clientY - dragRef.current.y })
      }
    }
    const onTouchEnd = (e) => {
      if (e.touches.length < 2) pinchRef.current = null
      if (e.touches.length < 1) dragRef.current = null
      if (scaleRef.current <= 1) setPos({ x: 0, y: 0 })
    }

    el.addEventListener('wheel', onWheel, { passive: false })
    el.addEventListener('touchstart', onTouchStart, { passive: false })
    el.addEventListener('touchmove', onTouchMove, { passive: false })
    el.addEventListener('touchend', onTouchEnd, { passive: false })
    return () => {
      el.removeEventListener('wheel', onWheel)
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
      el.removeEventListener('touchend', onTouchEnd)
    }
  }, [])

  const onDoubleClick = (e) => {
    e.stopPropagation()
    if (scale > 1) reset()
    else setScale(2.5)
  }

  const onMouseDown = (e) => {
    if (scale <= 1) return
    dragRef.current = { x: e.clientX - pos.x, y: e.clientY - pos.y }
  }
  const onMouseMove = (e) => {
    if (!dragRef.current) return
    setPos({ x: e.clientX - dragRef.current.x, y: e.clientY - dragRef.current.y })
  }
  const onMouseUp = () => { dragRef.current = null }

  const downloadCurrent = (e) => {
    e.stopPropagation()
    const photo = photos[i]
    if (!photo?.src) return
    const a = document.createElement('a')
    a.href = photo.src
    a.download = photo.name || `pst-photo-${i + 1}.jpg`
    a.target = '_blank'
    document.body.appendChild(a)
    a.click()
    a.remove()
  }

  return (
    <div className="pg-lightbox" onClick={e => { e.stopPropagation(); onClose() }}>
      <button className="pg-lightbox-download" onClick={downloadCurrent} title="Скачать фото"><Download size={20} /></button>
      <button className="pg-lightbox-close" onClick={e => { e.stopPropagation(); onClose() }}><X size={20} /></button>
      <div
        ref={stageRef}
        className="pg-lightbox-stage"
        onClick={e => e.stopPropagation()}
        onDoubleClick={onDoubleClick}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onMouseLeave={onMouseUp}
      >
        <img
          src={photos[i].src}
          alt=""
          className="pg-lightbox-img"
          draggable={false}
          style={{
            transform: `translate(${pos.x}px, ${pos.y}px) scale(${scale})`,
            cursor: scale > 1 ? 'grab' : 'zoom-in',
          }}
        />
      </div>
      {photos.length > 1 && (
        <>
          <button className="pg-lightbox-nav prev" onClick={prev}>‹</button>
          <button className="pg-lightbox-nav next" onClick={next}>›</button>
        </>
      )}
      <div className="pg-lightbox-caption" onClick={e => e.stopPropagation()}>
        {photos[i].caption && <div className="pg-lightbox-caption-text">{photos[i].caption}</div>}
        <div className="pg-lightbox-count">{i + 1} / {photos.length}{label ? ` · ${label}` : ''}</div>
      </div>
    </div>
  )
}

function PhotoModal({ report, isAdmin, canAddPhotos, onReportUpdate, onClose }) {
  const [savingPhoto, setSavingPhoto] = useState('')
  const [addingPhotos, setAddingPhotos] = useState(false)
  const [uploadNotice, setUploadNotice] = useState('')
  const reportLocationId = String(report.location_id || report.location_data?.id || '')
  const isReportDrivePhoto = (photo) => !photo?.postomatId || String(photo.postomatId) === reportLocationId
  const drivePhotos = (isAdmin ? (report.drive_photos ?? []) : (report.drive_photos ?? []).filter(p => !p?.hidden))
    .filter(isReportDrivePhoto)
  const driveBefore = drivePhotos.filter(p => p.section === 'before')
  const driveAfter = drivePhotos.filter(p => p.section === 'after')
  const hiddenDriveCount = (report.drive_photos ?? []).filter(p => p?.hidden).length
  const hasDrive = isAdmin && drivePhotos.length > 0
  // Обычные фото "до/после" скрываются так же, как архивные Drive: админ видит скрытые
  // (с пометкой и кнопкой «Показать»), остальные их вообще не получают.
  const ownBefore = isAdmin ? (report.before_photos ?? []) : (report.before_photos ?? []).filter(p => !p?.hidden)
  const ownAfter = isAdmin ? (report.after_photos ?? []) : (report.after_photos ?? []).filter(p => !p?.hidden)
  const hiddenBeforeCount = (report.before_photos ?? []).filter(p => p?.hidden).length
  const hiddenAfterCount = (report.after_photos ?? []).filter(p => p?.hidden).length
  const [tab, setTab] = useState(hasDrive && !(report.before_photos ?? []).length && !(report.after_photos ?? []).length ? 'drive' : 'before')
  const photos = tab === 'before'
    ? [...ownBefore, ...driveBefore]
    : tab === 'after'
      ? [...ownAfter, ...driveAfter]
      : drivePhotos
  const [lightbox, setLightbox] = useState(null) // { i }

  const handlePhotosUploaded = (updatedReport, added) => {
    onReportUpdate?.(updatedReport)
    setAddingPhotos(false)
    const parts = []
    if (added?.before > 0) parts.push(`до +${added.before}`)
    if (added?.after > 0) parts.push(`после +${added.after}`)
    setUploadNotice(parts.length ? `Фото добавлены (${parts.join(', ')})` : 'Фото добавлены')
    if (added?.after > 0 && !added?.before) setTab('after')
    else if (added?.before > 0 && !added?.after) setTab('before')
  }

  const toggleDrivePhoto = async (photo, e) => {
    e.stopPropagation()
    if (!photo?.driveId || savingPhoto) return
    const hidden = !photo.hidden
    setSavingPhoto(photo.driveId)
    try {
      const res = await api.patch(`/pst/${report.id}/drive-photo-visibility`, { driveId: photo.driveId, hidden })
      const updated = { ...report, drive_photos: res.data.drive_photos || [] }
      onReportUpdate?.(updated)
    } finally {
      setSavingPhoto('')
    }
  }

  const togglePhoto = async (photo, e) => {
    e.stopPropagation()
    if (!photo?.path || savingPhoto) return
    const hidden = !photo.hidden
    const section = (report.before_photos ?? []).some(x => x.path === photo.path) ? 'before' : 'after'
    setSavingPhoto(photo.path)
    try {
      const res = await api.patch(`/pst/${report.id}/photo-visibility`, { section, path: photo.path, hidden })
      const key = section === 'before' ? 'before_photos' : 'after_photos'
      onReportUpdate?.({ ...report, [key]: res.data[key] || [] })
    } finally {
      setSavingPhoto('')
    }
  }

  useEffect(() => {
    const handleKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [onClose])

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <div className="modal-title">
              {report.location_data?.title || report.location_data?.address || '—'}
            </div>
            <div className="modal-meta">
              <MapPin size={13} /> {report.location_data?.city} · {formatDate(report.submitted_at)}
            </div>
          </div>
          <button className="modal-close" onClick={onClose}><X size={20} /></button>
        </div>

        <div className="modal-info-row">
          {[
            ['ID точки', report.location_id],
            ['Тип', report.location_data?.installPlace],
            ['Категория', report.location_data?.category],
            ['Ячеек', report.location_data?.cellsCount],
            ['Дист.', report.location_data?.distanceMeters ? `${report.location_data.distanceMeters} м` : null],
          ].filter(([, v]) => v).map(([label, val]) => (
            <div key={label} className="modal-info-chip">
              <span className="chip-label">{label}</span>
              <span className="chip-val">{val}</span>
            </div>
          ))}
        </div>

        <div className="modal-tabs">
          <button
            className={`modal-tab ${tab === 'before' ? 'active' : ''}`}
            onClick={() => setTab('before')}
          >
            До уборки ({ownBefore.length + driveBefore.length})
            {isAdmin && hiddenBeforeCount > 0 ? ` · скрыто ${hiddenBeforeCount}` : ''}
          </button>
          <button
            className={`modal-tab ${tab === 'after' ? 'active' : ''}`}
            onClick={() => setTab('after')}
          >
            После уборки ({ownAfter.length + driveAfter.length})
            {isAdmin && hiddenAfterCount > 0 ? ` · скрыто ${hiddenAfterCount}` : ''}
          </button>
          {hasDrive && (
            <button
              className={`modal-tab ${tab === 'drive' ? 'active' : ''}`}
              onClick={() => setTab('drive')}
            >
              Архив Drive ({report.drive_photos?.length ?? 0})
              {isAdmin && hiddenDriveCount > 0 ? ` · скрыто ${hiddenDriveCount}` : ''}
            </button>
          )}
          {canAddPhotos && (
            <button
              type="button"
              className={`modal-tab-add-btn ${addingPhotos ? 'active' : ''}`}
              onClick={() => { setAddingPhotos(v => !v); setUploadNotice('') }}
            >
              <ImagePlus size={14} />
              Добавить фото
            </button>
          )}
        </div>

        {uploadNotice && (
          <div className="arp-toast">
            <CheckCircle2 size={14} />
            <span>{uploadNotice}</span>
          </div>
        )}

        {canAddPhotos && addingPhotos && (
          <AddReportPhotosPanel
            reportId={report.id}
            reportSubmittedAt={report.submitted_at}
            reportLocation={report.location_data}
            activeTab={tab}
            onUploaded={handlePhotosUploaded}
            onClose={() => setAddingPhotos(false)}
          />
        )}

        <div className="modal-photos">
          {photos.length === 0 ? (
            <div className="modal-empty">Нет фотографий</div>
          ) : (
            photos.map((p, i) => {
              const src = pstPhotoUrl(p, 'thumb')
              return (
                <button key={i} type="button" className="photo-thumb" onClick={() => setLightbox({ i })}>
                  <img src={src} alt={`фото ${i + 1}`} />
                  {canAddPhotos && p.addedBy && (
                    <span
                      className="photo-added-badge"
                      title={`Дополнил: ${p.addedBy.name || 'проверяющий'}`}
                    >
                      Доп.
                    </span>
                  )}
                  <div className="photo-size">{p.sizeBytes ? `${Math.round(p.sizeBytes / 1024)} КБ` : p.driveId ? 'Drive' : ''}</div>
                  {isAdmin && (p.driveId || p.path) && (() => {
                    const toggle = p.driveId ? toggleDrivePhoto : togglePhoto
                    const busyKey = p.driveId || p.path
                    return (
                      <span
                        className={`photo-hide-toggle ${p.hidden ? 'is-hidden' : ''}`}
                        role="button"
                        tabIndex={0}
                        onClick={(e) => toggle(p, e)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') toggle(p, e)
                        }}
                      >
                        {savingPhoto === busyKey ? '...' : p.hidden ? 'Показать' : 'Скрыть'}
                      </span>
                    )
                  })()}
                </button>
              )
            })
          )}
        </div>
      </div>
      {lightbox && (
        <ZoomableLightbox
          photos={photos.map(p => {
            return {
              src: pstPhotoUrl(p, 'full'),
              name: p?.name || p?.fileName,
              caption: `${formatDate(report.submitted_at)} · ${report.location_data?.address || report.location_data?.title || ''}`,
            }
          })}
          index={lightbox.i}
          label={tab === 'before' ? 'До уборки' : tab === 'after' ? 'После уборки' : 'Drive'}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  )
}

const WORK_TYPES = ['ПОЛНАЯ МОЙКА', 'НАРУЖНЯЯ МОЙКА', 'ИНЦИДЕНТ']

const WT_COLOR = {
  'ИНЦИДЕНТ': '#dc2626',
  'НАРУЖНЯЯ МОЙКА': '#d97706',
  'ПОЛНАЯ МОЙКА': '#5a8a1f',
}

function WorkTypeCell({ row, onUpdate }) {
  const [saving, setSaving] = useState(false)

  const handleChange = async (e) => {
    const wt = e.target.value
    setSaving(true)
    try {
      await api.patch(`/pst/${row.id}/work-type`, { work_type: wt })
      onUpdate(row.id, wt)
    } catch {
      alert('Ошибка при обновлении типа работы')
    } finally {
      setSaving(false)
    }
  }

  const current = row.work_type || 'ПОЛНАЯ МОЙКА'
  return (
    <select
      value={current}
      onChange={handleChange}
      disabled={saving}
      style={{
        fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase',
        color: WT_COLOR[current] || '#5a8a1f',
        border: 'none', background: 'transparent', cursor: 'pointer',
        padding: '2px 0', outline: 'none', appearance: 'auto',
        opacity: saving ? 0.5 : 1,
      }}
    >
      {(WORK_TYPES.includes(current) ? WORK_TYPES : [current, ...WORK_TYPES]).map(wt => (
        <option key={wt} value={wt} disabled={!WORK_TYPES.includes(wt)}>{wt}</option>
      ))}
    </select>
  )
}

// Локальное datetime для value инпута <input type="datetime-local"> — без сдвига в UTC.
const toLocalDatetimeValue = (date) => {
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

const OFFSET_PRESETS = [5, 10, 15, 20, 30, 45]

// ID для постомата, которого нет в нашей базе (например, на складе). Каждый
// такой постомат должен получить свой ID: лист «Инциденты» в «PST на проверку»
// схлопывает инциденты по ID, и общий «СКЛАД» слепил бы их в одну строку.
//  - только цифры — это настоящий ID из админки Kaspi (точка заведена там
//    заранее, например «Новая установка»), берём как есть;
//  - любой другой номер (с корпуса, наклейки) — «SKLAD-<номер>», повторный
//    инцидент по тому же постомату попадёт в ту же строку;
//  - номера нет — «SKLAD-<дата>-<время>», каждый инцидент отдельно.
const warehouseLocationId = (rawNumber, beforeAt) => {
  const value = String(rawNumber || '').trim()
  if (/^\d+$/.test(value)) return value
  const cleaned = value.replace(/\s+/g, '-').replace(/[^0-9A-Za-zА-Яа-яЁё_-]/g, '')
  if (cleaned) return `SKLAD-${cleaned}`.slice(0, 64)
  const d = new Date(beforeAt)
  const base = isNaN(d.getTime()) ? new Date() : d
  const p = (n) => String(n).padStart(2, '0')
  return `SKLAD-${base.getFullYear()}${p(base.getMonth() + 1)}${p(base.getDate())}-${p(base.getHours())}${p(base.getMinutes())}${p(base.getSeconds())}`
}

// Модалка ручной загрузки отчёта администратором: ID постомата → тип мойки →
// фото "До" со своим таймстампом и фото "После" со своим (через сдвиг в минутах
// от времени "До") — то, что раньше только мобильное приложение партнёра умело.
function UploadReportModal({ onClose, onUploaded }) {
  const [postomatId, setPostomatId] = useState('')
  const [feed, setFeed] = useState(null)          // кэш /locations/feed, грузим один раз при открытии
  const [feedLoading, setFeedLoading] = useState(true)
  const [feedError, setFeedError] = useState('')
  const [location, setLocation] = useState(null)  // резолвленная локация по ID
  // Постомата нет в нашей базе (например, стоит на складе). Только для инцидентов:
  // так через ручную загрузку нельзя провести мойку по несуществующей точке.
  const [warehouse, setWarehouse] = useState(false)
  const [whBranch, setWhBranch] = useState('')
  const [whCity, setWhCity] = useState('')
  const [whAddress, setWhAddress] = useState('')
  const [whNote, setWhNote] = useState('')
  const [beforeAt, setBeforeAt] = useState(() => toLocalDatetimeValue(new Date()))
  const [offsetMin, setOffsetMin] = useState(15)
  const [workType, setWorkType] = useState('ПОЛНАЯ МОЙКА')
  const [beforeFiles, setBeforeFiles] = useState([])
  const [afterFiles, setAfterFiles] = useState([])
  const [unzippingBefore, setUnzippingBefore] = useState(false)
  const [unzippingAfter, setUnzippingAfter] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    api.get('/locations/feed')
      .then(res => setFeed(Array.isArray(res.data) ? res.data : []))
      .catch(() => setFeedError('Не удалось загрузить список постоматов для поиска ID'))
      .finally(() => setFeedLoading(false))
  }, [])

  useEffect(() => {
    if (!feed) return
    const id = postomatId.trim()
    if (!id) { setLocation(null); return }
    const found = feed.find(l => String(l.id) === id)
    setLocation(found || null)
  }, [postomatId, feed])

  const branches = Array.from(new Set((feed || []).map(l => l.branch).filter(Boolean)))
    .sort((a, b) => a.localeCompare(b, 'ru'))
  const toggleWarehouse = (on) => {
    setWarehouse(on)
    // Снятие флажка возвращает тип по умолчанию, иначе обычная мойка могла бы
    // по инерции уйти инцидентом.
    setWorkType(on ? 'ИНЦИДЕНТ' : 'ПОЛНАЯ МОЙКА')
  }
  // ID, который есть в базе, складским делать нельзя: отчёт подменил бы карточку
  // реального постомата (категория «Склад», пустые координаты).
  const whIdInBase = warehouse && Boolean(location)
  const whReady = Boolean(whBranch && whAddress.trim()) && !whIdInBase

  const afterAt = (() => {
    const base = new Date(beforeAt)
    if (isNaN(base.getTime())) return null
    return new Date(base.getTime() + Number(offsetMin || 0) * 60000)
  })()

  // Поддерживает и обычные фото, и ZIP-архив с фото (в одном и том же выборе можно
  // смешивать) — архив тут же распаковывается, наружу идут только файлы-картинки.
  const addFiles = (setter, setUnzipping) => async (e) => {
    const picked = Array.from(e.target.files || [])
    e.target.value = ''
    const zips = picked.filter(isZipFile)
    const plain = picked.filter(f => !isZipFile(f))

    if (plain.length) setter(prev => [...prev, ...plain])

    if (zips.length) {
      setUnzipping(true)
      try {
        for (const zip of zips) {
          const extracted = await extractImagesFromZip(zip)
          if (extracted.length === 0) {
            setError(`В архиве «${zip.name}» не нашлось изображений`)
          }
          setter(prev => [...prev, ...extracted])
        }
      } catch (err) {
        setError(`Не удалось распаковать архив: ${err.message}`)
      } finally {
        setUnzipping(false)
      }
    }
  }
  const removeFile = (setter, idx) => setter(prev => prev.filter((_, i) => i !== idx))

  const canSubmit = (warehouse ? whReady : location) && beforeFiles.length > 0 && afterFiles.length > 0 && afterAt
    && !submitting && !unzippingBefore && !unzippingAfter

  const handleSubmit = async (e) => {
    e.preventDefault()
    setError('')
    if (whIdInBase) { setError('Этот ID есть в базе — снимите флажок «нет в базе» и загрузите как обычно'); return }
    if (warehouse && !whReady) { setError('Для постомата не из базы укажите филиал и адрес склада'); return }
    if (!warehouse && !location) { setError('Укажите существующий ID постомата'); return }
    if (beforeFiles.length === 0 || afterFiles.length === 0) {
      setError('Нужно хотя бы одно фото «До» и одно «После»')
      return
    }
    if (!afterAt) { setError('Некорректная дата/время'); return }

    setSubmitting(true)
    try {
      const beforeIso = new Date(beforeAt).toISOString()
      const afterIso = afterAt.toISOString()

      const reportLocation = warehouse
        ? {
            id: warehouseLocationId(postomatId, beforeAt),
            title: whNote.trim() || `Склад — ${whAddress.trim()}`,
            city: whCity.trim() || whBranch,
            branch: whBranch,
            address: whAddress.trim(),
            category: 'Склад',
            installPlace: 'Склад',
            surfaceType: null,
            cellsCount: null,
            lat: null,
            lng: null,
            // Признак, что точки нет в pst_locations: такие отчёты видно в выборках.
            warehouse: true,
            enteredNumber: postomatId.trim() || null,
          }
        : {
            id: location.id,
            title: location.hint || location.address,
            city: location.city,
            branch: location.branch,
            address: location.address,
            category: location.category,
            installPlace: location.installPlace,
            surfaceType: location.surfaceType,
            cellsCount: location.cellsCount,
            lat: location.lat,
            lng: location.lng,
          }

      const reportMeta = {
        submittedAt: afterIso,
        location: reportLocation,
        workType: warehouse ? 'ИНЦИДЕНТ' : workType,
      }

      const formData = new FormData()
      formData.append('report', JSON.stringify(reportMeta))
      beforeFiles.forEach(f => { formData.append('before', f, f.name); formData.append('before_captured_at', beforeIso) })
      afterFiles.forEach(f => { formData.append('after', f, f.name); formData.append('after_captured_at', afterIso) })

      // Как и в мобильной форме — сырой fetch, не общий axios-клиент: FormData с
      // бинарными файлами через axios-интерсептор с Content-Type:application/json
      // по умолчанию иногда ломается (особенно в iOS Safari).
      const API_URL = import.meta.env.VITE_API_URL || 'https://opu.ic-group.kz'
      const token = localStorage.getItem('token')
      const response = await fetch(`${API_URL}/api/pst`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      })
      if (!response.ok) {
        const errData = await response.json().catch(() => ({}))
        throw new Error(errData.error || `Сервер вернул ошибку ${response.status}`)
      }
      onUploaded?.()
      onClose()
    } catch (err) {
      setError(err.message || 'Не удалось загрузить отчёт')
    } finally {
      setSubmitting(false)
    }
  }

  useEffect(() => {
    const handleKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [onClose])

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card upl-card" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <div className="modal-title"><UploadCloud size={16} style={{ verticalAlign: -3, marginRight: 7 }} />Загрузить отчёт</div>
            <div className="modal-meta">Ручное добавление отчёта об уборке — от имени администратора</div>
          </div>
          <button className="modal-close" onClick={onClose}><X size={20} /></button>
        </div>

        <form className="upl-body" onSubmit={handleSubmit}>
          <div className="upl-field">
            <label>{warehouse ? 'ID Kaspi или номер на корпусе (если есть)' : 'POSTOMAT_ID'}</label>
            <input
              type="text"
              value={postomatId}
              onChange={e => setPostomatId(e.target.value)}
              placeholder={warehouse ? 'Например: 16310 или AB-1234 — можно оставить пустым' : 'Например: 12345'}
              autoComplete="off"
              autoFocus
            />
            {warehouse && (
              <div className="upl-location-hint">
                ID отчёта: <strong>{warehouseLocationId(postomatId, beforeAt)}</strong>
                {location && <> · <span className="upl-hint-warn">этот ID есть в базе — снимите флажок</span></>}
              </div>
            )}
            {!warehouse && postomatId.trim() && !feedLoading && (
              location ? (
                <div className="upl-location-hint upl-hint-ok">
                  <CheckCircle2 size={13} />
                  {location.city}{location.branch ? `, ${location.branch}` : ''} — {location.address}
                </div>
              ) : (
                <div className="upl-location-hint upl-hint-warn">
                  <AlertTriangle size={13} /> Постомат с таким ID не найден среди активных
                </div>
              )
            )}
            {feedLoading && <div className="upl-location-hint">Загрузка списка постоматов...</div>}
            {feedError && <div className="upl-location-hint upl-hint-warn"><AlertTriangle size={13} /> {feedError}</div>}
            <label className="upl-location-hint" style={{ cursor: 'pointer', marginTop: 8 }}>
              <input
                type="checkbox"
                checked={warehouse}
                onChange={e => toggleWarehouse(e.target.checked)}
                style={{ width: 'auto', marginRight: 6 }}
              />
              Постомата нет в базе (например, на складе) — только инцидент
            </label>
          </div>

          {warehouse && (
            <>
              <div className="upl-row">
                <div className="upl-field">
                  <label>Филиал</label>
                  <select value={whBranch} onChange={e => setWhBranch(e.target.value)}>
                    <option value="">— выберите —</option>
                    {branches.map(b => <option key={b} value={b}>{b}</option>)}
                  </select>
                </div>
                <div className="upl-field">
                  <label>Город (если отличается)</label>
                  <input type="text" value={whCity} onChange={e => setWhCity(e.target.value)} placeholder="По умолчанию — филиал" autoComplete="off" />
                </div>
              </div>
              <div className="upl-field">
                <label>Адрес склада</label>
                <input type="text" value={whAddress} onChange={e => setWhAddress(e.target.value)} placeholder="Например: склад Kaspi, ул. Суюнбая, 263" autoComplete="off" />
              </div>
              <div className="upl-field">
                <label>Описание постомата (модель, примета)</label>
                <input type="text" value={whNote} onChange={e => setWhNote(e.target.value)} placeholder="Например: ENGY 3, разбит экран" autoComplete="off" />
              </div>
            </>
          )}

          <div className="upl-row">
            <div className="upl-field">
              <label>Дата и время «До»</label>
              <input
                type="datetime-local"
                value={beforeAt}
                onChange={e => setBeforeAt(e.target.value)}
              />
            </div>
            <div className="upl-field upl-field--narrow">
              <label>Разница во времени, мин</label>
              <input
                type="number"
                min={0}
                value={offsetMin}
                onChange={e => setOffsetMin(e.target.value)}
              />
              <div className="upl-offset-presets">
                {OFFSET_PRESETS.map(p => (
                  <button
                    key={p}
                    type="button"
                    className={`upl-offset-chip ${Number(offsetMin) === p ? 'active' : ''}`}
                    onClick={() => setOffsetMin(p)}
                  >{p}</button>
                ))}
              </div>
            </div>
          </div>

          {afterAt && (
            <div className="upl-after-hint">
              Фото «После» получат штамп: <strong>{formatDate(afterAt.toISOString())}</strong>
            </div>
          )}

          <div className="upl-field">
            <label>Тип мойки</label>
            <select value={warehouse ? 'ИНЦИДЕНТ' : workType} onChange={e => setWorkType(e.target.value)} disabled={warehouse}>
              {WORK_TYPES.map(wt => <option key={wt} value={wt}>{wt}</option>)}
            </select>
          </div>

          <div className="upl-row">
            <div className="upl-photos-field">
              <label>Фото «До» <span className="upl-count">{beforeFiles.length}</span></label>
              <label className={`upl-drop ${unzippingBefore ? 'upl-drop--busy' : ''}`}>
                {unzippingBefore ? <Loader2 size={18} className="spin" /> : <ImagePlus size={18} />}
                <span>{unzippingBefore ? 'Распаковка архива...' : 'Фото или ZIP-архив'}</span>
                <input
                  type="file"
                  accept="image/*,.zip,application/zip,application/x-zip-compressed"
                  multiple
                  disabled={unzippingBefore}
                  onChange={addFiles(setBeforeFiles, setUnzippingBefore)}
                  hidden
                />
              </label>
              {beforeFiles.length > 0 && (
                <div className="upl-file-list">
                  {beforeFiles.map((f, i) => (
                    <span key={i} className="upl-file-chip">
                      {f.name}
                      <button type="button" onClick={() => removeFile(setBeforeFiles, i)}><X size={11} /></button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="upl-photos-field">
              <label>Фото «После» <span className="upl-count">{afterFiles.length}</span></label>
              <label className={`upl-drop ${unzippingAfter ? 'upl-drop--busy' : ''}`}>
                {unzippingAfter ? <Loader2 size={18} className="spin" /> : <ImagePlus size={18} />}
                <span>{unzippingAfter ? 'Распаковка архива...' : 'Фото или ZIP-архив'}</span>
                <input
                  type="file"
                  accept="image/*,.zip,application/zip,application/x-zip-compressed"
                  multiple
                  disabled={unzippingAfter}
                  onChange={addFiles(setAfterFiles, setUnzippingAfter)}
                  hidden
                />
              </label>
              {afterFiles.length > 0 && (
                <div className="upl-file-list">
                  {afterFiles.map((f, i) => (
                    <span key={i} className="upl-file-chip">
                      {f.name}
                      <button type="button" onClick={() => removeFile(setAfterFiles, i)}><X size={11} /></button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {error && <div className="upl-error"><AlertTriangle size={13} /> {error}</div>}

          <div className="upl-actions">
            <button type="button" className="upl-btn-cancel" onClick={onClose}>Отмена</button>
            <button type="submit" className="upl-btn-submit" disabled={!canSubmit}>
              {submitting ? <><Loader2 size={15} className="spin" /> Загрузка...</> : <><UploadCloud size={15} /> Загрузить отчёт</>}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default function PstReports() {
  const { user } = useStore()
  const isAdmin = user?.role === 'admin'
  const canAddPhotos = canAddReviewerPhotos(user)
  const isAuditor = ['auditor', 'kaspi'].includes(user?.role)
  const [rows, setRows]           = useState([])
  const [loading, setLoading]     = useState(true)
  const [error, setError]         = useState('')
  const [stats, setStats]         = useState(null)
  const [cities, setCities]       = useState([])
  const [pagination, setPagination] = useState({ page: 1, pages: 1, total: 0, limit: 50 })

  const [partners, setPartners]   = useState([])
  const [search, setSearch]       = useState('')
  const [city, setCity]           = useState('')
  const [installPlace, setInstallPlace] = useState('')
  const [locationZone, setLocationZone] = useState('')
  const [partnerFilter, setPartnerFilter] = useState('')
  const [workTypeFilter, setWorkTypeFilter] = useState('')
  const [dateFrom, setDateFrom]   = useState('')
  const [dateTo, setDateTo]       = useState('')
  const [sortBy, setSortBy]       = useState('submitted_at')
  const [sortDir, setSortDir]     = useState('desc')
  const [page, setPage]           = useState(1)

  const [activeReport, setActiveReport] = useState(null)
  const [loadingDetail, setLoadingDetail] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [downloadingPhotos, setDownloadingPhotos] = useState(false)
  const [downloadProgress, setDownloadProgress] = useState('')
  const [zipLoadingId, setZipLoadingId] = useState(null)
  const [syncingId, setSyncingId] = useState(null)
  const [uploadOpen, setUploadOpen] = useState(false)
  const searchTimer = useRef(null)

  const fetchReports = useCallback(async (params = {}) => {
    setLoading(true)
    setError('')
    try {
      const q = new URLSearchParams({
        page: params.page ?? page,
        limit: 50,
        sortBy: params.sortBy ?? sortBy,
        sortDir: params.sortDir ?? sortDir,
        ...(params.search ?? search ? { search: params.search ?? search } : {}),
        ...(params.city ?? city ? { city: params.city ?? city } : {}),
        ...((params.installPlace ?? installPlace) ? { install_place: params.installPlace ?? installPlace } : {}),
        ...((params.locationZone ?? locationZone) ? { location_zone: params.locationZone ?? locationZone } : {}),
        ...((params.partnerFilter ?? partnerFilter) ? { partner_id: params.partnerFilter ?? partnerFilter } : {}),
        ...((params.workTypeFilter ?? workTypeFilter) ? { work_type: params.workTypeFilter ?? workTypeFilter } : {}),
        ...(params.dateFrom ?? dateFrom ? { dateFrom: params.dateFrom ?? dateFrom } : {}),
        ...(params.dateTo ?? dateTo ? { dateTo: params.dateTo ?? dateTo } : {}),
      })
      const res = await api.get(`/pst?${q}`)
      setRows(res.data.reports)
      setPagination(res.data.pagination)
    } catch (e) {
      setError('Не удалось загрузить данные')
    } finally {
      setLoading(false)
    }
  }, [page, sortBy, sortDir, search, city, installPlace, locationZone, partnerFilter, workTypeFilter, dateFrom, dateTo])

  const fetchStats = async () => {
    try {
      const res = await api.get('/pst/stats')
      setStats(res.data)
    } catch {}
  }

  const fetchCities = async () => {
    try {
      const res = await api.get('/pst/cities')
      setCities(res.data.cities)
    } catch {}
  }

  useEffect(() => {
    fetchStats()
    fetchCities()
    api.get('/users').then(r => setPartners((r.data.users || []).filter(u => u.role === 'partner'))).catch(() => {})
  }, [])

  useEffect(() => {
    fetchReports()
  }, [page, sortBy, sortDir, city, installPlace, locationZone, partnerFilter, workTypeFilter, dateFrom, dateTo])

  const handleSearch = (val) => {
    setSearch(val)
    clearTimeout(searchTimer.current)
    searchTimer.current = setTimeout(() => {
      setPage(1)
      fetchReports({ search: val, page: 1 })
    }, 400)
  }

  const handleSort = (col) => {
    if (!col.sortable) return
    if (sortBy === col.key) {
      const next = sortDir === 'desc' ? 'asc' : 'desc'
      setSortDir(next)
      fetchReports({ sortDir: next })
    } else {
      setSortBy(col.key)
      setSortDir('desc')
      fetchReports({ sortBy: col.key, sortDir: 'desc' })
    }
  }

  const openDetail = async (row) => {
    setLoadingDetail(true)
    try {
      const res = await api.get(`/pst/${row.id}`)
      setActiveReport(res.data)
    } catch {
      setActiveReport({ ...row, before_photos: [], after_photos: [], drive_photos: [] })
    } finally {
      setLoadingDetail(false)
    }
  }

  const handlePageChange = (p) => {
    setPage(p)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const exportToExcel = async () => {
    setExporting(true)
    try {
      const q = new URLSearchParams({
        page: 1, limit: 10000,
        sortBy, sortDir,
        ...(search ? { search } : {}),
        ...(city ? { city } : {}),
        ...(dateFrom ? { dateFrom } : {}),
        ...(dateTo ? { dateTo } : {}),
      })
      const res = await api.get(`/pst?${q}`)
      const data = res.data.reports.map(r => ({
        '#': r.id,
        'Дата/Время': formatDate(r.submitted_at),
        'ID точки': r.location_id,
        'Город': r.city || '',
        'Тип': r.install_place || '',
        'Тип работы': r.work_type || 'ПОЛНАЯ МОЙКА',
        'Название': r.title || '',
        'Адрес': r.address || '',
        'Ячеек': r.cells_count || '',
        'Дистанция (м)': r.distance_meters ?? '',
        'Фото До': r.before_count,
        'Фото После': r.after_count,
      }))
      const ws = XLSX.utils.json_to_sheet(data)
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'Отчёты PST')
      const date = new Date().toISOString().slice(0, 10)
      XLSX.writeFile(wb, `pst-reports-${date}.xlsx`)
    } catch { } finally {
      setExporting(false)
    }
  }

  const downloadPhotos = async () => {
    setDownloadingPhotos(true)
    setDownloadProgress('Загрузка списка...')
    try {
      const q = new URLSearchParams({
        page: 1, limit: 10000, sortBy, sortDir,
        ...(search ? { search } : {}),
        ...(city ? { city } : {}),
        ...(dateFrom ? { dateFrom } : {}),
        ...(dateTo ? { dateTo } : {}),
      })
      const res = await api.get(`/pst?${q}`)
      const reports = res.data.reports
      const zip = new JSZip()
      let total = 0
      let done = 0
      reports.forEach(r => {
        total += (r.before_count || 0) + (r.after_count || 0)
      })
      if (total === 0) { alert('Нет фото в выбранных отчётах'); return }

      for (const report of reports) {
        const detail = await api.get(`/pst/${report.id}`)
        const d = detail.data.report
        const dt = new Date(d.submitted_at)
        const dateStr = `${String(dt.getDate()).padStart(2,'0')}.${String(dt.getMonth()+1).padStart(2,'0')}.${dt.getFullYear()}`
        const timeStr = `${String(dt.getHours()).padStart(2,'0')}-${String(dt.getMinutes()).padStart(2,'0')}`
        const city = d.location_data?.city || d.city || ''
        const locName = (d.location_data?.title || d.location_data?.address || d.address || 'unknown').slice(0, 30)
        const locId = `ID${d.location_id || ''}`
        const safe = s => String(s).replace(/[\/\\:*?"<>|]/g, '').trim()
        const folder = `${dateStr} ${timeStr} ${safe(city)} ${safe(locId)} ${safe(locName)}`

        const fetchPhoto = async (url, name) => {
          try {
            const r = await fetch(url)
            const blob = await r.blob()
            zip.file(`${folder}/${name}`, blob)
          } catch {}
          done++
          setDownloadProgress(`${done} / ${total} фото`)
        }

        const beforePhotos = d.before_photos || []
        const afterPhotos = d.after_photos || []
        await Promise.all([
          ...beforePhotos.map((url, i) => fetchPhoto(url.startsWith('http') ? url : `https://opu.ic-group.kz${url}`, `до_${i+1}.jpg`)),
          ...afterPhotos.map((url, i) => fetchPhoto(url.startsWith('http') ? url : `https://opu.ic-group.kz${url}`, `после_${i+1}.jpg`)),
        ])
      }
      setDownloadProgress('Упаковка архива...')
      const blob = await zip.generateAsync({ type: 'blob' })
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `pst-photos-${new Date().toISOString().slice(0,10)}.zip`
      a.click()
      URL.revokeObjectURL(a.href)
    } catch (e) {
      alert('Ошибка при скачивании: ' + e.message)
    } finally {
      setDownloadingPhotos(false)
      setDownloadProgress('')
    }
  }

  const resyncReport = async (id) => {
    setSyncingId(id)
    try {
      await api.post(`/pst/${id}/resync`)
      await fetchReports({ search, city, dateFrom, dateTo, page, sortBy, sortDir })
    } catch { alert('Ошибка синхронизации') }
    finally { setSyncingId(null) }
  }

  const resetFilters = () => {
    setSearch(''); setCity(''); setInstallPlace(''); setLocationZone(''); setPartnerFilter(''); setWorkTypeFilter(''); setDateFrom(''); setDateTo('')
    setPage(1)
    fetchReports({ search: '', city: '', installPlace: '', locationZone: '', partnerFilter: '', workTypeFilter: '', dateFrom: '', dateTo: '', page: 1 })
  }

  const hasFilters = search || city || installPlace || locationZone || partnerFilter || workTypeFilter || dateFrom || dateTo

  return (
    <div className="pst-page">
      {/* Stats */}
      {stats && (
        <div className="pst-stats">
          {[
            { label: 'Всего уборок', val: stats.total },
            { label: 'За сегодня',   val: stats.today },
            { label: 'За 7 дней',    val: stats.week },
            { label: 'Локаций',      val: stats.unique_locations },
            { label: 'Городов',      val: stats.unique_cities },
          ].map(({ label, val }) => (
            <div key={label} className="pst-stat-card">
              <div className="pst-stat-val">{val}</div>
              <div className="pst-stat-label">{label}</div>
            </div>
          ))}
        </div>
      )}

      {/* Toolbar */}
      <div className="pst-toolbar">
        <div className="toolbar-search">
          <Search size={15} className="toolbar-search-icon" />
          <input
            type="text"
            placeholder="Поиск по адресу, названию, ID..."
            value={search}
            onChange={e => handleSearch(e.target.value)}
          />
          {search && <button className="toolbar-clear" onClick={() => handleSearch('')}><X size={14} /></button>}
        </div>

        <div className="toolbar-filters">
          <div className="filter-group">
            <Building2 size={14} />
            <select value={city} onChange={e => { setCity(e.target.value); setPage(1) }}>
              <option value="">Все города</option>
              {cities.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>

          <div className="filter-group">
            <select value={locationZone} onChange={e => { setLocationZone(e.target.value); setPage(1) }}>
              <option value="">Г/П</option>
              <option value="город">Город</option>
              <option value="пригород">Пригород</option>
            </select>
          </div>

          <div className="filter-group">
            <select value={installPlace} onChange={e => { setInstallPlace(e.target.value); setPage(1) }}>
              <option value="">Все типы</option>
              <option value="Комнатный">Комнатный</option>
              <option value="Уличный">Уличный</option>
            </select>
          </div>

          {partners.length > 0 && (
            <div className="filter-group">
              <select value={partnerFilter} onChange={e => { setPartnerFilter(e.target.value); setPage(1) }}>
                <option value="">Все партнёры</option>
                {partners.map(p => <option key={p.id} value={p.id}>{p.full_name}</option>)}
              </select>
            </div>
          )}

          <div className="filter-daterange">
            <DatePicker value={dateFrom} onChange={v => { setDateFrom(v); setPage(1) }} placeholder="Дата от" />
            <span className="filter-daterange-sep">—</span>
            <DatePicker value={dateTo} onChange={v => { setDateTo(v); setPage(1) }} placeholder="Дата до" />
          </div>

          {hasFilters && (
            <button className="btn-reset" onClick={resetFilters}>
              <X size={13} /> Сброс
            </button>
          )}

          <button className="btn-refresh" onClick={() => fetchReports()} title="Обновить">
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
          </button>

          <button className="btn-excel" onClick={exportToExcel} disabled={exporting} title="Выгрузить в Excel">
            <Download size={14} />
            {exporting ? 'Выгрузка...' : 'Excel'}
          </button>

          {isAdmin && (
            <button className="btn-upload-report" onClick={() => setUploadOpen(true)} title="Загрузить отчёт вручную">
              <UploadCloud size={14} />
              Загрузить отчёт
            </button>
          )}

          <div className="filter-group">
            <select value={workTypeFilter} onChange={e => { setWorkTypeFilter(e.target.value); setPage(1) }}>
              <option value="">Все типы мойки</option>
              <option value="ПОЛНАЯ МОЙКА">Полная мойка</option>
              <option value="НАРУЖНЯЯ МОЙКА">Наружняя мойка</option>
              <option value="ИНЦИДЕНТ">Инцидент</option>
            </select>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="pst-table-wrap">
        {error && <div className="pst-error">{error}</div>}

        <table className="pst-table">
          <thead>
            <tr>
              {COLUMNS.map(col => (
                <th
                  key={col.key}
                  style={{ minWidth: col.width }}
                  className={col.sortable ? 'sortable' : ''}
                  onClick={() => handleSort(col)}
                >
                  <span>{col.label}</span>
                  <SortIcon col={col} sortBy={sortBy} sortDir={sortDir} />
                </th>
              ))}
              <th style={{ minWidth: 50 }}></th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={COLUMNS.length + 1} className="table-loading">
                <RefreshCw size={18} className="spin" /> Загрузка...
              </td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={COLUMNS.length + 1} className="table-empty">
                {hasFilters ? 'Ничего не найдено' : 'Нет данных'}
              </td></tr>
            ) : rows.map((row, i) => (
              <tr key={row.id} className={i % 2 === 0 ? 'even' : 'odd'}>
                <td className="cell-num">{row.id}</td>
                <td className="cell-id">
                  <span className="chip-id">{row.location_id}</span>
                </td>
                <td className="cell-date">{formatDate(row.submitted_at)}</td>
                <td>{row.city || '—'}</td>
                <td className="cell-branch" title={row.branch}>{row.branch || '—'}</td>
                <td className="cell-address" title={row.address}>{row.address || '—'}</td>
                <td>
                  {row.install_place
                    ? <span className={`chip-type ${row.install_place === 'Уличный' ? 'outdoor' : 'indoor'}`}>{row.install_place}</span>
                    : '—'}
                </td>
                <td className="cell-num">{row.distance_meters != null ? `${row.distance_meters}` : '—'}</td>
                <td className="cell-photo">
                  <span className={`photo-badge ${row.before_count > 0 ? 'has-photos' : ''}`}>{row.before_count}</span>
                </td>
                <td className="cell-photo">
                  <span className={`photo-badge ${row.after_count > 0 ? 'has-photos' : ''}`}>{row.after_count}</span>
                </td>
                <td className="cell-photo">
                  <span className={`photo-badge ${row.drive_count > 0 ? 'has-photos drive-badge' : ''}`}>{row.drive_count > 0 ? row.drive_count : '—'}</span>
                </td>
                <td>
                  {isAdmin ? (
                    <WorkTypeCell
                      row={row}
                      onUpdate={(id, wt) => setRows(prev => prev.map(r => r.id === id ? { ...r, work_type: wt } : r))}
                    />
                  ) : (
                    <span style={{ fontSize: '0.7rem', fontWeight: 700, textTransform: 'uppercase', color: WT_COLOR[row.work_type] || '#5a8a1f' }}>
                      {row.work_type || 'ПОЛНАЯ МОЙКА'}
                    </span>
                  )}
                </td>
                <td>
                  <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                    <button className="btn-view" onClick={() => openDetail(row)} disabled={loadingDetail} title="Просмотр фото">
                      <Eye size={14} />
                    </button>
                    {(row.before_count > 0 || row.after_count > 0) && (
                      <button
                        className="btn-zip-row"
                        disabled={zipLoadingId === row.id}
                        title="Скачать ZIP"
                        onClick={async () => {
                          setZipLoadingId(row.id)
                          try { await downloadReportZip(row.id) } catch { alert('Ошибка ZIP') }
                          finally { setZipLoadingId(null) }
                        }}
                      >
                        {zipLoadingId === row.id ? <RefreshCw size={12} className="spin" /> : <Download size={12} />}
                      </button>
                    )}
                    {!isAuditor && (
                      <button
                        className="btn-sync-row"
                        disabled={syncingId === row.id}
                        title="Синхронизировать с Google Sheets"
                        onClick={() => resyncReport(row.id)}
                      >
                        <RefreshCw size={12} className={syncingId === row.id ? 'spin' : ''} />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {pagination.pages > 1 && (
        <div className="pst-pagination">
          <span className="pg-info">
            {((pagination.page - 1) * pagination.limit) + 1}–{Math.min(pagination.page * pagination.limit, pagination.total)} из {pagination.total}
          </span>
          <div className="pg-controls">
            <button disabled={page <= 1} onClick={() => handlePageChange(page - 1)}>
              <ArrowLeft size={15} />
            </button>
            {Array.from({ length: Math.min(7, pagination.pages) }, (_, i) => {
              const p = pagination.pages <= 7 ? i + 1
                : page <= 4 ? i + 1
                : page >= pagination.pages - 3 ? pagination.pages - 6 + i
                : page - 3 + i
              return (
                <button
                  key={p}
                  className={p === page ? 'active' : ''}
                  onClick={() => handlePageChange(p)}
                >
                  {p}
                </button>
              )
            })}
            <button disabled={page >= pagination.pages} onClick={() => handlePageChange(page + 1)}>
              <ArrowRight size={15} />
            </button>
          </div>
        </div>
      )}

      {activeReport && (
        <PhotoModal
          report={activeReport}
          isAdmin={isAdmin}
          canAddPhotos={canAddPhotos}
          onReportUpdate={(updated) => {
            setActiveReport(updated)
            setRows(prev => prev.map(r => r.id === updated.id ? {
              ...r,
              before_count: countVisiblePhotos(updated.before_photos, isAdmin),
              after_count: countVisiblePhotos(updated.after_photos, isAdmin),
              drive_count: countVisiblePhotos(updated.drive_photos, isAdmin),
            } : r))
          }}
          onClose={() => setActiveReport(null)}
        />
      )}

      {uploadOpen && (
        <UploadReportModal
          onClose={() => setUploadOpen(false)}
          onUploaded={() => { fetchReports(); fetchStats() }}
        />
      )}
    </div>
  )
}
