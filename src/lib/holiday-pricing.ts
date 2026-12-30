// Lịch phụ phí ngày lễ — MIRROR của vigo-backend `src/pricing/holiday-pricing-config.ts`.
// Backend là nơi quyết định cuối (kiểm lại khi lưu); ở đây kiểm sớm, chuẩn hoá và xem thử giá.

export const HOLIDAY_PRICING_RULES_KEY = 'PRICING_HOLIDAY_RULES';
export const HOLIDAY_MAX_RULES = 200;
export const HOLIDAY_MAX_DATES_PER_RULE = 366;
export const HOLIDAY_MAX_NAME_LEN = 120;
export const HOLIDAY_MAX_AMOUNT_VND = 5_000_000;
export const HOLIDAY_MAX_PERCENT = 300;

export type HolidaySurchargeType = 'AMOUNT' | 'PERCENT' | 'OFF';

export type HolidayPricingRule = {
  id: string;
  name: string;
  dates: string[];
  surchargeType: HolidaySurchargeType;
  surchargeValue: number;
  stackWithWeekend?: boolean;
  enabled: boolean;
};

export type HolidayPricingConfig = {
  version: number;
  defaultStackWithWeekend: boolean;
  rules: HolidayPricingRule[];
};

export type LibraryHolidayDay = {
  date: string;
  name: string;
};

export type HolidayPricingResponse = {
  version: number;
  source: 'default' | 'db' | 'invalid';
  reason?: string;
  config: HolidayPricingConfig;
  defaultHolidaySurcharge: number;
  defaultWeekendSurcharge: number;
  legacyExtraHolidayDates: string[];
  libraryHolidays: LibraryHolidayDay[];
};

export type ResolvedDaySurcharge = {
  holidaySurcharge: number;
  weekendSurcharge: number;
  source: 'RULE_AMOUNT' | 'RULE_PERCENT' | 'RULE_OFF' | 'LIBRARY' | 'LEGACY_EXTRA' | 'NONE';
  matchedRuleId: string | null;
  matchedRuleName: string | null;
  weekendSuppressed: boolean;
};

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidIsoDate(s: string): boolean {
  const m = ISO_DATE_RE.exec(s);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 2000 || y > 2100) return false;
  const probe = new Date(Date.UTC(y, mo - 1, d));
  return (
    probe.getUTCFullYear() === y &&
    probe.getUTCMonth() === mo - 1 &&
    probe.getUTCDate() === d
  );
}

export function toIsoDate(year: number, month0: number, day: number): string {
  const y = String(year).padStart(4, '0');
  const m = String(month0 + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getVnTodayIso(nowMs: number = Date.now()): string {
  const vn = new Date(nowMs + 7 * 3_600_000);
  return toIsoDate(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate());
}

/** 0 = CN, 1 = T2 ... 6 = T7 (dùng Date.UTC để không lệch theo múi giờ máy trình duyệt). */
export function dayOfWeekIso(iso: string): number {
  const m = ISO_DATE_RE.exec(iso);
  if (!m) return 1;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay();
}

export function isWeekendIsoDate(iso: string): boolean {
  const dow = dayOfWeekIso(iso);
  return dow === 0 || dow === 6;
}

export function formatShortVnDate(iso: string, includeYear = true): string {
  const m = ISO_DATE_RE.exec(iso);
  if (!m) return iso;
  return includeYear ? `${m[3]}/${m[2]}/${m[1]}` : `${m[3]}/${m[2]}`;
}

export function addDaysIso(iso: string, deltaDays: number): string {
  const m = ISO_DATE_RE.exec(iso);
  if (!m) return iso;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + deltaDays));
  return toIsoDate(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate());
}

/** Mở rộng khoảng ngày [a..b] (tự đảo nếu a > b, tối đa maxDays ngày). */
export function expandDateRange(
  startIso: string,
  endIso: string,
  maxDays = HOLIDAY_MAX_DATES_PER_RULE,
): string[] {
  if (!isValidIsoDate(startIso) || !isValidIsoDate(endIso)) return [];
  const [from, to] = startIso <= endIso ? [startIso, endIso] : [endIso, startIso];
  const out: string[] = [];
  let cur = from;
  while (cur <= to && out.length < maxDays) {
    out.push(cur);
    if (cur === to) break;
    cur = addDaysIso(cur, 1);
  }
  return out;
}

