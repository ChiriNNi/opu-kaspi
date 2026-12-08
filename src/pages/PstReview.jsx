import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertCircle, Building2, CalendarClock, CheckCircle2, Download, Eye, Image,
  ImagePlus, MapPin, RefreshCw, Search, X
} from 'lucide-react'
import * as XLSX from 'xlsx'
import api from '../api'
import DatePicker from '../components/DatePicker'
import AddReportPhotosPanel from '../components/AddReportPhotosPanel'
import { canAddReviewerPhotos, countVisiblePhotos } from '../utils/pstPhotos'
import { useStore } from '../store'
import './PstReports.css'
import './PstReview.css'

const REVIEW_PERIODS = [
  { key: 'december-2026', label: 'Декабрь 2026', file: '/pst-review-list-december.json', dateFrom: '2026-12-01', dateTo: '2026-12-31', rowsSource: 'plan', dynamicIncidents: true, planSheet: 'exterior' },
  { key: 'november-2026', label: 'Ноябрь 2026', file: '/pst-review-list-november.json', dateFrom: '2026-11-01', dateTo: '2026-11-30', rowsSource: 'plan', dynamicIncidents: true, planSheet: 'exterior' },
  { key: 'october-2026', label: 'Октябрь 2026', file: '/pst-review-list-october.json', dateFrom: '2026-10-01', dateTo: '2026-10-31', rowsSource: 'plan', dynamicIncidents: true },
  { key: 'september-2026', label: 'Сентябрь 2026', file: '/pst-review-list-september.json', dateFrom: '2026-09-01', dateTo: '2026-09-30', rowsSource: 'plan', dynamicIncidents: true },
  { key: 'august-2026', label: 'Август 2026', file: '/pst-review-list.json', dateFrom: '2026-08-01', dateTo: '2026-08-31', rowsSource: 'excel', dynamicIncidents: true },
  { key: 'july-2026', label: 'Июль 2026', file: '/pst-review-list-july.json', dateFrom: '2026-07-01', dateTo: '2026-07-31', rowsSource: 'excel' },
]

const isoDateAlmaty = (value) => {
  if (!value) return ''
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Almaty',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(value))
  const get = type => parts.find(p => p.type === type)?.value || ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

const formatDate = (value) => {
  if (!value) return '—'
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split('-')
    return `${day}.${month}.${year}`
  }
  return new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value))
}

// Один ключ постомата для всех сопоставлений (как на дашборде).
const reportPostomatId = (report) => String(report.location_id || report.postomat_id || report.location_data?.id || '').trim()

const reportToSourceRow = (report) => {
  const loc = report.location_data || {}
  return {
    report_id: report.id,
    postomat_id: String(report.location_id || loc.id || ''),
    city: loc.city || report.city || '',
    branch: loc.branch || report.branch || '',
    address: loc.address || report.address || '',
    install_place: loc.installPlace || report.install_place || '',
    point_type: loc.category || report.category || '',
    lat: loc.lat ?? null,
    lng: loc.lng ?? null,
    last_cleaned_date: isoDateAlmaty(report.submitted_at),
    submitted_at: report.submitted_at,
    curator: report.cleaner_name || '',
    location_type: '',
    excel_washed: true,
    show_static: true,
  }
}

const reportTimestamp = (report) => new Date(report?.submitted_at || 0).getTime()

const combineReports = (reports) => {
  const sorted = [...(reports || [])].filter(Boolean).sort((a, b) => reportTimestamp(b) - reportTimestamp(a))
  const main = sorted[0] || null
  if (!main) return null
  const attachReportId = (report, photos) => (photos || []).map(photo => ({ ...photo, _reportId: report.id }))
  return {
    ...main,
    report_ids: sorted.map(report => report.id),
    before_count: sorted.reduce((sum, report) => sum + (report.before_count || 0), 0),
    after_count: sorted.reduce((sum, report) => sum + (report.after_count || 0), 0),
    drive_count: sorted.reduce((sum, report) => sum + (report.drive_count || 0), 0),
    before_photos: sorted.flatMap(report => attachReportId(report, report.before_photos)),
    after_photos: sorted.flatMap(report => attachReportId(report, report.after_photos)),
    drive_photos: sorted.flatMap(report => attachReportId(report, report.drive_photos)),
  }
}

const photoUrl = (photo, mode = 'thumb') => {
  if (photo?.driveId) {
    const size = mode === 'thumb' ? 'w600' : 'w2400'
    return `https://drive.google.com/thumbnail?id=${photo.driveId}&sz=${size}`
  }
  if (photo?.path) {
    const rel = photo.path.replace('/home/icgroup/uploads/', '')
    return `/api/pst/img?p=${encodeURIComponent(rel)}`
  }
  return typeof photo === 'string' ? photo : photo?.dataUrl || null
}

