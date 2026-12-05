export interface GpsReading {
  lat: number;
  lng: number;
  accuracyM: number;
  capturedAt: string;
}

export interface PodWatermarkMeta {
  orderCode: string;
  driverName: string;
  address: string;
  gps: GpsReading | null;
  capturedAt: Date;
}

const MAX_CANVAS_WIDTH = 1280;
const MAX_CANVAS_HEIGHT = 1600;
const MAX_ADDRESS_LENGTH = 72;

const VIETNAM_DATETIME_FORMATTER = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

/**
 * Định dạng thời gian theo múi giờ Việt Nam (DD/MM/YYYY HH:mm:ss).
 */
export function formatVietnamDateTime(date: Date): string {
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
  const parts = VIETNAM_DATETIME_FORMATTER.formatToParts(safeDate);
  const lookup: Record<string, string> = {};

  for (const part of parts) {
    if (part.type !== 'literal') {
      lookup[part.type] = part.value;
    }
  }

  return `${lookup.day}/${lookup.month}/${lookup.year} ${lookup.hour}:${lookup.minute}:${lookup.second}`;
}

function truncateAddress(address: string): string {
  const normalized = address.replace(/\s+/g, ' ').trim();
  if (!normalized) {
    return 'Chưa rõ địa chỉ';
  }
  if (normalized.length <= MAX_ADDRESS_LENGTH) {
    return normalized;
  }
  return `${normalized.slice(0, MAX_ADDRESS_LENGTH - 3).trimEnd()}...`;
}

/**
 * Tạo 3 dòng thông tin đóng dấu lên ảnh POD (không dùng ký tự • hoặc —).
 */
export function formatWatermarkLines(meta: PodWatermarkMeta): [string, string, string] {
  const orderCode = meta.orderCode.trim() || 'N/A';
  const driverName = meta.driverName.trim() || 'Tài xế';
  const shortAddress = truncateAddress(meta.address);
  const formattedTime = formatVietnamDateTime(meta.capturedAt);

  const line1 = `Đơn: ${orderCode} | Tài xế: ${driverName}`;
  const line2 = `Thời gian: ${formattedTime}`;
  const line3 = meta.gps
    ? `GPS: ${meta.gps.lat.toFixed(6)}, ${meta.gps.lng.toFixed(6)} (±${Math.round(meta.gps.accuracyM)}m) - ${shortAddress}`
    : `Chưa xác định GPS (Thiết bị tắt vị trí) - ${shortAddress}`;

  return [line1, line2, line3];
}

/**
 * Lấy tọa độ GPS hiện tại an toàn; trả về null nếu người dùng từ chối hoặc thiết bị tắt vị trí.
 */
export function getCurrentPositionSafe(timeoutMs = 8000): Promise<GpsReading | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    let settled = false;

    const finish = (reading: GpsReading | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(guardTimer);
      resolve(reading);
    };

    const guardTimer = setTimeout(() => {
      finish(null);
    }, timeoutMs + 500);

    try {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          finish({
            lat: Number(position.coords.latitude.toFixed(6)),
            lng: Number(position.coords.longitude.toFixed(6)),
            accuracyM: Math.round(position.coords.accuracy || 0),
            capturedAt: new Date(position.timestamp || Date.now()).toISOString(),
          });
        },
        () => {
          finish(null);
        },
        {
          enableHighAccuracy: true,
          timeout: timeoutMs,
          maximumAge: 15000,
        }
      );
    } catch {
      finish(null);
    }
  });
}

function loadImageElement(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Không thể đọc dữ liệu ảnh POD để đóng dấu.'));
    };

    img.src = objectUrl;
  });
}

function fitTextFontSize(
  ctx: CanvasRenderingContext2D,
  lines: readonly string[],
  maxTextWidth: number,
  initialSize: number
): number {
  let fontSize = initialSize;
  const minSize = 11;

  while (fontSize > minSize) {
    ctx.font = `600 ${fontSize}px "Fira Sans", system-ui, -apple-system, sans-serif`;
    const fitsAll = lines.every((line) => ctx.measureText(line).width <= maxTextWidth);
    if (fitsAll) break;
    fontSize -= 1;
  }

  return fontSize;
}

/**
 * Đóng dấu thông tin đơn hàng, tài xế, thời gian và tọa độ GPS lên ảnh POD bằng Canvas.
 */
export async function watermarkPodImage(file: File | Blob, meta: PodWatermarkMeta): Promise<Blob> {
  if (typeof document === 'undefined') {
    throw new Error('Chức năng đóng dấu ảnh POD chỉ hoạt động trên trình duyệt.');
  }

  const image = await loadImageElement(file);
  const srcWidth = image.naturalWidth || image.width;
  const srcHeight = image.naturalHeight || image.height;

  if (srcWidth <= 0 || srcHeight <= 0) {
    throw new Error('Kích thước ảnh POD không hợp lệ.');
  }

  const scale = Math.min(1, MAX_CANVAS_WIDTH / srcWidth, MAX_CANVAS_HEIGHT / srcHeight);
  const targetWidth = Math.max(1, Math.round(srcWidth * scale));
  const targetHeight = Math.max(1, Math.round(srcHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Trình duyệt không hỗ trợ Canvas 2D để đóng dấu ảnh.');
  }

  ctx.drawImage(image, 0, 0, targetWidth, targetHeight);

  const lines = formatWatermarkLines(meta);
  const paddingX = Math.max(14, Math.round(targetWidth * 0.025));
  const paddingY = Math.max(12, Math.round(targetWidth * 0.018));
  const initialFontSize = Math.max(13, Math.round(targetWidth * 0.019));
  const fontSize = fitTextFontSize(ctx, lines, targetWidth - paddingX * 2, initialFontSize);
  const lineHeight = Math.round(fontSize * 1.42);
  const barHeight = paddingY * 2 + lineHeight * lines.length;
  const barTop = Math.max(0, targetHeight - barHeight);

  ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
  ctx.fillRect(0, barTop, targetWidth, targetHeight - barTop);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.fillRect(0, barTop, targetWidth, 1);

  ctx.font = `600 ${fontSize}px "Fira Sans", system-ui, -apple-system, sans-serif`;
  ctx.fillStyle = '#FFFFFF';
  ctx.textBaseline = 'top';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = 2;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 1;

  lines.forEach((line, index) => {
    const y = barTop + paddingY + index * lineHeight;
    ctx.fillText(line, paddingX, y, targetWidth - paddingX * 2);
  });

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Không thể xuất ảnh POD sau khi đóng dấu.'));
          return;
        }
        resolve(blob);
      },
      'image/jpeg',
      0.85
    );
  });
}
