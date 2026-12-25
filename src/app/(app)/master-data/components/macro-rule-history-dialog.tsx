'use client';

import * as React from 'react';
import { ArrowRight, Clock, History, Loader2, RefreshCw, User } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ApiError, getPricingMacroRuleHistory } from '@/lib/api';
import { formatVnDateTime } from '@/lib/format-vn';
import { formatMacroAdjustment } from '@/lib/macro-bulk';
import {
  formatHistoryChangeRow,
  formatSnapshotSummary,
  historyActionMeta,
} from '@/lib/macro-rule-history';
import type {
  PricingMacroRule,
  PricingMacroRuleHistoryResponse,
  ProvinceOption,
} from '@/lib/types';
import { cn } from '@/lib/utils';

const TONE_CLASSES: Record<'indigo' | 'emerald' | 'amber' | 'red', string> = {
  indigo: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  amber: 'bg-amber-50 text-amber-800 border-amber-200',
  red: 'bg-red-50 text-red-700 border-red-200',
};

function isHistoryUnsupported(err: unknown): boolean {
  if (!(err instanceof ApiError)) return false;
  return err.httpStatus === 404 || err.httpStatus === 405;
}

export type MacroRuleHistoryTimelineProps = {
  ruleId: number;
  provinces?: readonly ProvinceOption[];
  rule?: Pick<PricingMacroRule, 'createdAt' | 'updatedAt'> | null;
  refreshKey?: number;
  compact?: boolean;
};

/**
 * Dòng thời gian chi tiết các lần tạo / chỉnh sửa / tắt / xoá của MỘT quy tắc điều chỉnh khu vực.
 * Dùng chung ở: hộp thoại Lịch sử trên bảng `/master-data`, modal Sửa quy tắc, và hộp thoại sửa nhanh từ chi tiết đơn.
 */
