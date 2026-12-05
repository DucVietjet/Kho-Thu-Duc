import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatVietnamDateTime,
  formatWatermarkLines,
  getCurrentPositionSafe,
  watermarkPodImage,
  type GpsReading,
} from '../pod-watermark';

describe('formatVietnamDateTime', () => {
  it('formats dates as DD/MM/YYYY HH:mm:ss in Asia/Ho_Chi_Minh timezone', () => {
    // 2026-12-05T17:04:09Z -> 2026-12-06 00:04:09 in UTC+7
    const utcDate = new Date('2026-12-05T17:04:09.000Z');
    expect(formatVietnamDateTime(utcDate)).toBe('06/12/2026 00:04:09');

    // 2026-05-14T08:30:45Z -> 2026-05-14 15:30:45 in UTC+7
    const daytimeDate = new Date('2026-05-14T08:30:45.000Z');
    expect(formatVietnamDateTime(daytimeDate)).toBe('14/05/2026 15:30:45');
  });
});

describe('formatWatermarkLines', () => {
  it('formats all 3 POD lines with GPS coordinates and avoids middle-dot or em-dash', () => {
    const gps: GpsReading = {
      lat: 10.849123,
      lng: 106.771456,
      accuracyM: 12,
      capturedAt: '2026-12-05T08:30:00.000Z',
    };
    const capturedAt = new Date('2026-12-05T08:30:05.000Z'); // 15:30:05 UTC+7

    const lines = formatWatermarkLines({
      orderCode: 'TD-2026-0088',
      driverName: 'Võ Tấn Tài',
      address: '128 Xa Lộ Hà Nội, P. Hiệp Phú, TP. Thủ Đức',
      gps,
      capturedAt,
    });

    expect(lines).toEqual([
      'Đơn: TD-2026-0088 | Tài xế: Võ Tấn Tài',
      'Thời gian: 05/12/2026 15:30:05',
      'GPS: 10.849123, 106.771456 (±12m) - 128 Xa Lộ Hà Nội, P. Hiệp Phú, TP. Thủ Đức',
    ]);
    for (const line of lines) {
      expect(line).not.toContain('•');
      expect(line).not.toContain(' — ');
    }
  });

  it('uses clean Vietnamese GPS fallback when gps is null and truncates very long addresses', () => {
    const longAddress =
      'Lô B2-14 Khu đô thị Sala, Đường Mai Chí Thọ, Phường An Lợi Đông, Thành phố Thủ Đức, Thành phố Hồ Chí Minh';
    const lines = formatWatermarkLines({
      orderCode: 'TD-2026-0089',
      driverName: 'Nguyễn Văn Xe',
      address: longAddress,
      gps: null,
      capturedAt: new Date('2026-12-05T02:05:00.000Z'), // 09:05:00 UTC+7
    });

    expect(lines[0]).toBe('Đơn: TD-2026-0089 | Tài xế: Nguyễn Văn Xe');
    expect(lines[1]).toBe('Thời gian: 05/12/2026 09:05:00');
    expect(lines[2].startsWith('Chưa xác định GPS (Thiết bị tắt vị trí) - ')).toBe(true);
    expect(lines[2].length).toBeLessThan(125);
    expect(lines[2]).not.toContain('•');
    expect(lines[2]).not.toContain(' — ');
  });
});

describe('getCurrentPositionSafe', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns null safely when navigator.geolocation is unavailable', async () => {
    vi.stubGlobal('navigator', {});
    const reading = await getCurrentPositionSafe(200);
    expect(reading).toBeNull();
  });

  it('returns normalized GpsReading when geolocation succeeds', async () => {
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: (success: (pos: GeolocationPosition) => void) => {
          success({
            coords: {
              latitude: 10.85012345,
              longitude: 106.77223456,
              accuracy: 14.7,
              altitude: null,
              altitudeAccuracy: null,
              heading: null,
              speed: null,
            } as GeolocationCoordinates,
            timestamp: 1796459400000,
          } as GeolocationPosition);
        },
      },
    });

    const reading = await getCurrentPositionSafe(1000);
    expect(reading).toEqual({
      lat: 10.850123,
      lng: 106.772235,
      accuracyM: 15,
      capturedAt: new Date(1796459400000).toISOString(),
    });
  });

  it('returns null safely when user denies permission or GPS fails', async () => {
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition: (
          _success: (pos: GeolocationPosition) => void,
          error: (err: GeolocationPositionError) => void
        ) => {
          error({
            code: 1,
            message: 'Permission denied',
            PERMISSION_DENIED: 1,
            POSITION_UNAVAILABLE: 2,
            TIMEOUT: 3,
          } as GeolocationPositionError);
        },
      },
    });

    const reading = await getCurrentPositionSafe(1000);
    expect(reading).toBeNull();
  });
});

