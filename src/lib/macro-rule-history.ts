import { formatMacroAdjustment, isZoneWardCode, MACRO_ZONE_PREFIX, serviceLabel, vehicleLabel } from './macro-bulk';
import type {
  MacroAdjustmentType,
  MacroRuleFieldChange,
  MacroRuleHistoryAction,
  MacroRuleHistorySnapshot,
  PricingMacroRule,
  PricingMacroRuleHistoryItem,
  ProvinceOption,
} from './types';

export type HistoryFormatContext = {
  provinces?: readonly ProvinceOption[];
  wardNames?: Readonly<Record<string, string>>;
  adjustmentType?: string | null;
  applyPerSeat?: boolean;
};

const ACTION_META: Record<
  MacroRuleHistoryAction,
  { label: string; tone: 'indigo' | 'emerald' | 'amber' | 'red' }
> = {
  CREATE: { label: 'Tạo mới', tone: 'emerald' },
  BULK_CREATE: { label: 'Tạo hàng loạt', tone: 'emerald' },
  UPDATE: { label: 'Chỉnh sửa', tone: 'indigo' },
  BULK_DISABLE: { label: 'Tắt hàng loạt', tone: 'amber' },
  DELETE: { label: 'Xoá quy tắc', tone: 'red' },
  BULK_DELETE: { label: 'Xoá hàng loạt', tone: 'red' },
};

const FIELD_LABELS: Record<string, string> = {
  adjustmentType: 'Kiểu điều chỉnh',
  adjustmentValue: 'Mức điều chỉnh',
  isActive: 'Trạng thái',
  priority: 'Độ ưu tiên',
  serviceType: 'Loại dịch vụ',
  vehicleType: 'Loại xe',
  isBidirectional: 'Chiều áp dụng',
  originProvinceCode: 'Tỉnh đón',
  originWardCode: 'Xã/Điểm đón',
  destProvinceCode: 'Tỉnh đến',
  destWardCode: 'Xã/Điểm đến',
  name: 'Tên quy tắc',
  note: 'Ghi chú',
};

const ADJUSTMENT_TYPE_LABELS: Record<string, string> = {
  DELTA_AMOUNT: 'Cộng/Trừ tiền (± VNĐ)',
  PERCENTAGE: 'Theo phần trăm (± %)',
  FIXED_PRICE: 'Ghi đè giá cố định (VNĐ)',
  MIN_FLOOR: 'Giá sàn (đã ngừng áp dụng)',
  MAX_CEILING: 'Giá trần (đã ngừng áp dụng)',
};

export function historyActionMeta(action: MacroRuleHistoryAction | string): {
  label: string;
  tone: 'indigo' | 'emerald' | 'amber' | 'red';
} {
  return (ACTION_META as Record<string, { label: string; tone: 'indigo' | 'emerald' | 'amber' | 'red' }>)[action] ?? {
    label: String(action),
    tone: 'indigo',
  };
}

export function historyFieldLabel(field: string): string {
  return FIELD_LABELS[field] ?? field;
}

export function adjustmentTypeLabel(type: string | null | undefined): string {
  if (!type) return '—';
  return ADJUSTMENT_TYPE_LABELS[type] ?? String(type);
}

export function isPerSeatSnapshot(snap: Pick<MacroRuleHistorySnapshot, 'applyPerSeat' | 'serviceType'> | null | undefined): boolean {
  if (!snap) return true;
  const st = (snap.serviceType ?? '').trim().toUpperCase();
  return snap.applyPerSeat !== false && st !== 'RIDE' && st !== 'CONVENIENT';
}

export function formatHistoryFieldValue(
  field: string,
  value: string | number | boolean | null | undefined,
  ctx: HistoryFormatContext = {},
): string {
  switch (field) {
    case 'adjustmentType':
      return adjustmentTypeLabel(typeof value === 'string' ? value : null);
    case 'adjustmentValue': {
      const num = Number(value);
      if (!Number.isFinite(num)) return '—';
      if (ctx.adjustmentType) {
        return formatMacroAdjustment(
          ctx.adjustmentType as MacroAdjustmentType,
          num,
          ctx.applyPerSeat !== false,
        );
      }
      return new Intl.NumberFormat('vi-VN').format(num);
    }
    case 'isActive':
      return value === true ? 'Đang bật' : 'Đang tắt';
    case 'isBidirectional':
      return value === true ? '2 chiều (đi & về)' : '1 chiều';
    case 'priority':
      return value == null ? '0' : String(value);
    case 'serviceType':
      return serviceLabel(typeof value === 'string' ? value : null);
    case 'vehicleType':
      return vehicleLabel(typeof value === 'string' ? value : null);
    case 'originProvinceCode':
    case 'destProvinceCode': {
      if (!value || typeof value !== 'string') return 'Toàn quốc';
      const prov = ctx.provinces?.find((p) => p.code === value);
      return prov ? prov.name : value;
    }
    case 'originWardCode':
    case 'destWardCode': {
      if (!value || typeof value !== 'string') return 'Toàn bộ tỉnh';
      const resolved = ctx.wardNames?.[value];
      if (resolved) return resolved;
      if (isZoneWardCode(value)) return `Điểm đặc biệt ${value.slice(MACRO_ZONE_PREFIX.length)}`;
      return `Xã #${value}`;
    }
    case 'name':
    case 'note': {
      const s = typeof value === 'string' ? value.trim() : '';
      return s || '(trống)';
    }
    default:
      if (value == null || value === '') return '(trống)';
      return String(value);
  }
}

