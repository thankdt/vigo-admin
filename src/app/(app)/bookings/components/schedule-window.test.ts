import { describe, expect, it } from 'vitest';
import { formatScheduleWindow, isScheduledTripOverdue } from './schedule-window';

describe('formatScheduleWindow', () => {
  it('khung giờ trong cùng ngày VN → hiện CẢ HAI mốc, ngày viết một lần', () => {
    expect(formatScheduleWindow('2026-08-17T01:00:00.000Z', '2026-08-17T02:30:00.000Z')).toBe(
      '08:00 → 09:30 — 17/08/2026',
    );
  });

  it('khung giờ vắt qua nửa đêm VN → mỗi mốc kèm ngày của nó', () => {
    // 16:30Z = 23:30 VN ngày 17, 17:30Z = 00:30 VN ngày 18.
    expect(formatScheduleWindow('2026-08-17T16:30:00.000Z', '2026-08-17T17:30:00.000Z')).toBe(
      '23:30 17/08/2026 → 00:30 18/08/2026',
    );
  });

  it('chuyến cũ chỉ có 1 mốc → giữ nguyên cách hiện cũ', () => {
    expect(formatScheduleWindow('2026-08-17T01:00:00.000Z', null)).toBe('08:00 — 17/08/2026');
    expect(formatScheduleWindow('2026-08-17T01:00:00.000Z')).toBe('08:00 — 17/08/2026');
  });

  it('mốc cuối bằng hoặc sớm hơn mốc đầu → không vẽ khoảng rỗng/âm', () => {
    expect(formatScheduleWindow('2026-08-17T01:00:00.000Z', '2026-08-17T01:00:00.000Z')).toBe(
      '08:00 — 17/08/2026',
    );
    expect(formatScheduleWindow('2026-08-17T01:00:00.000Z', '2026-08-17T00:00:00.000Z')).toBe(
      '08:00 — 17/08/2026',
    );
  });

  it('mốc cuối hỏng → vẫn hiện được mốc đầu', () => {
    expect(formatScheduleWindow('2026-08-17T01:00:00.000Z', 'không-phải-ngày')).toBe(
      '08:00 — 17/08/2026',
    );
  });

  it('không phải chuyến hẹn giờ (hoặc mốc đầu hỏng) → null', () => {
    expect(formatScheduleWindow(null)).toBeNull();
    expect(formatScheduleWindow(undefined, '2026-08-17T02:30:00.000Z')).toBeNull();
    expect(formatScheduleWindow('rác', '2026-08-17T02:30:00.000Z')).toBeNull();
  });
});

describe('isScheduledTripOverdue', () => {
  const NOW = Date.parse('2026-12-14T09:00:00.000Z'); // 16:00 VN

  it('chuyến có khung [from, to]: đang trong khung hoặc tương lai → false, quá mốc cuối → true', () => {
    expect(
      isScheduledTripOverdue(
        {
          status: 'SCHEDULED',
          scheduledFromTime: '2026-12-14T09:30:00.000Z',
          scheduledToTime: '2026-12-14T10:30:00.000Z',
        },
        NOW,
      ),
    ).toBe(false);

    expect(
      isScheduledTripOverdue(
        {
          status: 'ACCEPTED',
          scheduledFromTime: '2026-12-14T08:30:00.000Z',
          scheduledToTime: '2026-12-14T09:30:00.000Z',
        },
        NOW,
      ),
    ).toBe(false);

    expect(
      isScheduledTripOverdue(
        {
          status: 'ACCEPTED',
          scheduledFromTime: '2026-12-14T07:00:00.000Z',
          scheduledToTime: '2026-12-14T08:30:00.000Z',
        },
        NOW,
      ),
    ).toBe(true);
  });

  it('chuyến 1 mốc (chỉ scheduledTime): quá mốc đi và chưa xong → true', () => {
    expect(
      isScheduledTripOverdue(
        { status: 'PICKED_UP', scheduledTime: '2026-12-14T08:00:00.000Z' },
        NOW,
      ),
    ).toBe(true);
    expect(
      isScheduledTripOverdue(
        { status: 'SCHEDULED', scheduledTime: '2026-12-15T01:00:00.000Z' },
        NOW,
      ),
    ).toBe(false);
  });

  it('chuyến đã COMPLETED hoặc CANCELLED dù quá giờ đi → luôn false', () => {
    expect(
      isScheduledTripOverdue(
        { status: 'COMPLETED', scheduledTime: '2026-12-10T01:00:00.000Z' },
        NOW,
      ),
    ).toBe(false);
    expect(
      isScheduledTripOverdue(
        { status: 'CANCELLED', scheduledTime: '2026-12-10T01:00:00.000Z' },
        NOW,
      ),
    ).toBe(false);
  });

  it('chuyến đi ngay (không có scheduledTime/scheduledFromTime) → false', () => {
    expect(isScheduledTripOverdue({ status: 'ACCEPTED', scheduledTime: null }, NOW)).toBe(false);
  });
});
