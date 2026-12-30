'use client';

import * as React from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';
import {
  AlertTriangle,
  Calculator,
  CalendarDays,
  CalendarRange,
  Check,
  ChevronLeft,
  ChevronRight,
  Eraser,
  Loader2,
  MousePointerClick,
  Pencil,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { getHolidayPricing, saveHolidayPricing, updateSystemConfig } from '@/lib/api';
import {
  HOLIDAY_MAX_AMOUNT_VND,
  HOLIDAY_MAX_PERCENT,
  createHolidayRuleId,
  expandDateRange,
  findMatchingHolidayRule,
  formatDateRangesSummary,
  formatShortVnDate,
  formatSurchargeBadge,
  getMonthCalendarCells,
  getUpcomingLibraryHolidayPresets,
  getVnTodayIso,
  groupLibraryHolidaysIntoPresets,
  isValidIsoDate,
  isWeekendIsoDate,
  removeDatesFromRules,
  resolveHolidayAndWeekendSurcharge,
  upsertHolidayRuleCleanly,
  validateHolidayPricingDraft,
  type HolidayPricingConfig,
  type HolidayPricingResponse,
  type HolidayPricingRule,
  type HolidaySurchargeType,
} from '@/lib/holiday-pricing';

const WEEKDAY_HEADERS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] as const;
const AMOUNT_PRESETS = [20_000, 30_000, 50_000, 100_000, 150_000] as const;
const PERCENT_PRESETS = [10, 15, 20, 30, 50] as const;

const vnd = (n: number) => `${Math.round(n).toLocaleString('vi-VN')}đ`;

type SelectMode = 'multi' | 'range';
type WeekendPolicy = 'default' | 'no-stack' | 'stack';
type RuleFilter = 'all' | 'upcoming' | 'past';
type PreviewService = 'CARPOOL' | 'RIDE' | 'DELIVERY';