function PhotoLightbox({ photos, index, label, onClose }) {
  const [current, setCurrent] = useState(index || 0)

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowLeft') setCurrent(v => (v - 1 + photos.length) % photos.length)
      if (e.key === 'ArrowRight') setCurrent(v => (v + 1) % photos.length)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, photos.length])

  if (!photos.length) return null

  const downloadCurrent = (e) => {
    e.stopPropagation()
    const photo = photos[current]
    if (!photo?.src) return
    const a = document.createElement('a')
    a.href = photo.src
    a.download = photo.name || `pst-photo-${current + 1}.jpg`
    a.target = '_blank'
    document.body.appendChild(a)
    a.click()
    a.remove()
  }

  return (
    <div className="pr-lightbox" onClick={(e) => { e.stopPropagation(); onClose() }}>
      <button type="button" className="pr-lightbox-download" onClick={downloadCurrent} title="Скачать фото"><Download size={20} /></button>
      <button type="button" className="pr-lightbox-close" onClick={(e) => { e.stopPropagation(); onClose() }}><X size={20} /></button>
      {photos.length > 1 && (
        <>
          <button type="button" className="pr-lightbox-nav prev" onClick={e => { e.stopPropagation(); setCurrent(v => (v - 1 + photos.length) % photos.length) }}>‹</button>
          <button type="button" className="pr-lightbox-nav next" onClick={e => { e.stopPropagation(); setCurrent(v => (v + 1) % photos.length) }}>›</button>
        </>
      )}
      <img className="pr-lightbox-img" src={photos[current].src} alt="" onClick={e => e.stopPropagation()} />
      <div className="pr-lightbox-count" onClick={e => e.stopPropagation()}>
        {current + 1} / {photos.length}{label ? ` · ${label}` : ''}
      </div>
    </div>
  )
}