/** Gộp các ngày liên tiếp thành chuỗi dễ đọc: VD "05/02 – 09/02/2027, 14/02/2027". */
export function formatDateRangesSummary(dates: string[]): string {
  const sorted = Array.from(new Set(dates.filter(isValidIsoDate))).sort();
  if (sorted.length === 0) return 'Chưa có ngày';
  const segments: Array<{ start: string; end: string }> = [];
  let start = sorted[0];
  let prev = sorted[0];
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    if (addDaysIso(prev, 1) === cur) {
      prev = cur;
    } else {
      segments.push({ start, end: prev });
      start = cur;
      prev = cur;
    }
  }
  segments.push({ start, end: prev });

  return segments
    .map((seg) => {
      if (seg.start === seg.end) return formatShortVnDate(seg.start, true);
      const sameYear = seg.start.slice(0, 4) === seg.end.slice(0, 4);
      return `${formatShortVnDate(seg.start, !sameYear)} – ${formatShortVnDate(seg.end, true)}`;
    })
    .join(', ');
}

export function formatSurchargeBadge(
  surchargeType: HolidaySurchargeType,
  surchargeValue: number,
  compact = false,
): string {
  if (surchargeType === 'OFF') return compact ? 'Tắt' : 'Tắt phụ phí (0đ)';
  if (surchargeType === 'PERCENT') return `+${surchargeValue}%`;
  if (compact) {
    if (surchargeValue >= 1_000_000) {
      const tr = surchargeValue / 1_000_000;
      return `+${Number.isInteger(tr) ? tr : tr.toFixed(1)}tr`;
    }
    if (surchargeValue >= 1000 && surchargeValue % 1000 === 0) {
      return `+${surchargeValue / 1000}k`;
    }
    return `+${surchargeValue.toLocaleString('vi-VN')}đ`;
  }
  return `+${surchargeValue.toLocaleString('vi-VN')}đ`;
}

export type CalendarCell = {
  iso: string;
  day: number;
  inMonth: boolean;
  isWeekend: boolean;
};

/** Lưới lịch tháng theo thứ Hai đầu tuần (T2..CN), đủ 5 hoặc 6 hàng. */
export function getMonthCalendarCells(year: number, month0: number): CalendarCell[] {
  const firstDow = new Date(Date.UTC(year, month0, 1)).getUTCDay(); // 0=CN, 1=T2..6=T7
  const offsetMon = (firstDow + 6) % 7; // số ngày tháng trước cần lấp đầu hàng
  const daysInMonth = new Date(Date.UTC(year, month0 + 1, 0)).getUTCDate();
  const totalCells = Math.ceil((offsetMon + daysInMonth) / 7) * 7;

  const cells: CalendarCell[] = [];
  for (let i = 0; i < totalCells; i++) {
    const dt = new Date(Date.UTC(year, month0, 1 - offsetMon + i));
    const iso = toIsoDate(dt.getUTCFullYear(), dt.getUTCMonth(), dt.getUTCDate());
    const dow = dt.getUTCDay();
    cells.push({
      iso,
      day: dt.getUTCDate(),
      inMonth: dt.getUTCFullYear() === year && dt.getUTCMonth() === month0,
      isWeekend: dow === 0 || dow === 6,
    });
  }
  return cells;
}

export type LibraryHolidayPreset = {
  label: string;
  dates: string[];
  firstDate: string;
};