export function HolidayPricingManager() {
  const { toast } = useToast();
  const todayIso = React.useMemo(() => getVnTodayIso(), []);
  const initialYear = Number(todayIso.slice(0, 4));
  const initialMonth0 = Number(todayIso.slice(5, 7)) - 1;

  const [loaded, setLoaded] = React.useState<HolidayPricingResponse | null>(null);
  const [draft, setDraft] = React.useState<HolidayPricingConfig | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [confirmOpen, setConfirmOpen] = React.useState(false);

  // Sửa nhanh phụ phí lễ mặc định (PRICING_HOLIDAY_SURCHARGE) ngay tại chỗ
  const [editingDefaultAmt, setEditingDefaultAmt] = React.useState(false);
  const [defaultAmtInput, setDefaultAmtInput] = React.useState('');
  const [savingDefaultAmt, setSavingDefaultAmt] = React.useState(false);

  // Trạng thái lịch tháng đang xem
  const [viewYear, setViewYear] = React.useState(initialYear);
  const [viewMonth0, setViewMonth0] = React.useState(initialMonth0);
  const [selectMode, setSelectMode] = React.useState<SelectMode>('multi');
  const [selectedDates, setSelectedDates] = React.useState<string[]>([]);
  const [rangeAnchor, setRangeAnchor] = React.useState<string | null>(null);
  const [quickFrom, setQuickFrom] = React.useState('');
  const [quickTo, setQuickTo] = React.useState('');

  // Form áp mức tăng cho các ngày đang chọn (hoặc sửa 1 đợt)
  const [editingRuleId, setEditingRuleId] = React.useState<string | null>(null);
  const [ruleName, setRuleName] = React.useState('');
  const [surchargeType, setSurchargeType] = React.useState<HolidaySurchargeType>('AMOUNT');
  const [surchargeInput, setSurchargeInput] = React.useState('50000');
  const [weekendPolicy, setWeekendPolicy] = React.useState<WeekendPolicy>('default');

  // Lọc danh sách đợt lễ
  const [ruleFilter, setRuleFilter] = React.useState<RuleFilter>('all');

  // Bộ xem thử giá trực tiếp
  const [previewDate, setPreviewDate] = React.useState(todayIso);
  const [previewService, setPreviewService] = React.useState<PreviewService>('CARPOOL');
  const [previewSeats, setPreviewSeats] = React.useState('1');
  const [previewBaseFare, setPreviewBaseFare] = React.useState('250000');

  // Lưu cache ngày lễ thư viện theo từng năm đã tải (khi đổi năm khác phạm vi ±1 năm)
  const loadedYearsRef = React.useRef<Set<number>>(new Set());

  const load = React.useCallback(
    async (targetYear?: number, preserveDraft = false) => {
      if (!preserveDraft) setLoading(true);
      try {
        const y = targetYear ?? viewYear;
        const r = await getHolidayPricing(y);
        loadedYearsRef.current.add(y - 1);
        loadedYearsRef.current.add(y);
        loadedYearsRef.current.add(y + 1);
        setLoaded((prev) => {
          if (!prev || !preserveDraft) return r;
          // Hợp nhất libraryHolidays khi chỉ đổi năm xem lịch mà vẫn giữ nguyên draft đang sửa
          const map = new Map(prev.libraryHolidays.map((h) => [h.date, h]));
          for (const h of r.libraryHolidays) map.set(h.date, h);
          return {
            ...prev,
            libraryHolidays: Array.from(map.values()).sort((a, b) => a.date.localeCompare(b.date)),
          };
        });
        if (!preserveDraft) {
          setDraft(structuredClone(r.config));
          setDefaultAmtInput(String(r.defaultHolidaySurcharge));
        }
      } catch (e) {
        toast({
          variant: 'destructive',
          title: 'Không tải được lịch giá ngày lễ',
          description: e instanceof Error ? e.message : undefined,
        });
      } finally {
        if (!preserveDraft) setLoading(false);
      }
    },
    [toast, viewYear],
  );

  React.useEffect(() => {
    void load(initialYear, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Nếu admin chuyển sang năm ngoài bộ năm đã tải, tự nạp thêm libraryHolidays mà không mất draft
  React.useEffect(() => {
    if (!loaded) return;
    if (!loadedYearsRef.current.has(viewYear)) {
      void load(viewYear, true);
    }
  }, [viewYear, loaded, load]);

  const libraryByDate = React.useMemo(() => {
    const m = new Map<string, string>();
    for (const h of loaded?.libraryHolidays ?? []) m.set(h.date, h.name);
    return m;
  }, [loaded?.libraryHolidays]);

  const legacyExtraSet = React.useMemo(
    () => new Set(loaded?.legacyExtraHolidayDates ?? []),
    [loaded?.legacyExtraHolidayDates],
  );

  const showingFutureYear = viewYear > initialYear;
  const quickHolidayPresets = React.useMemo(() => {
    const list = loaded?.libraryHolidays ?? [];
    if (showingFutureYear) {
      return groupLibraryHolidaysIntoPresets(list, viewYear);
    }
    return getUpcomingLibraryHolidayPresets(list, todayIso, 5);
  }, [loaded?.libraryHolidays, showingFutureYear, viewYear, todayIso]);

  const selectedSet = React.useMemo(() => new Set(selectedDates), [selectedDates]);

  const draftErrors = React.useMemo(
    () => (draft ? validateHolidayPricingDraft(draft) : []),
    [draft],
  );
  const dirty = !!loaded && !!draft && JSON.stringify(loaded.config) !== JSON.stringify(draft);

  const calendarCells = React.useMemo(
    () => getMonthCalendarCells(viewYear, viewMonth0),
    [viewYear, viewMonth0],
  );

  // Tự gợi ý tên đợt khi chọn ngày mới (nếu không đang sửa đợt sẵn có và chưa gõ tên)
  const suggestNameForDates = React.useCallback(
    (dates: string[]): string => {
      if (dates.length === 0) return '';
      const libNames = Array.from(
        new Set(dates.map((d) => libraryByDate.get(d)).filter((x): x is string => Boolean(x))),
      );
      if (libNames.some((n) => /tết nguyên đán/i.test(n))) {
        return `Tết Nguyên Đán ${dates[0].slice(0, 4)}`;
      }
      if (libNames.length > 0) {
        return `${libNames[0]} ${dates[0].slice(0, 4)}`;
      }
      return `Đợt lễ ${formatDateRangesSummary(dates)}`;
    },
    [libraryByDate],
  );

  const navigateMonth = (delta: number) => {
    const dt = new Date(Date.UTC(viewYear, viewMonth0 + delta, 1));
    setViewYear(dt.getUTCFullYear());
    setViewMonth0(dt.getUTCMonth());
  };

  const jumpToIsoDate = (iso: string) => {
    if (!isValidIsoDate(iso)) return;
    setViewYear(Number(iso.slice(0, 4)));
    setViewMonth0(Number(iso.slice(5, 7)) - 1);
  };

  const handleDayClick = (iso: string, shiftKey: boolean) => {
    setPreviewDate(iso);

    // Nếu bấm Shift+Click hoặc đang ở chế độ chọn khoảng có mốc bắt đầu
    if ((selectMode === 'range' && rangeAnchor) || (shiftKey && rangeAnchor)) {
      const expanded = expandDateRange(rangeAnchor, iso);
      setSelectedDates((prev) => {
        const next = selectMode === 'range' ? expanded : Array.from(new Set([...prev, ...expanded])).sort();
        if (!editingRuleId && !ruleName.trim()) {
          setRuleName(suggestNameForDates(next));
        }
        return next;
      });
      setRangeAnchor(null);
      return;
    }

    if (selectMode === 'range') {
      setRangeAnchor(iso);
      setSelectedDates([iso]);
      if (!editingRuleId) {
        const matched = draft ? findMatchingHolidayRule(draft, iso) : null;
        if (matched) {
          setRuleName(matched.name);
        } else {
          setRuleName(suggestNameForDates([iso]));
        }
      }
      return;
    }

    // Chế độ chọn nhiều ngày rời rạc (toggle từng ngày)
    setRangeAnchor(iso);
    setSelectedDates((prev) => {
      const exists = prev.includes(iso);
      const next = exists ? prev.filter((d) => d !== iso) : [...prev, iso].sort();
      if (!editingRuleId) {
        if (next.length === 1) {
          const matched = draft ? findMatchingHolidayRule(draft, next[0]) : null;
          if (matched) {
            setRuleName(matched.name);
            setSurchargeType(matched.surchargeType);
            setSurchargeInput(matched.surchargeType === 'OFF' ? '0' : String(matched.surchargeValue));
            setWeekendPolicy(
              matched.stackWithWeekend === undefined
                ? 'default'
                : matched.stackWithWeekend
                  ? 'stack'
                  : 'no-stack',
            );
          } else {
            setRuleName(suggestNameForDates(next));
          }
        } else if (next.length === 0) {
          setRuleName('');
        } else if (!ruleName.trim()) {
          setRuleName(suggestNameForDates(next));
        }
      }
      return next;
    });
  };

  const handleApplyQuickRange = () => {
    if (!isValidIsoDate(quickFrom) || !isValidIsoDate(quickTo)) {
      toast({
        variant: 'destructive',
        title: 'Khoảng ngày chưa hợp lệ',
        description: 'Vui lòng chọn cả "Từ ngày" và "Đến ngày".',
      });
      return;
    }
    const expanded = expandDateRange(quickFrom, quickTo);
    setSelectedDates(expanded);
    setRangeAnchor(null);
    jumpToIsoDate(expanded[0]);
    setPreviewDate(expanded[0]);
    if (!editingRuleId) {
      setRuleName(suggestNameForDates(expanded));
    }
  };

  const handleSelectPreset = (dates: string[], label: string) => {
    setEditingRuleId(null);
    setSelectedDates(dates);
    setRangeAnchor(null);
    jumpToIsoDate(dates[0]);
    setPreviewDate(dates[0]);
    const targetYear = (dates[dates.length - 1] ?? dates[0]).slice(0, 4);
    setRuleName(`${label.replace(/\s*\([^)]*\)\s*$/, '')} ${targetYear}`);
  };

  const loadRuleIntoEditor = (rule: HolidayPricingRule) => {
    setEditingRuleId(rule.id);
    setSelectedDates([...rule.dates]);
    setRangeAnchor(null);
    setRuleName(rule.name);
    setSurchargeType(rule.surchargeType);
    setSurchargeInput(rule.surchargeType === 'OFF' ? '0' : String(rule.surchargeValue));
    setWeekendPolicy(
      rule.stackWithWeekend === undefined
        ? 'default'
        : rule.stackWithWeekend
          ? 'stack'
          : 'no-stack',
    );
    if (rule.dates[0]) {
      jumpToIsoDate(rule.dates[0]);
      setPreviewDate(rule.dates[0]);
    }
  };

  const resetSelection = () => {
    setEditingRuleId(null);
    setSelectedDates([]);
    setRangeAnchor(null);
    setRuleName('');
  };

  const handleApplyRuleToSelected = () => {
    if (!draft) return;
    if (selectedDates.length === 0) {
      toast({
        variant: 'destructive',
        title: 'Chưa chọn ngày nào',
        description: 'Hãy chọn ít nhất 1 ngày trên lịch hoặc dùng ô "Từ ngày – Đến ngày".',
      });
      return;
    }

    const finalName = ruleName.trim() || suggestNameForDates(selectedDates);
    let parsedValue = 0;
    if (surchargeType === 'AMOUNT') {
      const cleaned = surchargeInput.replace(/[.,\s]/g, '');
      const n = Number(cleaned);
      if (!Number.isInteger(n) || n < 0 || n > HOLIDAY_MAX_AMOUNT_VND) {
        toast({
          variant: 'destructive',
          title: 'Số tiền không hợp lệ',
          description: `Nhập số nguyên đồng từ 0 đến ${HOLIDAY_MAX_AMOUNT_VND.toLocaleString('vi-VN')}đ.`,
        });
        return;
      }
      parsedValue = n;
    } else if (surchargeType === 'PERCENT') {
      const n = Number(surchargeInput.trim().replace(',', '.'));
      if (!Number.isFinite(n) || n < 0 || n > HOLIDAY_MAX_PERCENT) {
        toast({
          variant: 'destructive',
          title: 'Phần trăm không hợp lệ',
          description: `Nhập số từ 0% đến ${HOLIDAY_MAX_PERCENT}%.`,
        });
        return;
      }
      parsedValue = Math.round(n * 100) / 100;
    }

    const existingRule = editingRuleId ? draft.rules.find((r) => r.id === editingRuleId) : undefined;
    const nextRule: HolidayPricingRule = {
      id: editingRuleId ?? createHolidayRuleId(),
      name: finalName,
      dates: [...selectedDates].sort(),
      surchargeType,
      surchargeValue: parsedValue,
      ...(weekendPolicy === 'default' ? {} : { stackWithWeekend: weekendPolicy === 'stack' }),
      enabled: existingRule ? existingRule.enabled : true,
    };

    const res = upsertHolidayRuleCleanly(draft.rules, nextRule);
    setDraft({ ...draft, rules: res.rules });

    const movedHint =
      res.movedDateCount > 0
        ? ` Đã chuyển ${res.movedDateCount} ngày trùng từ đợt cũ sang đợt này.`
        : '';
    toast({
      title: editingRuleId ? `Đã cập nhật đợt "${finalName}"` : `Đã áp dụng cho ${selectedDates.length} ngày`,
      description: `${formatSurchargeBadge(surchargeType, parsedValue)}.${movedHint} Bấm "Lưu lịch ngày lễ" để có hiệu lực.`,
    });
    resetSelection();
  };

  const handleRemoveSelectedDatesFromRules = () => {
    if (!draft || selectedDates.length === 0) return;
    const res = removeDatesFromRules(draft.rules, selectedDates);
    if (res.removedCount === 0) {
      toast({ description: 'Các ngày đang chọn chưa có quy tắc riêng nào.' });
      return;
    }
    setDraft({ ...draft, rules: res.rules });
    toast({
      title: `Đã gỡ cấu hình riêng của ${res.removedCount} ngày`,
      description: 'Các ngày lễ mặc định VN (nếu có) sẽ quay lại dùng mức mặc định. Bấm "Lưu lịch ngày lễ" để áp dụng.',
    });
    resetSelection();
  };

  const handleToggleRuleEnabled = (id: string, enabled: boolean) => {
    if (!draft) return;
    setDraft({
      ...draft,
      rules: draft.rules.map((r) => (r.id === id ? { ...r, enabled } : r)),
    });
  };

  const handleDeleteRule = (id: string) => {
    if (!draft) return;
    setDraft({ ...draft, rules: draft.rules.filter((r) => r.id !== id) });
    if (editingRuleId === id) resetSelection();
  };

  const handleSave = async () => {
    if (!loaded || !draft) return;
    setSaving(true);
    try {
      await saveHolidayPricing(loaded.version, draft);
      toast({
        title: 'Đã lưu lịch giá ngày lễ',
        description: 'Mức phụ phí mới đã có hiệu lực ngay cho các báo giá mới.',
      });
      setConfirmOpen(false);
      await load(viewYear, false);
    } catch (e) {
      toast({
        variant: 'destructive',
        title: 'Không lưu được lịch ngày lễ',
        description: e instanceof Error ? e.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveDefaultHolidaySurcharge = async () => {
    const cleaned = defaultAmtInput.replace(/[.,\s]/g, '');
    const n = Number(cleaned);
    if (!Number.isInteger(n) || n < 0 || n > HOLIDAY_MAX_AMOUNT_VND) {
      toast({
        variant: 'destructive',
        title: 'Mức phụ phí mặc định không hợp lệ',
        description: `Nhập số nguyên đồng từ 0 đến ${HOLIDAY_MAX_AMOUNT_VND.toLocaleString('vi-VN')}đ.`,
      });
      return;
    }
    setSavingDefaultAmt(true);
    try {
      await updateSystemConfig(
        'PRICING_HOLIDAY_SURCHARGE',
        String(n),
        'Phụ phí ngày lễ mặc định (VND)',
      );
      setLoaded((prev) => (prev ? { ...prev, defaultHolidaySurcharge: n } : prev));
      setEditingDefaultAmt(false);
      toast({
        title: 'Đã cập nhật phụ phí lễ mặc định',
        description: `Mức mặc định mới: ${vnd(n)}.`,
      });
    } catch (e) {
      toast({
        variant: 'destructive',
        title: 'Không lưu được phụ phí mặc định',
        description: e instanceof Error ? e.message : undefined,
      });
    } finally {
      setSavingDefaultAmt(false);
    }
  };

  // Xem thử giá trực tiếp (dùng đúng hàm resolveHolidayAndWeekendSurcharge của backend)
  const previewResult = React.useMemo(() => {
    if (!draft || !loaded || !isValidIsoDate(previewDate)) return null;
    const baseFare = Math.max(0, Number(previewBaseFare.replace(/[.,\s]/g, '')) || 0);
    const seats = previewService === 'CARPOOL' ? Math.max(1, Math.min(7, Number(previewSeats) || 1)) : 1;
    const isWeekend = isWeekendIsoDate(previewDate);
    const isLibraryHoliday = libraryByDate.has(previewDate);
    const isLegacyExtraHoliday = legacyExtraSet.has(previewDate);

    const resolved = resolveHolidayAndWeekendSurcharge({
      vnDate: previewDate,
      isWeekend,
      isLibraryHoliday,
      isLegacyExtraHoliday,
      holidayConfig: draft,
      defaultHolidaySurcharge: loaded.defaultHolidaySurcharge,
      defaultWeekendSurcharge: loaded.defaultWeekendSurcharge,
      transportPrice: baseFare,
      seatMultiplier: seats,
      roundPercentToThousand: previewService !== 'DELIVERY',
    });

    const subtotal = baseFare + resolved.holidaySurcharge + resolved.weekendSurcharge;
    const vatPercent = previewDate <= '2026-12-31' ? 8 : 10;
    const withVat = Math.round(subtotal * (1 + vatPercent / 100));
    return {
      ...resolved,
      isWeekend,
      isLibraryHoliday,
      libraryName: libraryByDate.get(previewDate) ?? null,
      baseFare,
      seats,
      subtotal,
      vatPercent,
      withVat,
    };
  }, [draft, loaded, previewDate, previewBaseFare, previewService, previewSeats, libraryByDate, legacyExtraSet]);

  // Danh sách ngày lễ cũ chưa được phủ bởi quy tắc bật mới
  const uncoveredLegacyDates = React.useMemo(() => {
    if (!draft || !loaded) return [];
    return loaded.legacyExtraHolidayDates.filter((d) => !findMatchingHolidayRule(draft, d));
  }, [draft, loaded]);

  // Quy tắc khớp với ngày đơn đang chọn (nếu chọn đúng 1 ngày)
  const singleSelectedDate = selectedDates.length === 1 ? selectedDates[0] : null;
  const singleMatchedRule = React.useMemo(
    () => (singleSelectedDate && draft ? findMatchingHolidayRule(draft, singleSelectedDate) : null),
    [singleSelectedDate, draft],
  );

  const filteredRules = React.useMemo(() => {
    if (!draft) return [];
    return draft.rules.filter((r) => {
      const lastDate = r.dates[r.dates.length - 1] ?? '';
      if (ruleFilter === 'upcoming') return lastDate >= todayIso;
      if (ruleFilter === 'past') return lastDate < todayIso;
      return true;
    });
  }, [draft, ruleFilter, todayIso]);

  if (loading && !draft) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
      </div>
    );
  }

  if (!draft || !loaded) {
    return (
      <Button variant="outline" onClick={() => void load(viewYear, false)}>
        <RefreshCw className="mr-2 h-4 w-4" /> Tải lại lịch giá ngày lễ
      </Button>
    );
  }

  const enabledRulesCount = draft.rules.filter((r) => r.enabled).length;
  const totalConfiguredDates = new Set(
    draft.rules.filter((r) => r.enabled).flatMap((r) => r.dates),
  ).size;

  return (
    <div className="space-y-4">
      {loaded.source === 'invalid' && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Cấu hình lịch lễ đang lưu bị hỏng — hệ thống đang dùng mặc định</AlertTitle>
          <AlertDescription>{loaded.reason}. Hãy thiết lập lại và bấm Lưu để ghi đè bản đúng.</AlertDescription>
        </Alert>
      )}

      {/* Thanh tổng quan & cấu hình mặc định */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg">
                <CalendarDays className="h-5 w-5 text-primary" />
                Lịch giá ngày lễ thông minh
              </CardTitle>
              <CardDescription>
                Chọn trực tiếp 1 ngày, nhiều ngày hoặc kéo chọn cả khoảng ngày lễ trên lịch để đặt phụ phí riêng (+đ, +% hoặc tắt phụ phí). Áp theo ngày khởi hành (giờ Việt Nam).
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {dirty && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setDraft(structuredClone(loaded.config));
                    resetSelection();
                  }}
                  disabled={saving}
                >
                  <Undo2 className="mr-1.5 h-4 w-4" />
                  Hoàn tác
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                disabled={!dirty || draftErrors.length > 0 || saving}
                onClick={() => setConfirmOpen(true)}
              >
                {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}
                Lưu lịch ngày lễ{dirty ? ' *' : ''}
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 pt-0">
          <div className="grid gap-3 md:grid-cols-3">
            {/* Phụ phí lễ mặc định */}
            <div className="rounded-lg border bg-muted/30 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  Phụ phí lễ VN mặc định
                </span>
                {!editingDefaultAmt && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-6 px-2 text-xs"
                    onClick={() => {
                      setDefaultAmtInput(String(loaded.defaultHolidaySurcharge));
                      setEditingDefaultAmt(true);
                    }}
                  >
                    <Pencil className="mr-1 h-3 w-3" />
                    Sửa
                  </Button>
                )}
              </div>
              {editingDefaultAmt ? (
                <div className="mt-1.5 flex items-center gap-1.5">
                  <Input
                    type="text"
                    inputMode="numeric"
                    value={defaultAmtInput}
                    onChange={(e) => setDefaultAmtInput(e.target.value)}
                    aria-label="Phụ phí lễ mặc định (VND)"
                    className="h-8 text-sm tabular-nums"
                    disabled={savingDefaultAmt}
                  />
                  <Button
                    type="button"
                    size="sm"
                    className="h-8 px-2.5"
                    disabled={savingDefaultAmt}
                    onClick={() => void handleSaveDefaultHolidaySurcharge()}
                  >
                    {savingDefaultAmt ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-8 px-2"
                    disabled={savingDefaultAmt}
                    onClick={() => setEditingDefaultAmt(false)}
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ) : (
                <div className="mt-1 text-base font-semibold tabular-nums">
                  +{vnd(loaded.defaultHolidaySurcharge)}
                  <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                    / ghế ghép · / chuyến bao xe
                  </span>
                </div>
              )}
              <p className="mt-1 text-[11px] text-muted-foreground">
                Áp cho các ngày lễ VN mặc định chưa đặt mức riêng.
              </p>
            </div>

            {/* Phụ phí cuối tuần tham chiếu + nút gạt cộng dồn */}
            <div className="rounded-lg border bg-muted/30 p-3 md:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <Label htmlFor="holiday-stack-weekend" className="text-sm font-medium cursor-pointer">
                    Cộng dồn phụ phí cuối tuần (+{vnd(loaded.defaultWeekendSurcharge)}) khi lễ rơi vào T7 / CN
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    {draft.defaultStackWithWeekend
                      ? 'Đang BẬT: ngày lễ rơi vào Thứ 7 / Chủ nhật sẽ cộng CẢ phụ phí lễ lẫn phụ phí cuối tuần.'
                      : 'Đang TẮT (khuyến nghị): ngày lễ rơi vào Thứ 7 / Chủ nhật chỉ tính phụ phí lễ, không cộng thêm phụ phí cuối tuần.'}
                  </p>
                </div>
                <Switch
                  id="holiday-stack-weekend"
                  checked={draft.defaultStackWithWeekend}
                  onCheckedChange={(checked) =>
                    setDraft((prev) => (prev ? { ...prev, defaultStackWithWeekend: checked } : prev))
                  }
                />
              </div>
            </div>
          </div>

          {uncoveredLegacyDates.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50/70 px-3 py-2 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              <span>
                Đang có <strong>{uncoveredLegacyDates.length} ngày lễ thêm tay cũ</strong> từ{' '}
                <code className="font-mono">PRICING_EXTRA_HOLIDAY_DATES</code> ({formatDateRangesSummary(uncoveredLegacyDates)}) — vẫn đang áp mức mặc định +{vnd(loaded.defaultHolidaySurcharge)}.
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 text-xs bg-background"
                onClick={() => {
                  setEditingRuleId(null);
                  setSelectedDates(uncoveredLegacyDates);
                  jumpToIsoDate(uncoveredLegacyDates[0]);
                  setRuleName('Ngày lễ thêm tay');
                }}
              >
                Chọn {uncoveredLegacyDates.length} ngày cũ để đặt mức riêng
              </Button>
            </div>
          )}

          {draftErrors.length > 0 && (
            <Alert variant="destructive">
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>Có lỗi trong cấu hình chưa lưu</AlertTitle>
              <AlertDescription>
                <ul className="list-disc pl-4 text-xs">
                  {draftErrors.slice(0, 5).map((e, i) => (
                    <li key={i}>{e}</li>
                  ))}
                </ul>
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      {/* Khu vực chính: Lịch chọn ngày (trái) + Bảng áp dụng mức tăng (phải) */}
      <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
        {/* CỘT TRÁI: Lịch tương tác */}
        <Card>
          <CardHeader className="pb-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => navigateMonth(-1)}
                  aria-label="Tháng trước"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <div className="min-w-[140px] text-center font-semibold">
                  Tháng {viewMonth0 + 1} / {viewYear}
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="h-8 w-8"
                  onClick={() => navigateMonth(1)}
                  aria-label="Tháng sau"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 text-xs"
                  onClick={() => jumpToIsoDate(todayIso)}
                >
                  Hôm nay
                </Button>
              </div>

              {/* Chọn chế độ click trên lịch */}
              <div className="flex items-center gap-1 rounded-md border bg-muted/40 p-0.5">
                <Button
                  type="button"
                  size="sm"
                  variant={selectMode === 'multi' ? 'default' : 'ghost'}
                  className="h-7 px-2.5 text-xs gap-1"
                  onClick={() => {
                    setSelectMode('multi');
                    setRangeAnchor(null);
                  }}
                >
                  <MousePointerClick className="h-3.5 w-3.5" />
                  Chọn nhiều ngày
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={selectMode === 'range' ? 'default' : 'ghost'}
                  className="h-7 px-2.5 text-xs gap-1"
                  onClick={() => {
                    setSelectMode('range');
                    setRangeAnchor(null);
                  }}
                >
                  <CalendarRange className="h-3.5 w-3.5" />
                  Chọn khoảng ngày
                </Button>
              </div>
            </div>

            {/* Chọn khoảng xuyên tháng bằng 2 ô date picker */}
            <div className="flex flex-wrap items-end gap-2 rounded-md border bg-muted/20 p-2.5">
              <div className="flex-1 min-w-[130px] space-y-1">
                <Label htmlFor="holiday-range-from" className="text-[11px] text-muted-foreground">
                  Từ ngày
                </Label>
                <Input
                  id="holiday-range-from"
                  type="date"
                  value={quickFrom}
                  onChange={(e) => setQuickFrom(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
              <div className="flex-1 min-w-[130px] space-y-1">
                <Label htmlFor="holiday-range-to" className="text-[11px] text-muted-foreground">
                  Đến ngày
                </Label>
                <Input
                  id="holiday-range-to"
                  type="date"
                  value={quickTo}
                  onChange={(e) => setQuickTo(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="h-8 text-xs"
                onClick={handleApplyQuickRange}
              >
                Chọn khoảng
              </Button>
            </div>

            {/* Nút chọn nhanh dịp lễ VN sắp tới (hoặc theo năm tương lai đang xem) */}
            {quickHolidayPresets.length > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                  <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                  {showingFutureYear
                    ? `Chọn nhanh dịp lễ VN năm ${viewYear}:`
                    : 'Chọn nhanh dịp lễ VN sắp tới:'}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {quickHolidayPresets.map((p) => (
                    <Button
                      key={p.firstDate}
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 px-2 text-xs font-normal"
                      onClick={() => handleSelectPreset(p.dates, p.label)}
                    >
                      {p.label}
                    </Button>
                  ))}
                </div>
              </div>
            )}
          </CardHeader>

          <CardContent className="space-y-3">
            {selectMode === 'range' && rangeAnchor && (
              <div className="rounded-md bg-primary/10 px-3 py-1.5 text-xs text-primary">
                Đã chọn ngày bắt đầu <strong>{formatShortVnDate(rangeAnchor)}</strong> — bấm tiếp vào ngày kết thúc để bôi chọn cả khoảng.
              </div>
            )}

            {/* Lưới lịch 7 cột T2..CN */}
            <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold text-muted-foreground">
              {WEEKDAY_HEADERS.map((h, i) => (
                <div key={h} className={cn('py-1', i >= 5 && 'text-rose-600 dark:text-rose-400')}>
                  {h}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {calendarCells.map((cell) => {
                const isSelected = selectedSet.has(cell.iso);
                const isToday = cell.iso === todayIso;
                const matchedRule = findMatchingHolidayRule(draft, cell.iso);
                const libName = libraryByDate.get(cell.iso);
                const isLegacy = legacyExtraSet.has(cell.iso);

                let pillText: string | null = null;
                let pillClass = '';
                let tooltip = formatShortVnDate(cell.iso);
                if (matchedRule) {
                  pillText = formatSurchargeBadge(matchedRule.surchargeType, matchedRule.surchargeValue, true);
                  pillClass =
                    matchedRule.surchargeType === 'OFF'
                      ? 'bg-slate-200 text-slate-700 line-through dark:bg-slate-800 dark:text-slate-300'
                      : 'bg-orange-500 text-white dark:bg-orange-600';
                  tooltip = `${formatShortVnDate(cell.iso)} · ${matchedRule.name}: ${formatSurchargeBadge(matchedRule.surchargeType, matchedRule.surchargeValue)}`;
                } else if (libName) {
                  pillText = 'Lễ VN';
                  pillClass = 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200';
                  tooltip = `${formatShortVnDate(cell.iso)} · ${libName} (mặc định +${vnd(loaded.defaultHolidaySurcharge)})`;
                } else if (isLegacy) {
                  pillText = 'Lễ cũ';
                  pillClass = 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200';
                  tooltip = `${formatShortVnDate(cell.iso)} · Ngày lễ cũ (+${vnd(loaded.defaultHolidaySurcharge)})`;
                }

                return (
                  <button
                    key={cell.iso}
                    type="button"
                    title={tooltip}
                    aria-label={tooltip}
                    aria-pressed={isSelected}
                    onClick={(e) => handleDayClick(cell.iso, e.shiftKey)}
                    className={cn(
                      'relative flex min-h-[60px] flex-col items-center justify-between rounded-md border p-1.5 text-left transition-colors',
                      !cell.inMonth && 'opacity-40 bg-muted/20',
                      cell.inMonth && cell.isWeekend && 'bg-rose-50/40 dark:bg-rose-950/15',
                      cell.inMonth && !cell.isWeekend && 'bg-background hover:bg-muted/50',
                      matchedRule && matchedRule.surchargeType !== 'OFF' && cell.inMonth && 'border-orange-300 bg-orange-50/50 dark:border-orange-800 dark:bg-orange-950/20',
                      !matchedRule && libName && cell.inMonth && 'border-blue-200 bg-blue-50/40 dark:border-blue-900 dark:bg-blue-950/20',
                      isSelected && 'ring-2 ring-primary border-primary bg-primary/10 dark:bg-primary/20',
                    )}
                  >
                    <span
                      className={cn(
                        'flex h-6 w-6 items-center justify-center rounded-full text-xs font-medium tabular-nums',
                        cell.isWeekend && 'text-rose-600 dark:text-rose-400',
                        isToday && 'bg-primary text-primary-foreground font-bold',
                      )}
                    >
                      {cell.day}
                    </span>
                    {pillText ? (
                      <span
                        className={cn(
                          'w-full truncate rounded px-1 py-0.5 text-center text-[10px] font-semibold leading-tight',
                          pillClass,
                        )}
                      >
                        {pillText}
                      </span>
                    ) : (
                      <span className="h-[18px]" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Chú thích màu */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t pt-2.5 text-[11px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-orange-500" />
                Đợt lễ có mức tăng riêng
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-blue-200 border border-blue-400" />
                Lễ VN mặc định (+{vnd(loaded.defaultHolidaySurcharge)})
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-slate-300" />
                Đã tắt phụ phí (0đ)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm ring-2 ring-primary bg-primary/15" />
                Đang chọn ({selectedDates.length})
              </span>
            </div>
          </CardContent>
        </Card>

        {/* CỘT PHẢI: Thiết lập mức tăng cho các ngày đã chọn */}
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-base">
                  {editingRuleId
                    ? 'Chỉnh sửa đợt lễ'
                    : selectedDates.length > 0
                      ? `Thiết lập cho ${selectedDates.length} ngày đã chọn`
                      : 'Chọn ngày trên lịch để đặt giá'}
                </CardTitle>
                {selectedDates.length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs"
                    onClick={resetSelection}
                  >
                    Bỏ chọn
                  </Button>
                )}
              </div>
              <CardDescription>
                {selectedDates.length > 0
                  ? formatDateRangesSummary(selectedDates)
                  : 'Bấm 1 ngày, bấm nhiều ngày rời rạc, giữ Shift+Click, hoặc chọn chế độ "Chọn khoảng ngày" bên trái.'}
              </CardDescription>
            </CardHeader>

            <CardContent className="space-y-3.5">
              {selectedDates.length === 0 ? (
                <div className="rounded-lg border border-dashed p-5 text-center text-xs text-muted-foreground space-y-1.5">
                  <CalendarDays className="mx-auto h-7 w-7 opacity-40" />
                  <p className="font-medium text-foreground">Chưa chọn ngày nào</p>
                  <p>
                    Click trực tiếp lên lịch bên trái để chọn 1 ngày hoặc nhiều ngày rồi chọn tăng bao nhiêu (+đ hoặc +%).
                  </p>
                </div>
              ) : (
                <>
                  {/* Hiển thị thông tin ngày đơn nếu đang có quy tắc sẵn */}
                  {singleSelectedDate && !editingRuleId && (singleMatchedRule || libraryByDate.has(singleSelectedDate)) && (
                    <div className="rounded-md border bg-muted/40 p-2.5 text-xs space-y-1.5">
                      {singleMatchedRule ? (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <span>
                              Ngày <strong>{formatShortVnDate(singleSelectedDate)}</strong> đang thuộc đợt{' '}
                              <strong>{singleMatchedRule.name}</strong> ({formatSurchargeBadge(singleMatchedRule.surchargeType, singleMatchedRule.surchargeValue)})
                            </span>
                          </div>
                          {singleMatchedRule.dates.length > 1 && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 text-xs"
                              onClick={() => loadRuleIntoEditor(singleMatchedRule)}
                            >
                              <Pencil className="mr-1 h-3 w-3" />
                              Sửa cả đợt ({singleMatchedRule.dates.length} ngày)
                            </Button>
                          )}
                        </>
                      ) : (
                        <div>
                          <strong>{formatShortVnDate(singleSelectedDate)}</strong> là ngày lễ VN mặc định (
                          <strong>{libraryByDate.get(singleSelectedDate)}</strong>) — đang dùng +{vnd(loaded.defaultHolidaySurcharge)}. Bạn có thể ghi đè mức tăng riêng hoặc chọn <strong>Tắt phụ phí</strong>.
                        </div>
                      )}
                    </div>
                  )}

                  {/* Danh sách chip ngày đang chọn (hiển thị tối đa 12 chip cho gọn) */}
                  <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                    {selectedDates.slice(0, 12).map((d) => (
                      <Badge key={d} variant="secondary" className="gap-1 pr-1 text-[11px] font-normal">
                        {formatShortVnDate(d, selectedDates[0]?.slice(0, 4) !== d.slice(0, 4))}
                        <button
                          type="button"
                          onClick={() => setSelectedDates((prev) => prev.filter((x) => x !== d))}
                          className="rounded-full p-0.5 hover:bg-muted-foreground/20"
                          aria-label={`Bỏ ngày ${d}`}
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </Badge>
                    ))}
                    {selectedDates.length > 12 && (
                      <Badge variant="outline" className="text-[11px]">
                        +{selectedDates.length - 12} ngày nữa
                      </Badge>
                    )}
                  </div>

                  {/* Tên đợt lễ */}
                  <div className="space-y-1.5">
                    <Label htmlFor="holiday-rule-name" className="text-xs">
                      Tên đợt / ghi chú
                    </Label>
                    <Input
                      id="holiday-rule-name"
                      value={ruleName}
                      onChange={(e) => setRuleName(e.target.value)}
                      placeholder="VD: Cao điểm Mùng 1–3 Tết 2027"
                      className="h-9 text-sm"
                    />
                  </div>

                  {/* Kiểu tăng giá */}
                  <div className="space-y-1.5">
                    <Label className="text-xs">Kiểu điều chỉnh giá</Label>
                    <div className="grid grid-cols-3 gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant={surchargeType === 'AMOUNT' ? 'default' : 'outline'}
                        className="h-8 text-xs"
                        onClick={() => {
                          setSurchargeType('AMOUNT');
                          if (surchargeInput === '0' || Number(surchargeInput) <= 300) {
                            setSurchargeInput('50000');
                          }
                        }}
                      >
                        + Số tiền (đ)
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={surchargeType === 'PERCENT' ? 'default' : 'outline'}
                        className="h-8 text-xs"
                        onClick={() => {
                          setSurchargeType('PERCENT');
                          if (Number(surchargeInput) > 300 || surchargeInput === '0') {
                            setSurchargeInput('20');
                          }
                        }}
                      >
                        + Phần trăm (%)
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={surchargeType === 'OFF' ? 'destructive' : 'outline'}
                        className="h-8 text-xs"
                        onClick={() => {
                          setSurchargeType('OFF');
                          setSurchargeInput('0');
                        }}
                      >
                        Tắt (0đ)
                      </Button>
                    </div>
                  </div>

                  {/* Giá trị tăng + preset nhanh */}
                  {surchargeType !== 'OFF' && (
                    <div className="space-y-2">
                      <Label htmlFor="holiday-rule-value" className="text-xs">
                        {surchargeType === 'AMOUNT' ? 'Số tiền cộng thêm (VND)' : 'Phần trăm tăng thêm (%)'}
                      </Label>
                      <div className="relative flex items-center">
                        <Input
                          id="holiday-rule-value"
                          type="text"
                          inputMode={surchargeType === 'AMOUNT' ? 'numeric' : 'decimal'}
                          value={surchargeInput}
                          onChange={(e) => setSurchargeInput(e.target.value)}
                          className="h-9 pr-10 text-right font-semibold tabular-nums"
                        />
                        <span className="pointer-events-none absolute right-3 text-xs font-medium text-muted-foreground">
                          {surchargeType === 'AMOUNT' ? 'đ' : '%'}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {surchargeType === 'AMOUNT'
                          ? AMOUNT_PRESETS.map((amt) => (
                              <Button
                                key={amt}
                                type="button"
                                variant={Number(surchargeInput) === amt ? 'secondary' : 'outline'}
                                size="sm"
                                className="h-6 px-2 text-[11px]"
                                onClick={() => setSurchargeInput(String(amt))}
                              >
                                +{amt / 1000}k
                              </Button>
                            ))
                          : PERCENT_PRESETS.map((pct) => (
                              <Button
                                key={pct}
                                type="button"
                                variant={Number(surchargeInput) === pct ? 'secondary' : 'outline'}
                                size="sm"
                                className="h-6 px-2 text-[11px]"
                                onClick={() => setSurchargeInput(String(pct))}
                              >
                                +{pct}%
                              </Button>
                            ))}
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        {surchargeType === 'AMOUNT'
                          ? 'Đi ghép: cộng theo từng ghế · Bao xe / Giao hàng: cộng theo chuyến.'
                          : 'Tính % trên giá vận chuyển (đã nhân ghế & giảm ghế nếu ghép), làm tròn nghìn.'}
                      </p>
                    </div>
                  )}

                  {/* Tuỳ chọn cuối tuần cho đợt này */}
                  {surchargeType !== 'OFF' && (
                    <div className="space-y-1.5">
                      <Label className="text-xs">Khi rơi vào Thứ 7 / Chủ nhật</Label>
                      <Select
                        value={weekendPolicy}
                        onValueChange={(v) => setWeekendPolicy(v as WeekendPolicy)}
                      >
                        <SelectTrigger className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="default">
                            Theo mặc định chung ({draft.defaultStackWithWeekend ? 'Cộng dồn cuối tuần' : 'Không cộng dồn cuối tuần'})
                          </SelectItem>
                          <SelectItem value="no-stack">Không cộng dồn phụ phí cuối tuần</SelectItem>
                          <SelectItem value="stack">Cộng dồn cả phụ phí cuối tuần</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  {/* Nút áp dụng */}
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button
                      type="button"
                      className="flex-1"
                      onClick={handleApplyRuleToSelected}
                    >
                      <Check className="mr-1.5 h-4 w-4" />
                      {editingRuleId
                        ? `Cập nhật đợt (${selectedDates.length} ngày)`
                        : `Áp dụng cho ${selectedDates.length} ngày`}
                    </Button>
                    {!editingRuleId && (
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        title="Gỡ cấu hình riêng cho các ngày đang chọn"
                        aria-label="Gỡ cấu hình riêng cho các ngày đang chọn"
                        onClick={handleRemoveSelectedDatesFromRules}
                      >
                        <Eraser className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {/* Khung xem thử tính giá theo ngày */}
          <Card>
            <CardHeader className="pb-2.5">
              <CardTitle className="flex items-center gap-1.5 text-sm">
                <Calculator className="h-4 w-4 text-primary" />
                Xem thử phụ phí theo ngày
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label htmlFor="holiday-preview-date" className="text-[11px]">
                    Ngày khởi hành
                  </Label>
                  <Input
                    id="holiday-preview-date"
                    type="date"
                    value={previewDate}
                    onChange={(e) => setPreviewDate(e.target.value)}
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px]">Dịch vụ</Label>
                  <Select
                    value={previewService}
                    onValueChange={(v) => setPreviewService(v as PreviewService)}
                  >
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="CARPOOL">Đi ghép</SelectItem>
                      <SelectItem value="RIDE">Bao xe</SelectItem>
                      <SelectItem value="DELIVERY">Giao hàng</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="holiday-preview-fare" className="text-[11px]">
                    Giá vận chuyển mẫu (đ)
                  </Label>
                  <Input
                    id="holiday-preview-fare"
                    type="text"
                    inputMode="numeric"
                    value={previewBaseFare}
                    onChange={(e) => setPreviewBaseFare(e.target.value)}
                    className="h-8 text-xs tabular-nums"
                  />
                </div>
                {previewService === 'CARPOOL' && (
                  <div className="space-y-1">
                    <Label htmlFor="holiday-preview-seats" className="text-[11px]">
                      Số ghế ghép
                    </Label>
                    <Select value={previewSeats} onValueChange={setPreviewSeats}>
                      <SelectTrigger id="holiday-preview-seats" className="h-8 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {['1', '2', '3', '4'].map((s) => (
                          <SelectItem key={s} value={s}>
                            {s} ghế
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              </div>

              {previewResult && (
                <div className="rounded-md border bg-muted/30 p-2.5 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <span className="font-medium">
                      {formatShortVnDate(previewDate)}{' '}
                      {previewResult.isWeekend ? '(Cuối tuần)' : '(Ngày trong tuần)'}
                    </span>
                    <Badge
                      variant={
                        previewResult.source === 'NONE' || previewResult.source === 'RULE_OFF'
                          ? 'secondary'
                          : 'default'
                      }
                      className="text-[10px]"
                    >
                      {previewResult.matchedRuleName
                        ? previewResult.matchedRuleName
                        : previewResult.source === 'LIBRARY'
                          ? previewResult.libraryName || 'Lễ VN mặc định'
                          : previewResult.source === 'LEGACY_EXTRA'
                            ? 'Ngày lễ thêm tay cũ'
                            : 'Ngày thường'}
                    </Badge>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Phụ phí ngày lễ:</span>
                    <span className="font-semibold tabular-nums text-orange-600 dark:text-orange-400">
                      +{vnd(previewResult.holidaySurcharge)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Phụ phí cuối tuần:</span>
                    <span className="tabular-nums">
                      +{vnd(previewResult.weekendSurcharge)}
                      {previewResult.weekendSuppressed && (
                        <span className="ml-1 text-[10px] text-emerald-600 dark:text-emerald-400">
                          (đã miễn cộng dồn)
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="flex justify-between border-t pt-1.5 font-semibold">
                    <span>Cước + phụ phí (ước tính gồm VAT {previewResult.vatPercent}%):</span>
                    <span className="tabular-nums">
                      {vnd(previewResult.subtotal)} ({vnd(previewResult.withVat)})
                    </span>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Danh sách các đợt lễ đã cấu hình */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">
                Các đợt tăng giá ngày lễ đã cấu hình ({draft.rules.length})
              </CardTitle>
              <CardDescription>
                Đang bật {enabledRulesCount} đợt, phủ {totalConfiguredDates} ngày riêng. Bấm vào nút Sửa để nạp lại ngày lên lịch chỉnh tiếp.
              </CardDescription>
            </div>
            <div className="flex items-center gap-1 rounded-md border bg-muted/40 p-0.5">
              {(
                [
                  ['all', 'Tất cả'],
                  ['upcoming', 'Sắp tới'],
                  ['past', 'Đã qua'],
                ] as const
              ).map(([k, lbl]) => (
                <Button
                  key={k}
                  type="button"
                  size="sm"
                  variant={ruleFilter === k ? 'default' : 'ghost'}
                  className="h-7 px-2.5 text-xs"
                  onClick={() => setRuleFilter(k)}
                >
                  {lbl}
                </Button>
              ))}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {filteredRules.length === 0 ? (
            <div className="rounded-lg border border-dashed py-8 text-center text-xs text-muted-foreground">
              Chưa có đợt lễ riêng nào{ruleFilter !== 'all' ? ' trong bộ lọc này' : ''}. Các ngày lễ chính thức Việt Nam vẫn tự áp mức mặc định +{vnd(loaded.defaultHolidaySurcharge)}.
            </div>
          ) : (
            <div className="divide-y rounded-lg border">
              {filteredRules.map((rule) => {
                const isPast = (rule.dates[rule.dates.length - 1] ?? '') < todayIso;
                const stackLabel =
                  rule.surchargeType === 'OFF'
                    ? null
                    : rule.stackWithWeekend === undefined
                      ? null
                      : rule.stackWithWeekend
                        ? 'Cộng dồn T7/CN'
                        : 'Không cộng dồn T7/CN';
                return (
                  <div
                    key={rule.id}
                    className={cn(
                      'flex flex-wrap items-center justify-between gap-3 p-3 transition-colors',
                      !rule.enabled && 'opacity-55 bg-muted/20',
                      editingRuleId === rule.id && 'bg-primary/5',
                    )}
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-medium text-sm">{rule.name}</span>
                        <Badge
                          variant={rule.surchargeType === 'OFF' ? 'secondary' : 'default'}
                          className={cn(
                            'text-xs',
                            rule.surchargeType !== 'OFF' && 'bg-orange-500 hover:bg-orange-500 text-white',
                          )}
                        >
                          {formatSurchargeBadge(rule.surchargeType, rule.surchargeValue)}
                        </Badge>
                        <Badge variant="outline" className="text-[11px] font-normal">
                          {rule.dates.length} ngày
                        </Badge>
                        {stackLabel && (
                          <Badge variant="outline" className="text-[11px] font-normal">
                            {stackLabel}
                          </Badge>
                        )}
                        {isPast && (
                          <Badge variant="secondary" className="text-[10px]">
                            Đã qua
                          </Badge>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {formatDateRangesSummary(rule.dates)}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <Switch
                        checked={rule.enabled}
                        onCheckedChange={(on) => handleToggleRuleEnabled(rule.id, on)}
                        aria-label={`Bật/tắt đợt ${rule.name}`}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-8 text-xs"
                        onClick={() => loadRuleIntoEditor(rule)}
                      >
                        <Pencil className="mr-1 h-3.5 w-3.5" />
                        Sửa
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-destructive hover:text-destructive"
                        onClick={() => handleDeleteRule(rule.id)}
                        aria-label={`Xoá đợt ${rule.name}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Xác nhận lưu */}
      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xác nhận lưu lịch giá ngày lễ?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                <p>
                  Thay đổi sẽ có hiệu lực ngay cho các yêu cầu báo giá và đặt chuyến mới (tối đa sau 5 giây cache).
                </p>
                <ul className="list-disc pl-5 text-xs space-y-1 text-foreground">
                  <li>
                    Đang bật <strong>{enabledRulesCount} đợt lễ</strong> (phủ <strong>{totalConfiguredDates} ngày</strong> có mức giá riêng).
                  </li>
                  <li>
                    Khi lễ trùng T7/CN mặc định:{' '}
                    <strong>
                      {draft.defaultStackWithWeekend ? 'Cộng dồn cả phụ phí cuối tuần' : 'Không cộng dồn phụ phí cuối tuần'}
                    </strong>
                    .
                  </li>
                </ul>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={saving}>Huỷ</AlertDialogCancel>
            <AlertDialogAction onClick={() => void handleSave()} disabled={saving}>
              {saving && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Lưu áp dụng ngay
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