export function formatHistoryChangeRow(
  change: MacroRuleFieldChange,
  item: Pick<PricingMacroRuleHistoryItem, 'beforeSnapshot' | 'afterSnapshot'>,
  ctx: Pick<HistoryFormatContext, 'provinces' | 'wardNames'> = {},
): { field: string; label: string; fromText: string; toText: string } {
  const fromAdjType = item.beforeSnapshot?.adjustmentType ?? item.afterSnapshot?.adjustmentType ?? null;
  const toAdjType = item.afterSnapshot?.adjustmentType ?? item.beforeSnapshot?.adjustmentType ?? null;
  return {
    field: change.field,
    label: historyFieldLabel(change.field),
    fromText: formatHistoryFieldValue(change.field, change.from, {
      ...ctx,
      adjustmentType: fromAdjType,
      applyPerSeat: isPerSeatSnapshot(item.beforeSnapshot),
    }),
    toText: formatHistoryFieldValue(change.field, change.to, {
      ...ctx,
      adjustmentType: toAdjType,
      applyPerSeat: isPerSeatSnapshot(item.afterSnapshot),
    }),
  };
}

/** Tóm tắt ngắn 1 dòng cho snapshot khởi tạo (CREATE / BULK_CREATE) hoặc trước khi xoá (DELETE). */
export function formatSnapshotSummary(snap: MacroRuleHistorySnapshot | null | undefined): string {
  if (!snap) return '';
  const adj = formatMacroAdjustment(
    snap.adjustmentType as MacroAdjustmentType,
    Number(snap.adjustmentValue),
    isPerSeatSnapshot(snap),
  );
  const parts = [
    adj,
    snap.isActive ? 'Đang bật' : 'Đang tắt',
    snap.isBidirectional ? '2 chiều' : '1 chiều',
    `${serviceLabel(snap.serviceType)} / ${vehicleLabel(snap.vehicleType)}`,
  ];
  if (snap.priority) parts.push(`Ưu tiên ${snap.priority}`);
  return parts.join(' · ');
}

/**
 * Tóm tắt nhanh thay đổi gần nhất cho badge / tooltip trên bảng danh sách quy tắc.
 * Ưu tiên hiện diff của `adjustmentValue` (hoặc `isActive`), vd: `Mức điều chỉnh: +30.000 đ/ghế → +50.000 đ/ghế`.
 */
export function formatRuleLastChangePreview(
  rule: Pick<PricingMacroRule, 'adjustmentType' | 'applyPerSeat' | 'serviceType' | 'lastChanges'>,
  provinces?: readonly ProvinceOption[],
): string | null {
  const changes = rule.lastChanges;
  if (!Array.isArray(changes) || changes.length === 0) return null;
  const perSeat = rule.applyPerSeat && rule.serviceType !== 'RIDE' && rule.serviceType !== 'CONVENIENT';
  const typeChange = changes.find((c) => c.field === 'adjustmentType');
  const valChange = changes.find((c) => c.field === 'adjustmentValue');
  if (valChange) {
    const fromType = typeof typeChange?.from === 'string' ? typeChange.from : rule.adjustmentType;
    const toType = typeof typeChange?.to === 'string' ? typeChange.to : rule.adjustmentType;
    const fromText = formatHistoryFieldValue('adjustmentValue', valChange.from, {
      adjustmentType: fromType,
      applyPerSeat: perSeat,
    });
    const toText = formatHistoryFieldValue('adjustmentValue', valChange.to, {
      adjustmentType: toType,
      applyPerSeat: perSeat,
    });
    return `${fromText} → ${toText}`;
  }
  const first = changes[0];
  const fromText = formatHistoryFieldValue(first.field, first.from, {
    provinces,
    adjustmentType: rule.adjustmentType,
    applyPerSeat: perSeat,
  });
  const toText = formatHistoryFieldValue(first.field, first.to, {
    provinces,
    adjustmentType: rule.adjustmentType,
    applyPerSeat: perSeat,
  });
  return `${historyFieldLabel(first.field)}: ${fromText} → ${toText}`;
}