function buildLibraryHolidayPresets(
  holidays: LibraryHolidayDay[],
  includeYearInRange: boolean,
): LibraryHolidayPreset[] {
  const dedup = Array.from(
    new Map(holidays.filter((h) => isValidIsoDate(h.date)).map((h) => [h.date, h])).values(),
  ).sort((a, b) => a.date.localeCompare(b.date));
  if (dedup.length === 0) return [];

  const groups: LibraryHolidayDay[][] = [];
  let cur: LibraryHolidayDay[] = [dedup[0]];
  for (let i = 1; i < dedup.length; i++) {
    const prev = cur[cur.length - 1];
    if (addDaysIso(prev.date, 1) === dedup[i].date) {
      cur.push(dedup[i]);
    } else {
      groups.push(cur);
      cur = [dedup[i]];
    }
  }
  groups.push(cur);

  return groups.map((g) => {
    const dates = g.map((x) => x.date);
    const first = dates[0];
    const last = dates[dates.length - 1];
    const hasTet = g.some((x) => /tết nguyên đán/i.test(x.name));
    const hasNewYear = g.some((x) => /tết dương lịch/i.test(x.name));
    const has304 = dates.some((d) => d.endsWith('-04-30')) && dates.some((d) => d.endsWith('-05-01'));
    const baseName = hasTet
      ? 'Tết Nguyên Đán'
      : has304
        ? 'Lễ 30/4 – 1/5'
        : hasNewYear
          ? 'Tết Dương lịch'
          : g[0].name;

    let rangeTxt: string;
    if (dates.length === 1) {
      rangeTxt = formatShortVnDate(first, includeYearInRange);
    } else if (!includeYearInRange) {
      rangeTxt = `${formatShortVnDate(first, false)}–${formatShortVnDate(last, false)}`;
    } else {
      const sameYear = first.slice(0, 4) === last.slice(0, 4);
      rangeTxt = `${formatShortVnDate(first, !sameYear)}–${formatShortVnDate(last, true)}`;
    }

    return {
      label: `${baseName} (${rangeTxt})`,
      dates,
      firstDate: first,
    };
  });
}

/** Gom các ngày lễ chính thức VN liền kề trong 1 năm thành nút chọn nhanh (VD Tết 5 ngày, 30/4–1/5). */
export function groupLibraryHolidaysIntoPresets(
  libraryHolidays: LibraryHolidayDay[],
  year: number,
): LibraryHolidayPreset[] {
  const prefix = `${year}-`;
  return buildLibraryHolidayPresets(
    libraryHolidays.filter((h) => h.date.startsWith(prefix)),
    false,
  );
}

/**
 * Lấy danh sách dịp lễ VN đang diễn ra hoặc sắp tới (`ngày cuối >= todayIso`) xuyên năm,
 * hiển thị kèm năm để cuối năm (vd 30/12/2026) không hiện toàn dịp lễ quá khứ của năm cũ.
 */
export function getUpcomingLibraryHolidayPresets(
  libraryHolidays: LibraryHolidayDay[],
  todayIso: string,
  maxCount = 5,
): LibraryHolidayPreset[] {
  const all = buildLibraryHolidayPresets(libraryHolidays, true);
  return all.filter((p) => (p.dates[p.dates.length - 1] ?? '') >= todayIso).slice(0, maxCount);
}

export function findMatchingHolidayRule(
  config: HolidayPricingConfig,
  vnDate: string,
): HolidayPricingRule | null {
  let winner: HolidayPricingRule | null = null;
  for (const rule of config.rules) {
    if (!rule.enabled) continue;
    if (!rule.dates.includes(vnDate)) continue;
    if (!winner || rule.dates.length <= winner.dates.length) {
      winner = rule;
    }
  }
  return winner;
}