describe('watermarkPodImage', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('throws clear Vietnamese error when called outside browser DOM', async () => {
    const blob = new Blob(['fake-image'], { type: 'image/jpeg' });
    await expect(
      watermarkPodImage(blob, {
        orderCode: 'TD-2026-0001',
        driverName: 'Võ Tấn Tài',
        address: '128 Xa Lộ Hà Nội',
        gps: null,
        capturedAt: new Date('2026-12-05T08:30:00.000Z'),
      })
    ).rejects.toThrow('Chức năng đóng dấu ảnh POD chỉ hoạt động trên trình duyệt.');
  });

  it('resizes oversized photo to max 1280px width, renders 3 watermark lines, and returns JPEG Blob', async () => {
    const drawnTexts: string[] = [];
    const fillRectCalls: Array<[number, number, number, number]> = [];
    const revokeSpy = vi.fn();
    const outputBlob = new Blob(['watermarked-jpeg'], { type: 'image/jpeg' });

    const mockCtx = {
      font: '',
      fillStyle: '',
      textBaseline: '',
      shadowColor: '',
      shadowBlur: 0,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      drawImage: vi.fn(),
      fillRect: vi.fn((x: number, y: number, w: number, h: number) => {
        fillRectCalls.push([x, y, w, h]);
      }),
      measureText: vi.fn((text: string) => ({ width: text.length * 10 })),
      fillText: vi.fn((text: string) => {
        drawnTexts.push(text);
      }),
    };

    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => mockCtx),
      toBlob: vi.fn((cb: (blob: Blob | null) => void) => cb(outputBlob)),
    };

    class MockImage {
      naturalWidth = 4000;
      naturalHeight = 3000;
      width = 4000;
      height = 3000;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;

      set src(_value: string) {
        queueMicrotask(() => {
          this.onload?.();
        });
      }
    }

    vi.stubGlobal('document', {
      createElement: vi.fn((tag: string) => {
        if (tag === 'canvas') return mockCanvas;
        throw new Error(`Unexpected element: ${tag}`);
      }),
    });
    vi.stubGlobal('Image', MockImage);
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn(() => 'blob:mock-pod-photo'),
      revokeObjectURL: revokeSpy,
    });

    const inputFile = new Blob(['raw-camera-photo'], { type: 'image/jpeg' });
    const result = await watermarkPodImage(inputFile, {
      orderCode: 'TD-2026-0088',
      driverName: 'Võ Tấn Tài',
      address: '128 Xa Lộ Hà Nội, TP. Thủ Đức',
      gps: {
        lat: 10.849123,
        lng: 106.771456,
        accuracyM: 10,
        capturedAt: '2026-12-05T08:30:00.000Z',
      },
      capturedAt: new Date('2026-12-05T08:30:05.000Z'),
    });

    expect(result).toBe(outputBlob);
    expect(mockCanvas.width).toBe(1280);
    expect(mockCanvas.height).toBe(960);
    expect(mockCtx.drawImage).toHaveBeenCalledTimes(1);
    expect(fillRectCalls.length).toBeGreaterThanOrEqual(2);
    expect(drawnTexts).toEqual([
      'Đơn: TD-2026-0088 | Tài xế: Võ Tấn Tài',
      'Thời gian: 05/12/2026 15:30:05',
      'GPS: 10.849123, 106.771456 (±10m) - 128 Xa Lộ Hà Nội, TP. Thủ Đức',
    ]);
    expect(revokeSpy).toHaveBeenCalledWith('blob:mock-pod-photo');
  });
});
