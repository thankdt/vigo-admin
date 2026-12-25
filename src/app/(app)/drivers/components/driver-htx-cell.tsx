'use client';

import * as React from 'react';
import { Building2, Handshake } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import type { TransportCompany } from '@/lib/types';

type DriverHtxCompanyRef = Partial<TransportCompany> & {
  id?: string;
  name?: string | null;
};

export type DriverHtxDisplayInput = {
  transportCompany?: DriverHtxCompanyRef | null;
  transportCompanyId?: string | null;
  customTransportCompanyName?: string | null;
  customTransportCompanyPhone?: string | null;
  isIndependentDriver?: boolean | null;
  linkedTransportCompany?: DriverHtxCompanyRef | null;
  linkedTransportCompanyId?: string | null;
};

export type DriverHtxDisplayState = {
  /** Nguồn HTX gốc / đơn vị vận tải tài xế trực thuộc. */
  primaryKind: 'company' | 'company_id_only' | 'custom' | 'independent' | 'none';
  primaryName: string | null;
  customPhone: string | null;
  /** Có HTX liên kết (linkedTransportCompany / linkedTransportCompanyId) hay chưa. */
  hasLinkedHtx: boolean;
  linkedName: string | null;
  /** Hiện cảnh báo "Chưa xác nhận" cho tên HTX tự khai khi chưa có HTX liên kết. */
  showUnconfirmedBadge: boolean;
};

export function resolveDriverHtxDisplay(driver: DriverHtxDisplayInput): DriverHtxDisplayState {
  const primaryName = driver.transportCompany?.name?.trim() || null;
  const hasPrimaryId = Boolean(driver.transportCompanyId?.trim());
  const customName = driver.customTransportCompanyName?.trim() || null;
  const customPhone = driver.customTransportCompanyPhone?.trim() || null;
  const linkedName = driver.linkedTransportCompany?.name?.trim() || null;
  const hasLinkedHtx = Boolean(linkedName || driver.linkedTransportCompanyId?.trim());

  if (primaryName) {
    return {
      primaryKind: 'company',
      primaryName,
      customPhone: null,
      hasLinkedHtx,
      linkedName,
      showUnconfirmedBadge: false,
    };
  }
  if (hasPrimaryId) {
    return {
      primaryKind: 'company_id_only',
      primaryName: null,
      customPhone: null,
      hasLinkedHtx,
      linkedName,
      showUnconfirmedBadge: false,
    };
  }
  if (customName) {
    return {
      primaryKind: 'custom',
      primaryName: customName,
      customPhone,
      hasLinkedHtx,
      linkedName,
      showUnconfirmedBadge: !hasLinkedHtx,
    };
  }
  if (driver.isIndependentDriver) {
    return {
      primaryKind: 'independent',
      primaryName: null,
      customPhone: null,
      hasLinkedHtx,
      linkedName,
      showUnconfirmedBadge: false,
    };
  }
  return {
    primaryKind: 'none',
    primaryName: null,
    customPhone: null,
    hasLinkedHtx,
    linkedName,
    showUnconfirmedBadge: false,
  };
}

/**
 * Ô hiển thị thông tin HTX của tài xế (dùng ở danh sách tài xế `/drivers`,
 * danh sách chuyến `/bookings`, và dialog chi tiết chuyến):
 * Luôn tách bạch 2 dòng:
 * 1) Thuộc HTX (HTX gốc / tự khai / Tài xế độc lập / Chưa cung cấp) — không ẩn ngay cả khi đã có HTX liên kết.
 * 2) Trạng thái HTX liên kết (HTX liên kết: <Tên> hoặc Chưa có HTX liên kết).
 *
 * `compact` dùng cho ô tài xế trong bảng chuyến đi / card chi tiết chuyến để gọn mắt.
 */