export function resolveHolidayAndWeekendSurcharge(params: {
  vnDate: string;
  isWeekend: boolean;
  isLibraryHoliday: boolean;
  isLegacyExtraHoliday: boolean;
  holidayConfig: HolidayPricingConfig;
  defaultHolidaySurcharge: number;
  defaultWeekendSurcharge: number;
  transportPrice: number;
  seatMultiplier: number;
  roundPercentToThousand: boolean;
}): ResolvedDaySurcharge {
  const {
    vnDate,
    isWeekend,
    isLibraryHoliday,
    isLegacyExtraHoliday,
    holidayConfig,
    defaultHolidaySurcharge,
    defaultWeekendSurcharge,
    transportPrice,
    seatMultiplier,
    roundPercentToThousand,
  } = params;

  const baseWeekend = isWeekend ? defaultWeekendSurcharge * seatMultiplier : 0;
  const matched = findMatchingHolidayRule(holidayConfig, vnDate);

  if (matched) {
    if (matched.surchargeType === 'OFF') {
      return {
        holidaySurcharge: 0,
        weekendSurcharge: baseWeekend,
        source: 'RULE_OFF',
        matchedRuleId: matched.id,
        matchedRuleName: matched.name,
        weekendSuppressed: false,
      };
    }

    let holidaySurcharge = 0;
    let source: 'RULE_AMOUNT' | 'RULE_PERCENT';
    if (matched.surchargeType === 'AMOUNT') {
      holidaySurcharge = matched.surchargeValue * seatMultiplier;
      source = 'RULE_AMOUNT';
    } else {
      const raw = transportPrice > 0 ? (transportPrice * matched.surchargeValue) / 100 : 0;
      holidaySurcharge = roundPercentToThousand
        ? Math.round(raw / 1000) * 1000
        : Math.round(raw);
      source = 'RULE_PERCENT';
    }

    const stackWithWeekend =
      matched.stackWithWeekend !== undefined
        ? matched.stackWithWeekend
        : holidayConfig.defaultStackWithWeekend;
    const weekendSuppressed = isWeekend && holidaySurcharge > 0 && !stackWithWeekend;

    return {
      holidaySurcharge,
      weekendSurcharge: weekendSuppressed ? 0 : baseWeekend,
      source,
      matchedRuleId: matched.id,
      matchedRuleName: matched.name,
      weekendSuppressed,
    };
  }

  if (isLibraryHoliday || isLegacyExtraHoliday) {
    const holidaySurcharge = defaultHolidaySurcharge * seatMultiplier;
    const stackWithWeekend = holidayConfig.defaultStackWithWeekend;
    const weekendSuppressed = isWeekend && holidaySurcharge > 0 && !stackWithWeekend;
    return {
      holidaySurcharge,
      weekendSurcharge: weekendSuppressed ? 0 : baseWeekend,
      source: isLibraryHoliday ? 'LIBRARY' : 'LEGACY_EXTRA',
      matchedRuleId: null,
      matchedRuleName: null,
      weekendSuppressed,
    };
  }

  return {
    holidaySurcharge: 0,
    weekendSurcharge: baseWeekend,
    source: 'NONE',
    matchedRuleId: null,
    matchedRuleName: null,
    weekendSuppressed: false,
  };
}

/**
 * Thêm mới hoặc cập nhật một đợt lễ và TỰ ĐỘNG gỡ các ngày bị trùng khỏi các đợt khác đang bật
 * để mỗi ngày trên lịch luôn chỉ thuộc đúng 1 quy tắc rõ ràng.
 */
export function upsertHolidayRuleCleanly(
  rules: HolidayPricingRule[],
  nextRule: HolidayPricingRule,
): {
  rules: HolidayPricingRule[];
  movedDateCount: number;
  removedEmptyRuleNames: string[];
} {
  const normalizedDates = Array.from(new Set(nextRule.dates.filter(isValidIsoDate))).sort();
  const normalizedRule: HolidayPricingRule = {
    ...nextRule,
    name: nextRule.name.trim(),
    dates: normalizedDates,
    surchargeValue: nextRule.surchargeType === 'OFF' ? 0 : nextRule.surchargeValue,
  };
  const targetSet = new Set(normalizedDates);

  let movedDateCount = 0;
  const removedEmptyRuleNames: string[] = [];
  const nextList: HolidayPricingRule[] = [];
  let updatedExisting = false;

  for (const r of rules) {
    if (r.id === normalizedRule.id) {
      nextList.push(normalizedRule);
      updatedExisting = true;
      continue;
    }
    if (normalizedRule.enabled && r.enabled) {
      const remaining = r.dates.filter((d) => !targetSet.has(d));
      const removedHere = r.dates.length - remaining.length;
      if (removedHere > 0) {
        movedDateCount += removedHere;
        if (remaining.length === 0) {
          removedEmptyRuleNames.push(r.name);
          continue;
        }
        nextList.push({ ...r, dates: remaining });
        continue;
      }
    }
    nextList.push(r);
  }

  if (!updatedExisting) {
    nextList.push(normalizedRule);
  }

  // Sắp xếp các đợt theo ngày bắt đầu tăng dần
  nextList.sort((a, b) => (a.dates[0] ?? '').localeCompare(b.dates[0] ?? ''));
  return { rules: nextList, movedDateCount, removedEmptyRuleNames };
}