function PhotoModal({ report, reportDetails = [], sourceRow, isAdmin, canAddPhotos, onReportUpdate, onPhotosAdded, onClose }) {
  const [tab, setTab] = useState('before')
  const [lightbox, setLightbox] = useState(null)
  const [savingPhoto, setSavingPhoto] = useState('')
  const [addingPhotos, setAddingPhotos] = useState(false)
  const [uploadNotice, setUploadNotice] = useState('')
  const beforeAll = report.before_photos || []
  const afterAll = report.after_photos || []
  const before = isAdmin ? beforeAll : beforeAll.filter(p => !p?.hidden)
  const after = isAdmin ? afterAll : afterAll.filter(p => !p?.hidden)
  const hiddenBeforeCount = beforeAll.filter(p => p?.hidden).length
  const hiddenAfterCount = afterAll.filter(p => p?.hidden).length
  const driveAll = report.drive_photos || []
  const reportPostomatId = String(sourceRow.postomat_id || report.location_id || report.location_data?.id || '')
  const isReportDrivePhoto = (photo) => !photo?.postomatId || String(photo.postomatId) === reportPostomatId
  const drive = (isAdmin ? driveAll : driveAll.filter(p => !p?.hidden)).filter(isReportDrivePhoto)
  const driveBefore = drive.filter(p => p.section === 'before')
  const driveAfter = drive.filter(p => p.section === 'after')
  const hiddenDriveCount = driveAll.filter(p => p?.hidden).length
  const photos = tab === 'before'
    ? [...before, ...driveBefore]
    : tab === 'after'
      ? [...after, ...driveAfter]
      : drive
  const loc = report.location_data || {}

  const reportOptions = useMemo(() => (
    reportDetails.length > 1
      ? reportDetails.map(r => ({
          id: r.id,
          label: `Отчёт #${r.id} · ${formatDate(r.submitted_at)}`,
          submittedAt: r.submitted_at,
        }))
      : null
  ), [reportDetails])

  const handlePhotosUploaded = (updatedSingleReport, added) => {
    onPhotosAdded?.(updatedSingleReport)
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
    const targetReportId = photo._reportId || report.id
    setSavingPhoto(photo.driveId)
    try {
      await api.patch(`/pst/${targetReportId}/drive-photo-visibility`, { driveId: photo.driveId, hidden })
      const updated = {
        ...report,
        drive_photos: (report.drive_photos || []).map(item => (
          item.driveId === photo.driveId ? { ...item, hidden } : item
        )),
      }
      onReportUpdate?.(updated)
    } finally {
      setSavingPhoto('')
    }
  }

  // Фото "до/после" живут в самом отчёте (pst_reports), поэтому скрытие здесь —
  // то же самое, что и на странице Отчёты: флаг ставится на запись, не на страницу.
  // В объединённом отчёте (report_ids) фото несут _reportId — правим нужный отчёт.
  const togglePhoto = async (photo, e) => {
    e.stopPropagation()
    if (!photo?.path || savingPhoto) return
    const hidden = !photo.hidden
    const section = (report.before_photos || []).some(x => x.path === photo.path) ? 'before' : 'after'
    const targetReportId = photo._reportId || report.id
    setSavingPhoto(photo.path)
    try {
      await api.patch(`/pst/${targetReportId}/photo-visibility`, { section, path: photo.path, hidden })
      const key = section === 'before' ? 'before_photos' : 'after_photos'
      onReportUpdate?.({
        ...report,
        [key]: (report[key] || []).map(item => (item.path === photo.path ? { ...item, hidden } : item)),
      })
    } finally {
      setSavingPhoto('')
    }
  }

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const lightboxPhotos = photos.map((p, index) => ({ src: photoUrl(p, 'full'), name: p?.name || p?.fileName || `pst-photo-${index + 1}.jpg` })).filter(p => p.src)

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card pr-modal" onClick={e => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <div className="modal-title">{sourceRow.address || loc.address || `POSTOMAT ${sourceRow.postomat_id}`}</div>
            <div className="modal-meta">
              <MapPin size={13} /> {sourceRow.city || loc.city || '—'} · дата из Excel: {formatDate(sourceRow.last_cleaned_date)}
            </div>
          </div>
          <button type="button" className="modal-close" onClick={onClose}><X size={20} /></button>
        </div>

        <div className="modal-info-row">
          {[
            ['POSTOMAT_ID', sourceRow.postomat_id],
            ['Тип мойки', report.work_type],
            ['Дата отчета', formatDate(report.submitted_at)],
            ['Отчет ID', report.report_ids?.length > 1 ? `${report.id} +${report.report_ids.length - 1}` : report.id],
            ['Филиал', sourceRow.branch || loc.branch],
          ].filter(([, value]) => value).map(([label, value]) => (
            <div key={label} className="modal-info-chip">
              <span className="chip-label">{label}</span>
              <span className="chip-val">{value}</span>
            </div>
          ))}
        </div>

        <div className="modal-tabs">
          <button type="button" className={`modal-tab ${tab === 'before' ? 'active' : ''}`} onClick={() => setTab('before')}>
            До уборки ({before.length + driveBefore.length})
            {isAdmin && hiddenBeforeCount > 0 ? ` · скрыто ${hiddenBeforeCount}` : ''}
          </button>
          <button type="button" className={`modal-tab ${tab === 'after' ? 'active' : ''}`} onClick={() => setTab('after')}>
            После уборки ({after.length + driveAfter.length})
            {isAdmin && hiddenAfterCount > 0 ? ` · скрыто ${hiddenAfterCount}` : ''}
          </button>
          {isAdmin && drive.length > 0 && (
            <button type="button" className={`modal-tab ${tab === 'drive' ? 'active' : ''}`} onClick={() => setTab('drive')}>
              Архив Drive ({drive.length})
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
            reportOptions={reportOptions}
            activeTab={tab}
            onUploaded={handlePhotosUploaded}
            onClose={() => setAddingPhotos(false)}
          />
        )}

        <div className="modal-photos">
          {photos.length === 0 ? (
            <div className="modal-empty">Нет фотографий для этой части отчета</div>
          ) : photos.map((photo, index) => (
            <button key={index} type="button" className="photo-thumb" onClick={() => setLightbox(index)}>
              <img src={photoUrl(photo, 'thumb')} alt={`фото ${index + 1}`} />
              {canAddPhotos && photo?.addedBy && (
                <span
                  className="photo-added-badge"
                  title={`Дополнил: ${photo.addedBy.name || 'проверяющий'}`}
                >
                  Доп.
                </span>
              )}
              <div className="photo-size">{photo?.driveId ? 'Drive' : photo?.sizeBytes ? `${Math.round(photo.sizeBytes / 1024)} КБ` : ''}</div>
              {isAdmin && (photo?.driveId || photo?.path) && (() => {
                const toggle = photo.driveId ? toggleDrivePhoto : togglePhoto
                const busyKey = photo.driveId || photo.path
                return (
                  <span
                    className={`photo-hide-toggle ${photo.hidden ? 'is-hidden' : ''}`}
                    role="button"
                    tabIndex={0}
                    onClick={(e) => toggle(photo, e)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') toggle(photo, e)
                    }}
                  >
                    {savingPhoto === busyKey ? '...' : photo.hidden ? 'Показать' : 'Скрыть'}
                  </span>
                )
              })()}
            </button>
          ))}
        </div>
      </div>
      {lightbox !== null && (
        <PhotoLightbox
          photos={lightboxPhotos}
          index={lightbox}
          label={tab === 'before' ? 'До уборки' : tab === 'after' ? 'После уборки' : 'Drive'}
          onClose={() => setLightbox(null)}
        />
      )}
    </div>
  )
}

