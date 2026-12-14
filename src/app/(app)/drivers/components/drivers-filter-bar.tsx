'use client';

import * as React from 'react';
import { User, Phone, Car, X, Building2, SlidersHorizontal } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Combobox } from '@/components/ui/combobox';
import { useIsMobile } from '@/hooks/use-mobile';
import { cn } from '@/lib/utils';
import { getSurvivingProvinces, getTransportCompanyList } from '@/lib/api';
import type { AdminUnit, TransportCompany } from '@/lib/types';
import { provinceOptionLabel, selectableProvinces } from './driver-provinces';
import { DRIVER_CALL_TYPE_LABEL, DRIVER_CALL_TYPE_ORDER } from '@/lib/cskh-call-labels';
import { DRIVER_ONLINE_LABEL, type DriverOnlineState } from '@/lib/driver-presence';

export type HtxPartnerFilter = '' | 'partner' | 'direct' | 'linked' | 'none';

export type DriverFilters = {
  name: string;
  phone: string;
  plate: string;
  // Mã tỉnh gis (2 số) tài đang hoạt động. '' = tất cả tỉnh.
  provinceCode: string;
  // Free-text search against both registered transportCompany.name and the
  // driver's self-declared customTransportCompanyName.
  transportCompanyName: string;
  // Phân loại partner HTX: '' = tất cả, 'partner' = trực tiếp hoặc liên kết,
  // 'direct' = HTX trực tiếp, 'linked' = HTX liên kết, 'none' = chưa có HTX đối tác.
  htxPartnerType: HtxPartnerFilter;
  // Lọc theo 1 HTX cụ thể (UUID trong transport_company; '' = tất cả HTX).
  htxPartnerCompanyId: string;
  // True = only drivers who self-declared a transport company name but have no
  // confirmed transportCompanyId yet.
  unconfirmedTransportCompany: boolean;
  // CSKH đã gọi điện: '' = tất cả, 'true' = đã gọi, 'false' = chưa gọi.
  csCalled: '' | 'true' | 'false';
  // CSKH: loại mốc "lịch sử làm việc" gần nhất ('' = tất cả).
  csLastCallType: '' | 'CALLED' | 'UNREACHED' | 'CALLBACK' | 'HANDLED' | 'REMINDER' | 'NOTE';
  // CSKH: chỉ tài xế CHƯA có mốc làm việc nào.
  csNeverWorked: boolean;
  // CSKH: khoảng NGÀY LÀM VIỆC gần nhất (VN YYYY-MM-DD; '' = không lọc).
  csWorkedFrom: string;
  csWorkedTo: string;
  // Khoá ẩn nhận chuyến: '' = tất cả, 'true' = đang khoá ẩn, 'false' = không khoá ẩn.
  tripReceiveHidden: '' | 'true' | 'false';
  // Trạng thái online như badge ('' = tất cả). Chỉ áp dụng ở tab Đã duyệt / Tất cả.
  onlineState: '' | DriverOnlineState;
};

export const EMPTY_FILTERS: DriverFilters = {
  name: '',
  phone: '',
  plate: '',
  provinceCode: '',
  transportCompanyName: '',
  htxPartnerType: '',
  htxPartnerCompanyId: '',
  unconfirmedTransportCompany: false,
  csCalled: '',
  csLastCallType: '',
  csNeverWorked: false,
  csWorkedFrom: '',
  csWorkedTo: '',
  tripReceiveHidden: '',
  onlineState: '',
};

export function hasAnyFilter(f: DriverFilters): boolean {
  return Boolean(
    f.name || f.phone || f.plate || f.provinceCode || f.transportCompanyName ||
    f.htxPartnerType || f.htxPartnerCompanyId ||
    f.unconfirmedTransportCompany || f.csCalled || f.csLastCallType || f.csNeverWorked ||
    f.csWorkedFrom || f.csWorkedTo || f.tripReceiveHidden || f.onlineState,
  );
}