export function MacroRuleHistoryTimeline({
  ruleId,
  provinces,
  rule,
  refreshKey = 0,
  compact = false,
}: MacroRuleHistoryTimelineProps) {
  const [data, setData] = React.useState<PricingMacroRuleHistoryResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [localReload, setLocalReload] = React.useState(0);

  React.useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    getPricingMacroRuleHistory(ruleId, compact ? 20 : 100)
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (isHistoryUnsupported(err)) {
          setError('Máy chủ chưa hỗ trợ xem lịch sử sửa đổi (cần cập nhật backend).');
        } else {
          setError((err as Error)?.message || 'Không thể tải lịch sử sửa đổi của quy tắc.');
        }
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ruleId, refreshKey, localReload, compact]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-6 text-xs text-slate-500" data-testid="macro-history-loading">
        <Loader2 className="mr-2 h-4 w-4 animate-spin text-indigo-600" />
        Đang tải lịch sử sửa đổi...
      </div>
    );
  }

  if (error) {
    return (
      <div
        role="alert"
        data-testid="macro-history-error"
        className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
      >
        <span>{error}</span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 bg-white px-2 text-xs"
          onClick={() => setLocalReload((k) => k + 1)}
        >
          <RefreshCw className="mr-1 h-3 w-3" />
          Thử lại
        </Button>
      </div>
    );
  }

  const items = data?.items ?? [];
  const wardNames = data?.wardNames ?? {};

  if (items.length === 0) {
    const editedBeforeTracking =
      rule?.createdAt &&
      rule?.updatedAt &&
      new Date(rule.updatedAt).getTime() - new Date(rule.createdAt).getTime() > 5000;
    return (
      <div
        data-testid="macro-history-empty"
        className="rounded-lg border border-dashed border-slate-200 bg-slate-50/70 px-4 py-5 text-center text-xs text-slate-500 space-y-1"
      >
        <div className="font-medium text-slate-700">Chưa có bản ghi lịch sử sửa đổi nào.</div>
        <div>
          Lịch sử chi tiết từng lần sửa giá / bật-tắt sẽ được tự động lưu kể từ khi bật tính năng này.
        </div>
        {editedBeforeTracking && (
          <div className="text-[11px] text-amber-700">
            Lưu ý: Quy tắc này có mốc cập nhật gần nhất lúc {formatVnDateTime(rule?.updatedAt)} (trước khi bật ghi lịch sử chi tiết).
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2.5" data-testid="macro-history-list">
      {items.map((item) => {
        const meta = historyActionMeta(item.action);
        const rows = (item.changes ?? []).map((ch) =>
          formatHistoryChangeRow(ch, item, { provinces, wardNames }),
        );
        const initSummary =
          item.action === 'CREATE' || item.action === 'BULK_CREATE'
            ? formatSnapshotSummary(item.afterSnapshot)
            : item.action === 'DELETE' || item.action === 'BULK_DELETE'
              ? formatSnapshotSummary(item.beforeSnapshot)
              : '';
        return (
          <div
            key={item.id}
            data-testid={`macro-history-item-${item.id}`}
            className="rounded-lg border border-slate-200 bg-white p-3 text-xs shadow-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge
                  variant="outline"
                  className={cn('h-5 px-1.5 text-[10px] font-semibold', TONE_CLASSES[meta.tone])}
                >
                  {meta.label}
                </Badge>
                <span className="inline-flex items-center gap-1 text-slate-600 font-medium">
                  <User className="h-3 w-3 text-slate-400" aria-hidden />
                  {item.changedByName || 'Hệ thống / Admin'}
                </span>
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 tabular-nums">
                <Clock className="h-3 w-3 text-slate-400" aria-hidden />
                {formatVnDateTime(item.createdAt)}
              </span>
            </div>

            {rows.length > 0 ? (
              <ul className="mt-2 space-y-1.5">
                {rows.map((row) => (
                  <li
                    key={row.field}
                    className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-slate-700"
                  >
                    <span className="font-medium text-slate-600">{row.label}:</span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-500 line-through">
                      {row.fromText}
                    </span>
                    <ArrowRight className="h-3 w-3 shrink-0 text-slate-400" aria-hidden />
                    <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-semibold text-indigo-800">
                      {row.toText}
                    </span>
                  </li>
                ))}
              </ul>
            ) : initSummary ? (
              <div className="mt-2 text-[11px] text-slate-600">
                <span className="font-medium text-slate-500">
                  {item.action === 'DELETE' || item.action === 'BULK_DELETE'
                    ? 'Giá trị trước khi xoá: '
                    : 'Mức khởi tạo: '}
                </span>
                <span className="font-medium text-slate-800">{initSummary}</span>
              </div>
            ) : null}
          </div>
        );
      })}
      {(data?.total ?? 0) > items.length && (
        <div className="text-center text-[11px] text-slate-400">
          Đang hiển thị {items.length} / {data?.total} mốc lịch sử gần nhất.
        </div>
      )}
    </div>
  );
}

export type MacroRuleHistoryDialogProps = {
  rule: PricingMacroRule | null;
  ruleTitle?: string;
  provinces?: readonly ProvinceOption[];
  onClose: () => void;
};

/** Hộp thoại xem toàn bộ lịch sử sửa đổi của một quy tắc điều chỉnh khu vực. */
export function MacroRuleHistoryDialog({
  rule,
  ruleTitle,
  provinces,
  onClose,
}: MacroRuleHistoryDialogProps) {
  const isPerSeat =
    rule ? rule.applyPerSeat && rule.serviceType !== 'RIDE' && rule.serviceType !== 'CONVENIENT' : true;

  return (
    <Dialog open={rule !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl max-h-[85dvh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-bold text-slate-900">
            <History className="h-4 w-4 text-indigo-600" />
            <span>Lịch sử sửa đổi quy tắc {rule ? `#${rule.id}` : ''}</span>
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500">
            {rule ? (
              <>
                <span className="font-medium text-slate-700">{ruleTitle || `Quy tắc #${rule.id}`}</span>
                {' · Hiện tại: '}
                <span className="font-semibold text-indigo-700">
                  {formatMacroAdjustment(rule.adjustmentType, Number(rule.adjustmentValue), isPerSeat)}
                </span>
              </>
            ) : (
              'Theo dõi các lần điều chỉnh giá, trạng thái và thông số của quy tắc.'
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto pr-1 py-1">
          {rule && <MacroRuleHistoryTimeline ruleId={rule.id} provinces={provinces} rule={rule} />}
        </div>

        <DialogFooter className="pt-2 border-t border-slate-100">
          <Button type="button" variant="outline" size="sm" className="text-xs" onClick={onClose}>
            Đóng
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