export function DriverHtxCell({
  driver,
  compact = false,
}: {
  driver: DriverHtxDisplayInput;
  compact?: boolean;
}) {
  const state = resolveDriverHtxDisplay(driver);
  const hasConfirmedPrimary = state.primaryKind === 'company' || state.primaryKind === 'company_id_only';

  return (
    <div className={compact ? 'flex flex-col gap-1 mt-1' : 'flex flex-col gap-1.5'}>
      {/* Dòng 1: Thuộc HTX (HTX gốc / đơn vị vận tải) */}
      <div className="flex flex-col gap-0.5">
        <div className={compact ? 'flex flex-wrap items-center gap-1' : 'flex flex-wrap items-center gap-1.5'}>
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
            <Building2 className="h-3 w-3 shrink-0" />
            Thuộc HTX:
          </span>
          {state.primaryKind === 'company' && (
            <span className={compact ? 'text-xs font-medium text-foreground' : 'text-sm font-medium text-foreground'}>
              {state.primaryName}
            </span>
          )}
          {state.primaryKind === 'company_id_only' && (
            <span className={compact ? 'text-xs font-medium text-foreground' : 'text-sm font-medium text-foreground'}>
              Đã gán HTX
            </span>
          )}
          {state.primaryKind === 'custom' && (
            <>
              <span className={compact ? 'text-xs text-foreground' : 'text-sm text-foreground'}>
                {state.primaryName}
              </span>
              {state.showUnconfirmedBadge && (
                <Badge
                  variant="outline"
                  className={
                    compact
                      ? 'px-1.5 py-0 text-[10px] text-amber-600 border-amber-300 dark:text-amber-400 dark:border-amber-800'
                      : 'text-[11px] text-amber-600 border-amber-300 dark:text-amber-400 dark:border-amber-800'
                  }
                >
                  Chưa xác nhận
                </Badge>
              )}
            </>
          )}
          {state.primaryKind === 'independent' && (
            <Badge
              variant="secondary"
              className={compact ? 'px-1.5 py-0 text-[10px] font-normal' : 'text-xs font-normal'}
            >
              Tài xế độc lập
            </Badge>
          )}
          {state.primaryKind === 'none' && (
            <span className={compact ? 'text-[11px] text-muted-foreground' : 'text-xs text-muted-foreground'}>
              Chưa cung cấp
            </span>
          )}
        </div>
        {!compact && state.customPhone && (
          <span className="text-xs text-muted-foreground">{state.customPhone}</span>
        )}
      </div>

      {/* Dòng 2: Trạng thái HTX liên kết (luôn hiển thị rõ đã có hay chưa) */}
      <div className="flex flex-wrap items-center gap-1 text-xs">
        {state.hasLinkedHtx ? (
          <Badge
            className={
              compact
                ? 'w-fit gap-1 px-1.5 py-0 text-[10px] bg-indigo-100 text-indigo-800 hover:bg-indigo-100 dark:bg-indigo-900/40 dark:text-indigo-300 font-medium'
                : 'w-fit gap-1 bg-indigo-100 text-indigo-800 hover:bg-indigo-100 dark:bg-indigo-900/40 dark:text-indigo-300 font-medium'
            }
          >
            <Handshake className={compact ? 'h-2.5 w-2.5 shrink-0' : 'h-3 w-3 shrink-0'} />
            HTX liên kết: {state.linkedName ?? 'Đã liên kết'}
          </Badge>
        ) : (
          <Badge
            variant="outline"
            className={
              hasConfirmedPrimary
                ? compact
                  ? 'w-fit gap-1 px-1.5 py-0 border-dashed text-[10px] font-normal text-muted-foreground'
                  : 'w-fit gap-1 border-dashed text-xs font-normal text-muted-foreground'
                : compact
                  ? 'w-fit gap-1 px-1.5 py-0 border-amber-300 bg-amber-50/70 text-[10px] font-normal text-amber-700 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300'
                  : 'w-fit gap-1 border-amber-300 bg-amber-50/70 text-xs font-normal text-amber-700 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-300'
            }
          >
            <Handshake className={compact ? 'h-2.5 w-2.5 shrink-0' : 'h-3 w-3 shrink-0'} />
            Chưa có HTX liên kết
          </Badge>
        )}
      </div>
    </div>
  );
}