export default function PstReview() {
  const { user } = useStore()
  const isAdmin = user?.role === 'admin'
  const canAddPhotos = canAddReviewerPhotos(user)
  const [period, setPeriod] = useState(REVIEW_PERIODS[0].key)
  const [book, setBook] = useState(null)
  const [activeTab, setActiveTab] = useState('full')
  const [reports, setReports] = useState([])
  const [loadingBook, setLoadingBook] = useState(true)
  const [loadingReports, setLoadingReports] = useState(false)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [city, setCity] = useState('')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [activePhoto, setActivePhoto] = useState(null)
  const [detailLoadingKey, setDetailLoadingKey] = useState('')

  const periodConfig = REVIEW_PERIODS.find(p => p.key === period) || REVIEW_PERIODS[0]
  const hideFullWash = book?.displayRules?.hideFullWash === true
  const visibleSheets = useMemo(() => (
    (book?.sheets || []).filter(s => !(hideFullWash && s.key === 'full'))
  ), [book, hideFullWash])
  const sheet = useMemo(() => visibleSheets.find(s => s.key === activeTab) || visibleSheets[0], [visibleSheets, activeTab])
  const isDynamicIncidentSheet = Boolean(periodConfig.dynamicIncidents) && sheet?.key === 'incident'
  // Постоматы, которые на этом листе показывать не нужно. Статическую строку
  // можно было бы просто убрать из реестра, но лист «Инциденты» собирается из
  // живых отчётов — удалять там нечего, поэтому исключения живут в самом файле
  // реестра (sheet.excludePostomats), а не в коде.
  const excludedIds = useMemo(
    () => new Set((sheet?.excludePostomats || []).map(String)),
    [sheet]
  )

  // Помытые вне плана месяца: отчёт есть, а постомата нет в строках реестра. Дашборд показывает
  // их отдельной цифрой («помыто вне плана»); здесь они должны быть в списке, иначе проверять их
  // фото негде. Одна строка на постомат; все его отчёты месяца склеиваются в ней (см. matchSourceRow).
  // Только для периодов с planSheet (сейчас ноябрь и декабрь 2026); сентябрь и октябрь закрыты, их не меняем.
  const outOfPlanRows = useMemo(() => {
    if (!periodConfig.planSheet || periodConfig.rowsSource !== 'plan' || isDynamicIncidentSheet || !sheet || sheet.key !== periodConfig.planSheet) return []
    const planIds = new Set((sheet.rows || []).map(r => String(r.postomat_id)))
    if (planIds.size === 0) return []   // нет плана — как на дашборде: вне плана не считаем
    const latest = new Map()
    reports.forEach(report => {
      const id = reportPostomatId(report)
      const day = isoDateAlmaty(report.submitted_at)
      if (!id || planIds.has(id) || day < periodConfig.dateFrom || day > periodConfig.dateTo) return
      const current = latest.get(id)
      if (!current || reportTimestamp(report) > reportTimestamp(current)) latest.set(id, report)
    })
    return Array.from(latest.values())
      .map(report => ({ ...reportToSourceRow(report), postomat_id: reportPostomatId(report), report_id: null, out_of_plan: true }))
      .sort((x, y) => new Date(x.submitted_at) - new Date(y.submitted_at))
  }, [periodConfig.rowsSource, periodConfig.planSheet, periodConfig.dateFrom, periodConfig.dateTo, isDynamicIncidentSheet, sheet, reports])

  const sourceRows = useMemo(() => {
    const rows = isDynamicIncidentSheet
      ? reports.map(reportToSourceRow).sort((a, b) => new Date(a.submitted_at) - new Date(b.submitted_at))
      : [...(sheet?.rows || []), ...outOfPlanRows]
    return excludedIds.size
      ? rows.filter(row => !excludedIds.has(String(row.postomat_id)))
      : rows
  }, [isDynamicIncidentSheet, reports, sheet, excludedIds, outOfPlanRows])

  const visibleSourceRows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return sourceRows.filter(row => {
      if (city && row.city !== city) return false
      if (dateFrom && row.last_cleaned_date < dateFrom) return false
      if (dateTo && row.last_cleaned_date > dateTo) return false
      if (!q) return true
      return [
        row.report_id, row.postomat_id, row.city, row.branch, row.address,
        row.install_place, row.curator, row.location_type,
      ].some(v => String(v || '').toLowerCase().includes(q))
    })
  }, [sourceRows, search, city, dateFrom, dateTo])

  const cities = useMemo(() => (
    Array.from(new Set(sourceRows.map(r => r.city).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'ru'))
  ), [sourceRows])

  const fetchBook = useCallback(async () => {
    setLoadingBook(true)
    setError('')
    setBook(null)
    setReports([])
    try {
      const res = await fetch(periodConfig.file, { cache: 'no-store' })
      if (!res.ok) throw new Error('review list not found')
      const data = await res.json()
      setBook(data)
      const shouldHideFull = data?.displayRules?.hideFullWash === true
      const firstSheet = (data.sheets || []).find(s => !(shouldHideFull && s.key === 'full')) || data.sheets?.[0]
      setActiveTab(firstSheet?.key || 'exterior')
      resetFilters()
    } catch {
      setError('Не удалось загрузить Excel-реестр PST на проверку')
      setBook(null)
    } finally {
      setLoadingBook(false)
    }
  }, [periodConfig.file])

  useEffect(() => { fetchBook() }, [fetchBook])

  const fetchReports = useCallback(async () => {
    if (!sheet) return
    setLoadingReports(true)
    setError('')
    setReports([])
    try {
      const loaded = []
      const workTypes = sheet.key === 'exterior'
        ? [sheet.workType, 'НАРУЖНЯЯ УБОРКА']
        : [sheet.workType]

      for (const workType of workTypes) {
        let page = 1
        let pages = 1
        do {
          const q = new URLSearchParams({
            page,
            limit: 200,
            sortBy: 'submitted_at',
            sortDir: 'desc',
            work_type: workType,
            dateFrom: periodConfig.dateFrom || sheet.reportDateFrom || '',
            dateTo: periodConfig.dateTo || sheet.reportDateTo || '',
          })
          if (!q.get('dateFrom')) q.delete('dateFrom')
          if (!q.get('dateTo')) q.delete('dateTo')
          const res = await api.get(`/pst?${q}`)
          loaded.push(...(res.data.reports || []))
          pages = res.data.pagination?.pages || 1
          page += 1
        } while (page <= pages)
      }

      setReports(Array.from(new Map(loaded.map(report => [report.id, report])).values()))
    } catch {
      setError('Не удалось загрузить отчеты для сопоставления фото')
      setReports([])
    } finally {
      setLoadingReports(false)
    }
  }, [periodConfig.dateFrom, periodConfig.dateTo, sheet])

  useEffect(() => { fetchReports() }, [fetchReports])

  const reportIndexes = useMemo(() => {
    const byId = new Map()
    const byExact = new Map()
    const byExactAll = new Map()
    const latestById = new Map()
    const allById = new Map()
    // Для периодов с planSheet берём отчёты только внутри месяца по Алматы, новые первыми:
    // у постомата все отчёты месяца склеиваются в одну строку (все фото вместе).
    const list = periodConfig.planSheet
      ? reports
        .filter(r => { const d = isoDateAlmaty(r.submitted_at); return d >= periodConfig.dateFrom && d <= periodConfig.dateTo })
        .sort((a, b) => reportTimestamp(b) - reportTimestamp(a))
      : reports
    reports.forEach(report => byId.set(Number(report.id), report))
    list.forEach(report => {
      const date = isoDateAlmaty(report.submitted_at)
      const exactKey = `${reportPostomatId(report)}|${date}`
      if (!byExact.has(exactKey)) byExact.set(exactKey, report)
      const exactReports = byExactAll.get(exactKey) || []
      exactReports.push(report)
      byExactAll.set(exactKey, exactReports)
      const idKey = reportPostomatId(report)
      if (!latestById.has(idKey)) latestById.set(idKey, report)
      const all = allById.get(idKey) || []
      all.push(report)
      allById.set(idKey, all)
    })
    return { byId, byExact, byExactAll, latestById, allById }
  }, [reports, periodConfig.planSheet, periodConfig.dateFrom, periodConfig.dateTo])

  const matchSourceRow = useCallback((row) => {
    const byReportId = row.report_id ? reportIndexes.byId.get(Number(row.report_id)) : null
    if (row.report_id) {
      return {
        source: row,
        report: byReportId || null,
        reports: byReportId ? [byReportId] : [],
        matchMode: byReportId ? 'exact' : 'missing',
      }
    }
    const exact = reportIndexes.byExact.get(`${String(row.postomat_id)}|${row.last_cleaned_date}`)
    const exactReports = reportIndexes.byExactAll.get(`${String(row.postomat_id)}|${row.last_cleaned_date}`) || []
    const latest = reportIndexes.latestById.get(String(row.postomat_id))
    const allReports = periodConfig.planSheet ? (reportIndexes.allById.get(String(row.postomat_id)) || []) : []
    // У строки может не быть плановой даты вовсе (октябрь: в файле плана дат нет,
    // считаем по факту). Тогда отчёт месяца — единственно возможный ответ, а не
    // «запасной путь»: подсвечивать такую строку оранжевым не за что, сверять
    // дату не с чем.
    const noPlannedDate = !row.last_cleaned_date
    return {
      source: row,
      report: periodConfig.planSheet ? (allReports.length ? combineReports(allReports) : null) : byReportId || exact || latest || null,
      reports: periodConfig.planSheet
        ? allReports
        : exactReports.length ? exactReports : latest ? [latest] : [],
      matchMode: byReportId || exact || (noPlannedDate && latest)
        ? 'exact'
        : latest ? 'latest' : 'missing',
    }
  }, [reportIndexes, periodConfig.planSheet])

  // На "Инциденты" источник строк — live-отчёты (см. isDynamicIncidentSheet), каждый
  // со своим report_id и датой; один и тот же постомат может иметь несколько отдельных
  // инцидентов в разные дни. В отличие от наружной уборки (где несколько фото-пачек за
  // ОДИН день — это одна и та же уборка, и их разумно объединять с суммой фото),
  // здесь разные даты — это разные события, дублировать строки не нужно: оставляем
  // только последний инцидент по постомату.
  const isIncidentSheet = sheet?.key === 'incident'
  // У сентября строки берутся из плана на месяц, а не из Excel бухгалтерии —
  // подписи колонок и карточек должны это отражать.
  const fromPlan = periodConfig.rowsSource === 'plan'

  const dedupeReviewEntries = useCallback((entries) => {
    const grouped = new Map()
    entries.forEach(entry => {
      const row = entry.source
      const key = [
        row.postomat_id || '',
        isIncidentSheet ? '' : (row.last_cleaned_date || ''),
        row.install_place || '',
        row.location_type || '',
        sheet?.key || '',
      ].join('|')
      const current = grouped.get(key)
      if (!current) {
        grouped.set(key, {
          ...entry,
          reports: [...(entry.reports || [])],
        })
        return
      }
      const reports = new Map((current.reports || []).map(report => [report.id, report]))
      ;(entry.reports || []).forEach(report => reports.set(report.id, report))
      const mergedReports = Array.from(reports.values()).sort((a, b) => reportTimestamp(b) - reportTimestamp(a))
      grouped.set(key, {
        ...current,
        report: combineReports(mergedReports),
        reports: mergedReports,
        matchMode: current.matchMode === 'exact' || entry.matchMode === 'exact'
          ? 'exact'
          : current.matchMode === 'latest' || entry.matchMode === 'latest'
            ? 'latest'
            : 'missing',
      })
    })
    return Array.from(grouped.values()).map(entry => {
      if (isIncidentSheet && (entry.reports || []).length > 1) {
        // Разные даты инцидентов на одном постомате — не суммируем фото между ними,
        // показываем только последний (и подтягиваем адрес/дату из него же).
        const latest = [...entry.reports].sort((a, b) => reportTimestamp(b) - reportTimestamp(a))[0]
        return { ...entry, source: reportToSourceRow(latest), reports: [latest], report: latest }
      }
      if ((entry.reports || []).length <= 1) return entry
      return {
        ...entry,
        report: combineReports(entry.reports),
      }
    })
  }, [sheet?.key, isIncidentSheet])

  // В списке только строки с отчётом: появился отчёт — постомат помыт — строка
  // добавилась. Ничего не скрывается «про запас», поэтому и счётчики ниже
  // описывают ровно то, что видно на экране, а «Нет отчета» всегда 0.
  const reviewRows = useMemo(() => (
    dedupeReviewEntries(
      visibleSourceRows
        .map(matchSourceRow)
        .filter(entry => Boolean(entry.report))
    )
  ), [visibleSourceRows, matchSourceRow, dedupeReviewEntries])

  const truthExportRows = reviewRows

  const stats = useMemo(() => {
    const matched = reviewRows.filter(r => r.report).length
    const withPhotos = reviewRows.filter(r => r.report && ((r.report.before_count || 0) + (r.report.after_count || 0) + (r.report.drive_count || 0)) > 0).length
    return {
      total: reviewRows.length,
      matched,
      withPhotos,
      missing: reviewRows.length - matched,
      outOfPlan: reviewRows.filter(r => r.source.out_of_plan).length,
    }
  }, [reviewRows])

  const openPhotos = async (entry) => {
    if (!entry.report) return
    const reportList = entry.reports?.length ? entry.reports : [entry.report]
    const key = `${entry.source.postomat_id}-${reportList.map(report => report.id).join('-')}`
    setDetailLoadingKey(key)
    try {
      const details = await Promise.all(reportList.map(async (report) => {
        try {
          const res = await api.get(`/pst/${report.id}`)
          return res.data.report || res.data
        } catch {
          return { ...report, before_photos: [], after_photos: [], drive_photos: [] }
        }
      }))
      setActivePhoto({ report: combineReports(details), details, sourceRow: entry.source })
    } catch {
      const fallback = { ...entry.report, before_photos: [], after_photos: [], drive_photos: [] }
      setActivePhoto({ report: fallback, details: [fallback], sourceRow: entry.source })
    } finally {
      setDetailLoadingKey('')
    }
  }

  const handlePhotosAdded = useCallback((updatedSingleReport) => {
    if (!updatedSingleReport?.id) return
    setActivePhoto(prev => {
      if (!prev) return prev
      const baseDetails = prev.details?.length ? prev.details : [prev.report]
      const nextDetails = baseDetails.map(item => (
        Number(item.id) === Number(updatedSingleReport.id) ? updatedSingleReport : item
      ))
      return { ...prev, details: nextDetails, report: combineReports(nextDetails) }
    })
    setReports(prev => prev.map(r => (
      Number(r.id) === Number(updatedSingleReport.id)
        ? {
            ...r,
            before_count: countVisiblePhotos(updatedSingleReport.before_photos, isAdmin),
            after_count: countVisiblePhotos(updatedSingleReport.after_photos, isAdmin),
            drive_count: countVisiblePhotos(updatedSingleReport.drive_photos, isAdmin),
          }
        : r
    )))
  }, [isAdmin])

  const resetFilters = () => {
    setSearch('')
    setCity('')
    setDateFrom('')
    setDateTo('')
  }

  const exportTruthRows = () => {
    const rows = truthExportRows.map((entry) => {
      const { source: row, report, matchMode } = entry
      const combinedReport = combineReports(entry.reports?.length ? entry.reports : [report]) || report
      const before = combinedReport?.before_count || 0
      const after = combinedReport?.after_count || 0
      const drive = combinedReport?.drive_count || 0
      return {
        'POSTOMAT_ID': row.postomat_id || '',
        'Город': row.city || '',
        'Филиал': row.branch || '',
        'Адрес': row.address || '',
        'Установка': row.install_place || '',
        'Г/П': row.location_type || '',
        'Помыли?': 'ИСТИНА',
        'Дата из Excel': row.last_cleaned_date ? formatDate(row.last_cleaned_date) : '',
        'Отчет ID': combinedReport?.report_ids?.join(', ') || combinedReport?.id || '',
        'Статус сопоставления': report ? (row.show_static === false ? 'Было ЛОЖЬ, есть отчет' : matchMode === 'latest' ? 'Последний отчет' : 'Точная дата') : 'Не найден',
        'Дата отчета': combinedReport?.submitted_at ? formatDate(combinedReport.submitted_at) : '',
        'До': before,
        'После': after,
        'Архив Drive': drive,
        'Есть фото': before + after + drive > 0 ? 'Да' : 'Нет',
        'Тип мойки': report?.work_type || sheet?.workType || '',
        'Куратор/клинер': row.curator || report?.cleaner_name || '',
        'Вне плана': row.out_of_plan ? 'Да' : '',
      }
    })

    if (!rows.length) return

    const worksheet = XLSX.utils.json_to_sheet(rows)
    worksheet['!cols'] = [
      { wch: 12 }, { wch: 18 }, { wch: 20 }, { wch: 34 },
      { wch: 22 }, { wch: 12 }, { wch: 12 }, { wch: 14 },
      { wch: 12 }, { wch: 24 }, { wch: 18 }, { wch: 8 },
      { wch: 8 }, { wch: 12 }, { wch: 10 }, { wch: 20 },
      { wch: 22 },
    ]
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, worksheet, 'ИСТИНА')
    const safeSheet = String(sheet?.label || activeTab || 'PST').replace(/[\\/:*?"<>|]/g, '')
    const safePeriod = String(periodConfig.label || period).replace(/[\\/:*?"<>|]/g, '')
    XLSX.writeFile(workbook, `PST_ИСТИНА_${safeSheet}_${safePeriod}.xlsx`)
  }

  const hasFilters = search || city || dateFrom || dateTo
  const loading = loadingBook || loadingReports
  return (
    <div className="pst-page pr-page">
      <div className="pr-tabs-row">
        <div className="filter-group pr-period-filter">
          <CalendarClock size={14} />
          <select value={period} onChange={e => setPeriod(e.target.value)}>
            {REVIEW_PERIODS.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
          </select>
        </div>

        <div className="pr-tabs" role="tablist" aria-label="Листы PST на проверку">
          {visibleSheets.map(tab => (
            <button
              key={tab.key}
              type="button"
              className={`pr-tab ${activeTab === tab.key ? 'active' : ''}`}
              onClick={() => { setActiveTab(tab.key); resetFilters() }}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="pst-stats">
        <div className="pst-stat-card"><div className="pst-stat-val">{stats.total}</div><div className="pst-stat-label">{fromPlan ? (stats.outOfPlan > 0 ? 'Строк (с внеплановыми)' : 'Строк из плана') : 'ID из Excel'}</div></div>
        <div className="pst-stat-card"><div className="pst-stat-val">{stats.matched}</div><div className="pst-stat-label">Сопоставлено</div></div>
        <div className="pst-stat-card"><div className="pst-stat-val">{stats.withPhotos}</div><div className="pst-stat-label">Есть фото</div></div>
        <div className="pst-stat-card"><div className="pst-stat-val">{stats.missing}</div><div className="pst-stat-label">Нет отчета</div></div>
        {stats.outOfPlan > 0 && (
          <div className="pst-stat-card"><div className="pst-stat-val">{stats.outOfPlan}</div><div className="pst-stat-label">Помыто вне плана</div></div>
        )}
      </div>

      <div className="pst-toolbar">
        <div className="toolbar-search">
          <Search size={15} className="toolbar-search-icon" />
          <input
            type="text"
            placeholder="Поиск по POSTOMAT_ID, адресу, филиалу"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          {search && <button type="button" className="toolbar-clear" onClick={() => setSearch('')}><X size={14} /></button>}
        </div>
        <div className="toolbar-filters">
          <div className="filter-group">
            <Building2 size={14} />
            <select value={city} onChange={e => setCity(e.target.value)}>
              <option value="">Все города</option>
              {cities.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <DatePicker value={dateFrom} onChange={setDateFrom} placeholder="Дата от" />
          <DatePicker value={dateTo} onChange={setDateTo} placeholder="Дата до" />
          {hasFilters && <button type="button" className="btn-reset" onClick={resetFilters}><X size={13} /> Сброс</button>}
          <button
            type="button"
            className="btn-export-truth"
            onClick={exportTruthRows}
            disabled={loading || truthExportRows.length === 0}
            title="Выгрузить строки с ИСТИНА в Excel"
          >
            <Download size={14} />
            Выгрузить ИСТИНА
          </button>
          <button type="button" className="btn-refresh" onClick={fetchReports} title="Обновить">
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
          </button>
        </div>
      </div>

      <div className="pst-table-wrap">
        {error && <div className="pst-error"><AlertCircle size={16} /> {error}</div>}
        <table className="pst-table pr-table">
          <thead>
            <tr>
              <th style={{ minWidth: 94 }}>POSTOMAT_ID</th>
              <th style={{ minWidth: 118 }}>Город</th>
              <th style={{ minWidth: 132 }}>Филиал</th>
              <th style={{ minWidth: 260 }}>Адрес</th>
              <th style={{ minWidth: 112 }}>Установка</th>
              <th style={{ minWidth: 108 }}>Г/П</th>
              <th style={{ minWidth: 124 }}>{fromPlan ? 'Плановая дата' : 'Дата из Excel'}</th>
              <th style={{ minWidth: 118 }}>Отчет</th>
              <th style={{ minWidth: 64 }}>До</th>
              <th style={{ minWidth: 64 }}>После</th>
              <th style={{ minWidth: 72 }}>Фото</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={11} className="table-loading"><RefreshCw size={18} className="spin" /> Загрузка...</td></tr>
            ) : reviewRows.length === 0 ? (
              <tr><td colSpan={11} className="table-empty">{hasFilters ? 'Ничего не найдено в Excel-реестре' : 'Нет ID в этом листе'}</td></tr>
            ) : reviewRows.map((entry, index) => {
              const row = entry.source
              const report = entry.report
              const before = report?.before_count || 0
              const after = report?.after_count || 0
              const drive = report?.drive_count || 0
              const hasPhotos = before + after + drive > 0
              const reportCount = report?.report_ids?.length || 1
              const loadingKey = `${row.postomat_id}-${report?.report_ids?.join('-') || report?.id}`
              const statusText = report
                ? reportCount > 1 ? `ID ${report.id} +${reportCount - 1}` : `ID ${report.id}`
                : 'Не найден'
              const statusClass = report && row.show_static === false
                ? 'ok'
                : entry.matchMode === 'exact' ? 'ok' : entry.matchMode === 'latest' ? 'fallback' : 'miss'
              return (
                <tr key={`${activeTab}-${row.postomat_id}-${index}`} className={index % 2 === 0 ? 'even' : 'odd'}>
                  <td className="cell-id">
                    <span className="chip-id">{row.postomat_id}</span>
                    {row.out_of_plan && <span className="pr-status fallback" style={{ marginLeft: 6 }} title="Помыт вне плана месяца: в реестре плана этого постомата нет">вне плана</span>}
                  </td>
                  <td>{row.city || '—'}</td>
                  <td className="cell-branch" title={row.branch}>{row.branch || '—'}</td>
                  <td className="cell-address" title={row.address}>{row.address || '—'}</td>
                  <td>{row.install_place ? <span className={`chip-type ${row.install_place === 'Уличный' ? 'outdoor' : 'indoor'}`}>{row.install_place}</span> : '—'}</td>
                  <td className="pr-muted">{row.location_type || '—'}</td>
                  <td className="cell-date">{formatDate(row.last_cleaned_date)}</td>
                  <td><span className={`pr-status ${statusClass}`}>{statusText}</span></td>
                  <td className="cell-photo"><span className={`photo-badge ${before > 0 ? 'has-photos' : ''}`}>{before}</span></td>
                  <td className="cell-photo"><span className={`photo-badge ${after > 0 ? 'has-photos' : ''}`}>{after}</span></td>
                  <td>
                    <button
                      type="button"
                      className={`btn-view pr-eye ${hasPhotos ? 'complete' : ''}`}
                      onClick={() => openPhotos(entry)}
                      disabled={!report || (!hasPhotos && !canAddPhotos) || detailLoadingKey === loadingKey}
                      title={
                        !report
                          ? 'Нет отчета по POSTOMAT_ID и типу мойки'
                          : hasPhotos
                            ? (canAddPhotos ? 'Посмотреть или дополнить фото' : 'Посмотреть фото')
                            : (canAddPhotos ? 'Открыть и добавить фото' : 'В отчете нет фото')
                      }
                    >
                      {detailLoadingKey === loadingKey ? <RefreshCw size={14} className="spin" /> : hasPhotos ? <Eye size={14} /> : <Image size={14} />}
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {activePhoto && (
        <PhotoModal
          report={activePhoto.report}
          reportDetails={activePhoto.details || []}
          sourceRow={activePhoto.sourceRow}
          isAdmin={isAdmin}
          canAddPhotos={canAddPhotos}
          onReportUpdate={(report) => setActivePhoto(prev => {
            if (!prev) return prev
            const syncDetails = (prev.details || []).map(detail => ({
              ...detail,
              before_photos: (report.before_photos || []).filter(p => Number(p._reportId ?? report.id) === Number(detail.id)),
              after_photos: (report.after_photos || []).filter(p => Number(p._reportId ?? report.id) === Number(detail.id)),
              drive_photos: (report.drive_photos || []).filter(p => Number(p._reportId ?? report.id) === Number(detail.id)),
            }))
            return { ...prev, report, details: syncDetails.length ? syncDetails : prev.details }
          })}
          onPhotosAdded={handlePhotosAdded}
          onClose={() => setActivePhoto(null)}
        />
      )}
    </div>
  )
}
