'use client';

import * as React from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { RotateCcw } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  WEEKDAY_COMMISSION_DAYS,
  WeekdayCommissionKey,
  formatCommissionPercent,
  parseWeekdayCommissionRates,
} from './config-value-validate';

type DraftMap = Record<WeekdayCommissionKey, string>;

const HTX_STANDARD_RATE = 0.05;

function draftsFromJsonValue(raw: string): DraftMap {
  const parsed = parseWeekdayCommissionRates(raw);
  const out = {} as DraftMap;
  for (const day of WEEKDAY_COMMISSION_DAYS) {
    const rate = parsed[day.key];
    out[day.key] = rate !== undefined ? formatCommissionPercent(rate) : '';
  }
  return out;
}

/**
 * Chuyển 7 ô nhập theo `%` thành chuỗi JSON gửi về `SystemConfigManager`:
 *  - Ô rỗng ⇒ bỏ khỏi object (ngày đó dùng `BOOKING_COMMISSION_RATE` chuẩn).
 *  - Ô hợp lệ (`0..100`) ⇒ lưu dạng thập phân `0..1` (làm tròn 4 chữ số thập phân).
 *  - Ô sai (`<0`, `>100`, chữ rác) ⇒ vẫn ghi giá trị sai đó vào JSON để
 *    `validateConfigValue` bắt được ngay, khoá nút Lưu và hiện lỗi đỏ thống nhất.
 */
function serializeDraftsToConfigJson(drafts: DraftMap): string {
  const out: Record<string, number | string> = {};
  for (const day of WEEKDAY_COMMISSION_DAYS) {
    const raw = (drafts[day.key] ?? '').trim().replace(',', '.');
    if (raw === '') continue;
    const pct = Number(raw);
    if (!Number.isFinite(pct)) {
      out[day.key] = raw;
      continue;
    }
    out[day.key] = Math.round(pct * 100) / 10_000;
  }
  return JSON.stringify(out);
}

function parseDraftPct(raw: string): { empty: true } | { empty: false; valid: boolean; rate?: number } {
  const trimmed = (raw ?? '').trim().replace(',', '.');
  if (trimmed === '') return { empty: true };
  const pct = Number(trimmed);
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
    return { empty: false, valid: false };
  }
  return { empty: false, valid: true, rate: Math.round(pct * 100) / 10_000 };
}

export function WeekdayCommissionEditor({
  value,
  defaultRate,
  disabled,
  onChange,
}: {
  value: string;
  defaultRate?: number | null;
  disabled?: boolean;
  onChange: (nextValue: string) => void;
}) {
  const [drafts, setDrafts] = React.useState<DraftMap>(() => draftsFromJsonValue(value));
  // Theo dõi giá trị cuối cùng CHÍNH editor này phát ra để phân biệt thay đổi do
  // đang gõ (giữ nguyên chuỗi nháp như "12.") với thay đổi từ ngoài (Hoàn tác / Lưu xong).
  const lastEmittedRef = React.useRef<string>(value);

  React.useEffect(() => {
    if (value !== lastEmittedRef.current) {
      lastEmittedRef.current = value;
      setDrafts(draftsFromJsonValue(value));
    }
  }, [value]);

  const effectiveDefaultRate =
    typeof defaultRate === 'number' && Number.isFinite(defaultRate) && defaultRate >= 0 && defaultRate <= 1
      ? defaultRate
      : 0.2;
  const defaultPctLabel = formatCommissionPercent(effectiveDefaultRate);

  const handleDayChange = (dayKey: WeekdayCommissionKey, nextInput: string) => {
    const nextDrafts: DraftMap = { ...drafts, [dayKey]: nextInput };
    setDrafts(nextDrafts);
    const nextJson = serializeDraftsToConfigJson(nextDrafts);
    lastEmittedRef.current = nextJson;
    onChange(nextJson);
  };

  const handleResetAllDays = () => {
    const emptyDrafts = {} as DraftMap;
    for (const day of WEEKDAY_COMMISSION_DAYS) emptyDrafts[day.key] = '';
    setDrafts(emptyDrafts);
    lastEmittedRef.current = '{}';
    onChange('{}');
  };

  let overriddenCount = 0;
  let hasSubHtxDay = false;
  for (const day of WEEKDAY_COMMISSION_DAYS) {
    const p = parseDraftPct(drafts[day.key]);
    if (!p.empty) {
      overriddenCount++;
      if (p.valid && p.rate !== undefined && p.rate < HTX_STANDARD_RATE) {
        hasSubHtxDay = true;
      }
    }
  }

  return (
    <div className="space-y-2 pt-1">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {WEEKDAY_COMMISSION_DAYS.map((day) => {
          const parsed = parseDraftPct(drafts[day.key]);
          const isInvalid = !parsed.empty && !parsed.valid;
          const isOverridden = !parsed.empty && parsed.valid;
          return (
            <div
              key={day.key}
              className={cn(
                'rounded-md border bg-background p-2 transition-colors',
                isInvalid && 'border-destructive bg-destructive/5',
                isOverridden && !isInvalid && 'border-primary/40 bg-primary/5',
              )}
            >
              <label
                htmlFor={`weekday-commission-${day.key}`}
                className="mb-1 flex items-center justify-between text-xs font-medium"
              >
                <span>{day.label}</span>
                {isOverridden && (
                  <span className="text-[10px] font-normal text-primary">Riêng</span>
                )}
              </label>
              <div className="relative flex items-center">
                <Input
                  id={`weekday-commission-${day.key}`}
                  type="text"
                  inputMode="decimal"
                  value={drafts[day.key]}
                  onChange={(e) => handleDayChange(day.key, e.target.value)}
                  disabled={disabled}
                  placeholder={defaultPctLabel}
                  aria-label={`Phí nền tảng ${day.label} (%)`}
                  aria-invalid={isInvalid ? true : undefined}
                  className={cn(
                    'h-8 pr-6 text-right tabular-nums',
                    isInvalid && 'border-destructive focus-visible:ring-destructive',
                  )}
                />
                <span className="pointer-events-none absolute right-2 text-xs text-muted-foreground">
                  %
                </span>
              </div>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          Để trống thứ nào thì thứ đó dùng <span className="font-mono">BOOKING_COMMISSION_RATE</span> mặc định ({defaultPctLabel}%). Áp theo ngày khởi hành (giờ VN); tài xế có mức riêng trong Đội vẫn giữ nguyên mức riêng.
        </span>
        {overriddenCount > 0 && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            disabled={disabled}
            onClick={handleResetAllDays}
          >
            <RotateCcw className="mr-1 h-3 w-3" />
            Xoá mức theo thứ ({overriddenCount})
          </Button>
        )}
      </div>

      {hasSubHtxDay && (
        <p className="text-xs text-amber-700 dark:text-amber-400">
          Lưu ý: ngày có mức dưới 5% sẽ giảm luôn phần chia HTX tương ứng với mức phí nền tảng thực thu của ngày đó.
        </p>
      )}
    </div>
  );
}