const ALL_PROVINCES_VALUE = '__all__';
const ALL_CS_VALUE = '__all_cs__';
const ALL_CS_TYPE_VALUE = '__all_cs_type__';
const ALL_HIDDEN_LOCK_VALUE = '__all_hidden_lock__';
const ALL_HTX_PARTNER_VALUE = '__all_htx_partner__';
const ALL_HTX_COMPANY_VALUE = '__all_htx_company__';

const HTX_PARTNER_OPTIONS: Array<{ value: string; label: string }> = [
  { value: ALL_HTX_PARTNER_VALUE, label: 'HTX đối tác: tất cả' },
  { value: 'partner', label: 'Đã partner HTX (trực tiếp / liên kết)' },
  { value: 'direct', label: 'HTX trực tiếp' },
  { value: 'linked', label: 'HTX liên kết' },
  { value: 'none', label: 'Chưa có HTX đối tác' },
];
// Nút lọc nhanh trạng thái kết nối: đặt nổi bật ngay đầu bảng trên cả desktop & mobile.
const ONLINE_PILL_OPTIONS: Array<{
  value: '' | DriverOnlineState;
  label: string;
  dotClass?: string;
}> = [
  { value: '', label: 'Tất cả' },
  { value: 'online', label: DRIVER_ONLINE_LABEL.online, dotClass: 'bg-green-500' },
  { value: 'offline', label: DRIVER_ONLINE_LABEL.offline, dotClass: 'bg-gray-400' },
  { value: 'stale', label: DRIVER_ONLINE_LABEL.stale, dotClass: 'bg-orange-500' },
  { value: 'idle', label: DRIVER_ONLINE_LABEL.idle, dotClass: 'bg-sky-500' },
  { value: 'busy', label: DRIVER_ONLINE_LABEL.busy, dotClass: 'bg-amber-500' },
  { value: 'unknown', label: DRIVER_ONLINE_LABEL.unknown, dotClass: 'bg-slate-400' },
];
// Nhãn suy từ nguồn chung (src/lib/cskh-call-labels.ts) — trước đây chép tay ở đây và
// ở driver-detail-dialog, sửa chữ một nơi là lệch nơi kia.
const CS_TYPE_OPTIONS = [
  { value: ALL_CS_TYPE_VALUE, label: 'Mốc CSKH: tất cả' },
  ...DRIVER_CALL_TYPE_ORDER.map((t) => ({ value: t, label: DRIVER_CALL_TYPE_LABEL[t] })),
];

