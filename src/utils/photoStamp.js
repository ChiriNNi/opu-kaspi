// Сжатие фото отчёта и информационная рамка внизу кадра (дата и время, адрес, город).
// Общие для формы клинера (/pst) и для фото, которые позже добавляет проверяющий.

export const formatDateTime = (value) =>
  new Intl.DateTimeFormat('ru-RU', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(new Date(value));

export const readFileAsDataUrl = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

const loadImage = (dataUrl) =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Failed to load selected image'));
    image.src = dataUrl;
  });

const canvasToJpegBlob = (canvas, quality) =>
  new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => { if (!blob) { reject(new Error('Failed to compress image')); return; } resolve(blob); },
      'image/jpeg', quality
    );
  });

const drawFittedStampLine = (context, text, x, y, maxWidth) => {
  const trimmedText = text.trim();
  if (!trimmedText) return;
  if (context.measureText(trimmedText).width <= maxWidth) { context.fillText(trimmedText, x, y); return; }
  let fittedText = trimmedText;
  while (fittedText.length > 4 && context.measureText(`${fittedText}...`).width > maxWidth) {
    fittedText = fittedText.slice(0, -1);
  }
  context.fillText(`${fittedText}...`, x, y);
};

// Подпись строго пропорциональна кадру. Эталон — фото мойщика 480×640 (узкая сторона 480).
// Считаем по прежним формулам на кадре, приведённом к узкой стороне 480, и масштабируем обратно:
// для 480×640 и 640×480 получаются ровно прежние числа, для фото другого размера (например,
// добавленного проверяющим 390×520) — та же подпись относительно кадра.
const STAMP_BASE_SIDE = 480;
const drawPhotoStamp = (context, canvas, stamp) => {
  const k = Math.min(canvas.width, canvas.height) / STAMP_BASE_SIDE;
  const baseWidth = canvas.width / k;
  const scaled = (v) => Math.max(1, Math.round(v * k));
  const padding = scaled(Math.max(18, Math.round(baseWidth * 0.035)));
  const lineHeight = scaled(Math.max(28, Math.round(baseWidth * 0.038)));
  const titleFontSize = scaled(Math.max(24, Math.round(baseWidth * 0.036)));
  const addressFontSize = scaled(Math.max(20, Math.round(baseWidth * 0.03)));
  const maxTextWidth = canvas.width - padding * 2;
  const stampHeight = padding * 2 + lineHeight * 3;
  const stampTop = canvas.height - stampHeight;

  const gradient = context.createLinearGradient(0, stampTop, 0, canvas.height);
  gradient.addColorStop(0, 'rgba(0,0,0,0)');
  gradient.addColorStop(0.24, 'rgba(0,0,0,0.64)');
  gradient.addColorStop(1, 'rgba(0,0,0,0.88)');
  context.fillStyle = gradient;
  context.fillRect(0, stampTop, canvas.width, stampHeight);

  context.textBaseline = 'top';
  context.shadowColor = 'rgba(0,0,0,0.5)';
  context.shadowBlur = 8 * k;
  context.fillStyle = '#ffffff';
  context.font = `800 ${titleFontSize}px Arial, sans-serif`;
  context.fillText(formatDateTime(stamp.submittedAt), padding, stampTop + padding);
  context.font = `600 ${addressFontSize}px Arial, sans-serif`;
  drawFittedStampLine(context, stamp.address, padding, stampTop + padding + lineHeight, maxTextWidth);
  drawFittedStampLine(context, stamp.city, padding, stampTop + padding + lineHeight * 2, maxTextWidth);
  context.shadowBlur = 0;
};

export const compressPhoto = async (file, stamp) => {
  const originalDataUrl = await readFileAsDataUrl(file);
  const image = await loadImage(originalDataUrl);
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas is not available for image compression');

  const attempts = [
    { maxSide: 1400, quality: 0.86 },
    { maxSide: 1280, quality: 0.82 },
    { maxSide: 1100, quality: 0.78 },
    { maxSide: 960, quality: 0.72 },
    { maxSide: 820, quality: 0.68 },
  ];

  let bestPhoto = null;
  for (const attempt of attempts) {
    const scale = Math.min(1, attempt.maxSide / Math.max(image.width, image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    drawPhotoStamp(context, canvas, stamp);
    const blob = await canvasToJpegBlob(canvas, attempt.quality);
    const dataUrl = await readFileAsDataUrl(blob);
    const compressedPhoto = {
      fileName: file.name.replace(/\.[^.]+$/, '') + '.jpg',
      mimeType: 'image/jpeg',
      dataUrl,
      sizeBytes: blob.size,
      originalSizeBytes: file.size,
      width: canvas.width,
      height: canvas.height,
    };
    bestPhoto = compressedPhoto;
    if (blob.size <= 800 * 1024) return compressedPhoto;
  }
  return bestPhoto;
};

// Фото проверяющего проходят ту же обработку, что фото клинера: сжатие и рамка с датой, адресом и городом.
export const stampPhotoFile = async (file, stamp) => {
  const compressed = await compressPhoto(file, stamp);
  const blob = await (await fetch(compressed.dataUrl)).blob();
  return new File([blob], compressed.fileName, { type: compressed.mimeType });
};