/** Gỡ một tập ngày khỏi các đợt lễ hiện có (xoá luôn đợt nếu không còn ngày nào). */
export function removeDatesFromRules(
  rules: HolidayPricingRule[],
  datesToRemove: string[],
): { rules: HolidayPricingRule[]; removedCount: number } {
  const rmSet = new Set(datesToRemove);
  let removedCount = 0;
  const nextList: HolidayPricingRule[] = [];
  for (const r of rules) {
    const remaining = r.dates.filter((d) => !rmSet.has(d));
    removedCount += r.dates.length - remaining.length;
    if (remaining.length > 0) {
      nextList.push({ ...r, dates: remaining });
    }
  }
  return { rules: nextList, removedCount };
}

export function validateHolidayPricingDraft(config: HolidayPricingConfig): string[] {
  const errs: string[] = [];
  if (config.rules.length > HOLIDAY_MAX_RULES) {
    errs.push(`Tối đa ${HOLIDAY_MAX_RULES} đợt lễ.`);
  }
  const seenIds = new Set<string>();
  config.rules.forEach((r, i) => {
    const label = r.name.trim() || `Đợt #${i + 1}`;
    if (!r.id.trim()) errs.push(`${label}: thiếu mã đợt.`);
    if (seenIds.has(r.id)) errs.push(`${label}: trùng mã đợt "${r.id}".`);
    seenIds.add(r.id);
    if (!r.name.trim()) errs.push(`Đợt #${i + 1}: tên đợt lễ không được để trống.`);
    if (r.name.trim().length > HOLIDAY_MAX_NAME_LEN) {
      errs.push(`${label}: tên quá dài (tối đa ${HOLIDAY_MAX_NAME_LEN} ký tự).`);
    }
    if (r.dates.length === 0) errs.push(`${label}: cần ít nhất 1 ngày.`);
    if (r.dates.length > HOLIDAY_MAX_DATES_PER_RULE) {
      errs.push(`${label}: tối đa ${HOLIDAY_MAX_DATES_PER_RULE} ngày mỗi đợt.`);
    }
    for (const d of r.dates) {
      if (!isValidIsoDate(d)) errs.push(`${label}: ngày "${d}" không hợp lệ.`);
    }
    if (r.surchargeType === 'AMOUNT') {
      if (!Number.isInteger(r.surchargeValue) || r.surchargeValue < 0 || r.surchargeValue > HOLIDAY_MAX_AMOUNT_VND) {
        errs.push(`${label}: phụ phí cố định phải là số nguyên từ 0 đến ${HOLIDAY_MAX_AMOUNT_VND.toLocaleString('vi-VN')}đ.`);
      }
    } else if (r.surchargeType === 'PERCENT') {
      if (!Number.isFinite(r.surchargeValue) || r.surchargeValue < 0 || r.surchargeValue > HOLIDAY_MAX_PERCENT) {
        errs.push(`${label}: phần trăm tăng phải từ 0% đến ${HOLIDAY_MAX_PERCENT}%.`);
      }
    }
  });
  return errs;
}

export function serializeHolidayPricingConfig(
  version: number,
  config: HolidayPricingConfig,
): string {
  return JSON.stringify({
    version,
    defaultStackWithWeekend: config.defaultStackWithWeekend,
    rules: config.rules.map((r) => ({
      id: r.id,
      name: r.name.trim(),
      dates: Array.from(new Set(r.dates)).sort(),
      surchargeType: r.surchargeType,
      surchargeValue: r.surchargeType === 'OFF' ? 0 : r.surchargeValue,
      ...(r.stackWithWeekend !== undefined ? { stackWithWeekend: r.stackWithWeekend } : {}),
      enabled: r.enabled,
    })),
  });
}

export function createHolidayRuleId(): string {
  return `hd-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}