function IconInput({
  icon: Icon,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { icon: React.ComponentType<{ className?: string }> }) {
  return (
    <div className="relative">
      <Icon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input className="pl-9" {...props} />
    </div>
  );
}

export function DriversFilterBar({
  value,
  onChange,
  showOnlineState = false,
}: {
  value: DriverFilters;
  onChange: (next: DriverFilters) => void;
  /** Hiện ô lọc trạng thái online (tab Đã duyệt / Tất cả). */
  showOnlineState?: boolean;
}) {
  const [provinces, setProvinces] = React.useState<AdminUnit[]>([]);
  const [transportCompanies, setTransportCompanies] = React.useState<TransportCompany[]>([]);
  const [mobileExpanded, setMobileExpanded] = React.useState(false);
  const isMobile = useIsMobile();

  const advancedFilterCount =
    (value.plate ? 1 : 0) +
    (value.provinceCode ? 1 : 0) +
    (value.transportCompanyName ? 1 : 0) +
    (value.htxPartnerType ? 1 : 0) +
    (value.htxPartnerCompanyId ? 1 : 0) +
    (value.unconfirmedTransportCompany ? 1 : 0) +
    (value.csCalled ? 1 : 0) +
    (value.csLastCallType ? 1 : 0) +
    (value.csNeverWorked ? 1 : 0) +
    (value.csWorkedFrom || value.csWorkedTo ? 1 : 0) +
    (value.tripReceiveHidden ? 1 : 0);

  React.useEffect(() => {
    getSurvivingProvinces()
      .then((list) => setProvinces(selectableProvinces(list)))
      .catch(() => { /* dropdown stays empty if it fails; user can still use other filters */ });
  }, []);

  React.useEffect(() => {
    if (typeof getTransportCompanyList !== 'function') return;
    getTransportCompanyList()
      .then((list) => setTransportCompanies(Array.isArray(list) ? list : []))
      .catch(() => { /* dropdown stays empty if it fails; user can still use other filters */ });
  }, []);

  const setField = <K extends keyof DriverFilters>(key: K, v: DriverFilters[K]) => {
    onChange({ ...value, [key]: v });
  };

  const provinceOptions = React.useMemo(
    () => [
      { value: ALL_PROVINCES_VALUE, label: 'Tất cả tỉnh' },
      ...provinces.map((p) => ({ value: p.gisCode as string, label: provinceOptionLabel(p) })),
    ],
    [provinces],
  );

  const htxCompanyOptions = React.useMemo(() => {
    const sorted = [...transportCompanies].sort((a, b) => {
      if (value.htxPartnerType === 'linked') {
        const diff = Number(Boolean(b.isLinkedPartner)) - Number(Boolean(a.isLinkedPartner));
        if (diff !== 0) return diff;
      }
      return a.name.localeCompare(b.name, 'vi');
    });
    return [
      { value: ALL_HTX_COMPANY_VALUE, label: 'Tất cả HTX' },
      ...sorted.map((c) => ({
        value: c.id,
        label: c.name,
        hint: c.isLinkedPartner ? 'HTX liên kết' : undefined,
        keywords: c.province ? [c.province] : undefined,
      })),
    ];
  }, [transportCompanies, value.htxPartnerType]);

  return (
    <div className="space-y-3 pb-4">
      {showOnlineState && (
        <div
          role="group"
          aria-label="Lọc trạng thái kết nối tài xế"
          className="flex flex-wrap items-center gap-1.5"
        >
          <span className="mr-1 text-xs font-medium text-muted-foreground">
            Trạng thái kết nối:
          </span>
          {ONLINE_PILL_OPTIONS.map((opt) => {
            const active = value.onlineState === opt.value;
            return (
              <button
                key={opt.value || 'all'}
                type="button"
                aria-pressed={active}
                onClick={() => setField('onlineState', opt.value)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                  active
                    ? 'border-primary bg-primary text-primary-foreground shadow-sm'
                    : 'border-border bg-background text-foreground hover:bg-muted',
                )}
              >
                {opt.dotClass && (
                  <span
                    className={cn(
                      'h-2 w-2 rounded-full',
                      active ? 'bg-primary-foreground' : opt.dotClass,
                    )}
                  />
                )}
                {opt.label}
              </button>
            );
          })}
        </div>
      )}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-3">
        <IconInput
          icon={User}
          placeholder="Tên tài xế..."
          value={value.name}
          onChange={(e) => setField('name', e.target.value)}
        />
        <IconInput
          icon={Phone}
          placeholder="Số điện thoại..."
          value={value.phone}
          onChange={(e) => setField('phone', e.target.value)}
        />
        <div className="flex items-center gap-2 md:hidden">
          <Button
            type="button"
            variant={mobileExpanded || advancedFilterCount > 0 ? 'secondary' : 'outline'}
            size="sm"
            className="h-10 flex-1 gap-1.5"
            aria-expanded={mobileExpanded}
            onClick={() => setMobileExpanded((v) => !v)}
          >
            <SlidersHorizontal className="h-4 w-4" />
            Bộ lọc nâng cao
            {advancedFilterCount > 0 && (
              <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-semibold text-primary-foreground">
                {advancedFilterCount}
              </span>
            )}
          </Button>
          {isMobile && hasAnyFilter(value) && (
            <Button variant="ghost" size="sm" className="h-10 px-3" onClick={() => onChange(EMPTY_FILTERS)}>
              <X className="mr-1 h-4 w-4" />
              Xóa lọc
            </Button>
          )}
        </div>
        <div className={cn(!mobileExpanded && 'hidden md:block')}>
          <IconInput
            icon={Car}
            placeholder="Biển số xe..."
            value={value.plate}
            onChange={(e) => setField('plate', e.target.value)}
          />
        </div>
      </div>
      <div className={cn('space-y-3', !mobileExpanded && 'hidden md:block')}>
        <div className="grid grid-cols-1 items-center gap-2.5 sm:grid-cols-2 sm:gap-3 lg:grid-cols-4">
          <Combobox
            options={provinceOptions}
            selectedValue={value.provinceCode || ALL_PROVINCES_VALUE}
            onSelect={(v) => setField('provinceCode', !v || v === ALL_PROVINCES_VALUE ? '' : v)}
            placeholder="Tất cả tỉnh"
            searchPlaceholder="Tìm tỉnh..."
            noResultsText="Không có tỉnh phù hợp."
          />
          <IconInput
            icon={Building2}
            placeholder="Tên đơn vị vận tải..."
            value={value.transportCompanyName}
            disabled={value.unconfirmedTransportCompany}
            onChange={(e) => setField('transportCompanyName', e.target.value)}
          />
          <Combobox
            options={[
              { value: ALL_CS_VALUE, label: 'Gọi điện: tất cả' },
              { value: 'false', label: 'Chưa gọi' },
              { value: 'true', label: 'Đã gọi' },
            ]}
            selectedValue={value.csCalled || ALL_CS_VALUE}
            onSelect={(v) =>
              setField('csCalled', !v || v === ALL_CS_VALUE ? '' : (v as 'true' | 'false'))
            }
            placeholder="Gọi điện: tất cả"
            searchPlaceholder="Lọc..."
            noResultsText="Không có."
          />
          <div className="flex flex-wrap items-center gap-3 sm:justify-end">
            <div className="flex items-center gap-2">
              <Checkbox
                id="unconfirmed-tc"
                checked={value.unconfirmedTransportCompany}
                onCheckedChange={(checked) =>
                  onChange({
                    ...value,
                    unconfirmedTransportCompany: checked === true,
                    // When toggled on, clear the name search and conflicting HTX partner filters
                    // (the toggle filters the full unconfirmed-HTX group regardless of typed text).
                    transportCompanyName: checked === true ? '' : value.transportCompanyName,
                    htxPartnerCompanyId: checked === true ? '' : value.htxPartnerCompanyId,
                    htxPartnerType:
                      checked === true && value.htxPartnerType !== 'none' ? '' : value.htxPartnerType,
                  })
                }
              />
              <Label htmlFor="unconfirmed-tc" className="text-sm font-normal cursor-pointer">
                HTX chưa xác nhận
              </Label>
            </div>
            {!isMobile && hasAnyFilter(value) && (
              <Button variant="ghost" size="sm" onClick={() => onChange(EMPTY_FILTERS)}>
                <X className="mr-1 h-4 w-4" />
                Xóa lọc
              </Button>
            )}
          </div>
        </div>
        {/* CSKH "lịch sử làm việc": lọc theo loại mốc gần nhất, khoảng ngày làm việc, hoặc chưa làm việc bao giờ. */}
        <div className="grid grid-cols-2 items-end gap-2.5 sm:grid-cols-2 sm:gap-3 lg:grid-cols-4">
          <div className="col-span-2 sm:col-span-1">
            <Combobox
              options={CS_TYPE_OPTIONS}
              selectedValue={value.csLastCallType || ALL_CS_TYPE_VALUE}
              onSelect={(v) =>
                setField('csLastCallType', !v || v === ALL_CS_TYPE_VALUE ? '' : (v as DriverFilters['csLastCallType']))
              }
              placeholder="Mốc CSKH: tất cả"
              searchPlaceholder="Lọc mốc..."
              noResultsText="Không có."
              disabled={value.csNeverWorked}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Ngày làm việc từ</Label>
            <Input
              type="date"
              value={value.csWorkedFrom}
              max={value.csWorkedTo || undefined}
              disabled={value.csNeverWorked}
              onChange={(e) => setField('csWorkedFrom', e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">đến ngày</Label>
            <Input
              type="date"
              value={value.csWorkedTo}
              min={value.csWorkedFrom || undefined}
              disabled={value.csNeverWorked}
              onChange={(e) => setField('csWorkedTo', e.target.value)}
            />
          </div>
          <div className="col-span-2 flex items-center gap-2 sm:col-span-1 sm:justify-end">
            <Checkbox
              id="cs-never-worked"
              checked={value.csNeverWorked}
              onCheckedChange={(checked) =>
                onChange({
                  ...value,
                  csNeverWorked: checked === true,
                  // "Chưa làm việc bao giờ" mâu thuẫn với lọc loại mốc / khoảng ngày → xoá chúng khi bật.
                  csLastCallType: checked === true ? '' : value.csLastCallType,
                  csWorkedFrom: checked === true ? '' : value.csWorkedFrom,
                  csWorkedTo: checked === true ? '' : value.csWorkedTo,
                })
              }
            />
            <Label htmlFor="cs-never-worked" className="text-sm font-normal cursor-pointer">
              Chưa làm việc bao giờ
            </Label>
          </div>
        </div>
        <div className="grid grid-cols-1 items-center gap-2.5 sm:grid-cols-2 sm:gap-3 lg:grid-cols-4">
          <Combobox
            options={HTX_PARTNER_OPTIONS}
            selectedValue={value.htxPartnerType || ALL_HTX_PARTNER_VALUE}
            onSelect={(v) => {
              const nextType: HtxPartnerFilter =
                !v || v === ALL_HTX_PARTNER_VALUE ? '' : (v as HtxPartnerFilter);
              onChange({
                ...value,
                htxPartnerType: nextType,
                htxPartnerCompanyId: nextType === 'none' ? '' : value.htxPartnerCompanyId,
                unconfirmedTransportCompany:
                  nextType === 'partner' || nextType === 'direct' || nextType === 'linked'
                    ? false
                    : value.unconfirmedTransportCompany,
              });
            }}
            placeholder="HTX đối tác: tất cả"
            searchPlaceholder="Lọc phân loại HTX..."
            noResultsText="Không có."
          />
          <Combobox
            options={htxCompanyOptions}
            selectedValue={value.htxPartnerCompanyId || ALL_HTX_COMPANY_VALUE}
            onSelect={(v) => {
              const nextCompanyId = !v || v === ALL_HTX_COMPANY_VALUE ? '' : v;
              onChange({
                ...value,
                htxPartnerCompanyId: nextCompanyId,
                htxPartnerType:
                  nextCompanyId && value.htxPartnerType === 'none' ? '' : value.htxPartnerType,
                unconfirmedTransportCompany: nextCompanyId
                  ? false
                  : value.unconfirmedTransportCompany,
              });
            }}
            placeholder="Tất cả HTX"
            searchPlaceholder="Tìm HTX..."
            noResultsText="Không có HTX phù hợp."
            disabled={value.unconfirmedTransportCompany || value.htxPartnerType === 'none'}
          />
          <Combobox
            options={[
              { value: ALL_HIDDEN_LOCK_VALUE, label: 'Khoá ẩn chuyến: tất cả' },
              { value: 'true', label: 'Đang khoá ẩn chuyến' },
              { value: 'false', label: 'Không khoá ẩn' },
            ]}
            selectedValue={value.tripReceiveHidden || ALL_HIDDEN_LOCK_VALUE}
            onSelect={(v) =>
              setField(
                'tripReceiveHidden',
                !v || v === ALL_HIDDEN_LOCK_VALUE ? '' : (v as 'true' | 'false'),
              )
            }
            placeholder="Khoá ẩn chuyến: tất cả"
            searchPlaceholder="Lọc trạng thái..."
            noResultsText="Không có."
          />
        </div>
      </div>
    </div>
  );
}
