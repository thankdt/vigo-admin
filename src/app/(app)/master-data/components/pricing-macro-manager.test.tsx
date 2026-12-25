import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { MacroMatchCombo, MacroMatchRankingRow, MacroMatchResponse } from '@/lib/api';
import { buildApiError } from '@/lib/api-error';
import type { PricingMacroRule, ProvinceOption, SpecialZone, WardOption } from '@/lib/types';

// `toast` PHẢI là cùng một hàm qua mọi lần render: loadData() phụ thuộc vào nó, nếu mỗi lần một hàm mới
// thì effect nạp dữ liệu chạy lại vô hạn.
const toastMock = vi.fn();
const getRules = vi.fn();
const searchRules = vi.fn();
const matchRules = vi.fn();
const getProvinces = vi.fn();
const getWards = vi.fn();
const getZones = vi.fn();
const createRule = vi.fn();
const updateRule = vi.fn();
const deleteRule = vi.fn();
const bulkDelete = vi.fn();
const bulkDisable = vi.fn();
const bandWarnings = vi.fn();
const getRuleHistory = vi.fn();

vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: toastMock }) }));
vi.mock('@/lib/api', async (importOriginal) => {
  // Phân loại lỗi «máy chủ chưa có route mới» dùng bản THẬT: test máy chủ cũ phải đi đúng đường của trang.
  const actual = await importOriginal<typeof import('@/lib/api')>();
  // Mock trả mảng cho gọn; bọc lại thành trang { items, total, page, limit } như backend.
  const asPage = (r: unknown) => (Array.isArray(r) ? { items: r, total: r.length, page: 1, limit: 50 } : r);
  return {
    ApiError: actual.ApiError,
    isMacroSearchUnsupported: actual.isMacroSearchUnsupported,
    getPricingMacroRulesPage: async (...a: unknown[]) => asPage(await getRules(...a)),
    searchPricingMacroRules: async (...a: unknown[]) => asPage(await searchRules(...a)),
    matchPricingMacroRules: (...a: unknown[]) => matchRules(...a),
    getPricingMacroProvinces: (...a: unknown[]) => getProvinces(...a),
    getPricingMacroWards: (...a: unknown[]) => getWards(...a),
    getSpecialZones: (...a: unknown[]) => getZones(...a),
    createPricingMacroRule: (...a: unknown[]) => createRule(...a),
    updatePricingMacroRule: (...a: unknown[]) => updateRule(...a),
    deletePricingMacroRule: (...a: unknown[]) => deleteRule(...a),
    bulkDeletePricingMacroRules: (...a: unknown[]) => bulkDelete(...a),
    bulkDisablePricingMacroRules: (...a: unknown[]) => bulkDisable(...a),
    getPricingMacroBandWarnings: (...a: unknown[]) => bandWarnings(...a),
    getPricingMacroRuleHistory: (...a: unknown[]) => getRuleHistory(...a),
  };
});

// Select của Radix (ô Dịch vụ / Loại xe / Trạng thái) cần mấy API con trỏ mà jsdom không có (như macro-search-bar.test.tsx).
beforeAll(() => {
  window.HTMLElement.prototype.hasPointerCapture = vi.fn().mockReturnValue(false);
  window.HTMLElement.prototype.releasePointerCapture = vi.fn();
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
  if (!window.PointerEvent) (window as any).PointerEvent = MouseEvent;
});
// Hộp thoại tạo hàng loạt có test riêng (macro-bulk-dialog.test.tsx). Ở đây chỉ kiểm manager mở nó đúng
// lúc và nạp lại danh sách khi nó báo xong.
vi.mock('./macro-bulk-dialog', () => ({
  MacroBulkDialog: ({ open, onDone }: { open: boolean; onDone: () => void }) =>
    open ? (
      <div role="dialog" aria-label="Tạo hàng loạt (giả)">
        <button type="button" onClick={onDone}>
          giả-lập-xong
        </button>
      </div>
    ) : null,
}));

// Combobox = Popover(modal) + cmdk. Bật nó BÊN TRONG Dialog của Radix thì jsdom đệ quy vô hạn
// ("Maximum call stack size exceeded" — hai FocusScope tranh nhau; trình duyệt thật không bị), cùng lý do với
// MultiSelectComboBox ở macro-bulk-dialog.test.tsx. Ở đây thay bằng <select> thô: test này kiểm cách form nối
// ô chọn với dữ liệu (mã, mục "tất cả", khoá/mở). Việc lọc gõ không dấu của Combobox thật có test riêng ở
// src/components/ui/combobox.test.tsx. Nút "bấm lại" mô phỏng đúng hợp đồng thật: bấm lại mục đang chọn → undefined.
vi.mock('@/components/ui/combobox', () => ({
  Combobox: ({
    id,
    ariaLabel,
    options,
    selectedValue,
    onSelect,
    placeholder,
    disabled,
  }: {
    id?: string;
    ariaLabel?: string;
    options: { value: string; label: string }[];
    selectedValue?: string;
    onSelect: (v: string | undefined) => void;
    placeholder: string;
    disabled?: boolean;
  }) => (
    <span>
      <select
        id={id}
        aria-label={ariaLabel}
        disabled={disabled}
        value={selectedValue ?? ''}
        onChange={(e) => onSelect(e.target.value)}
      >
        {selectedValue === undefined && <option value="">{placeholder}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <button type="button" aria-label={`bấm lại ${id ?? ariaLabel}`} onClick={() => onSelect(undefined)} />
    </span>
  ),
}));

import { PricingMacroManager } from './pricing-macro-manager';

const PROVINCES = [
  { code: '01', name: 'Hà Nội' },
  { code: '33', name: 'Hưng Yên' },
];

function rule(over: Partial<PricingMacroRule> & { id: number }): PricingMacroRule {
  return {
    name: `Quy tắc ${over.id}`,
    isActive: true,
    priority: 0,
    serviceType: 'ALL',
    vehicleType: 'ALL',
    originProvinceCode: '01',
    originWardCode: null,
    destProvinceCode: '33',
    destWardCode: null,
    adjustmentType: 'DELTA_AMOUNT',
    adjustmentValue: 30000,
    applyPerSeat: true,
    note: null,
    ...over,
  };
}

const ONE_WAY = rule({ id: 1, name: 'Một chiều HN-HY' });
const TWO_WAY = rule({ id: 2, name: 'Hai chiều HN-HY', isBidirectional: true });
const CANONICAL = rule({
  id: 3,
  name: 'Tạo từ API',
  serviceType: 'RIDE',
  vehicleType: 'CAR_4',
  isBidirectional: true,
});

// Luật không còn tên trên giao diện: tên ở fixture chỉ để test gọi tắt; dòng được tìm theo id.
const NAME_ID: Record<string, number> = { 'Một chiều HN-HY': 1, 'Hai chiều HN-HY': 2, 'Tạo từ API': 3, 'Sàn cũ': 20, 'Giao hàng': 7, 'Luật toàn quốc': 50, 'Có xã': 40 };

async function setup(rules: PricingMacroRule[] = [ONE_WAY, TWO_WAY, CANONICAL]) {
  getRules.mockResolvedValue(rules);
  render(<PricingMacroManager />);
  // Chờ nạp xong: dòng đầu xuất hiện.
  if (rules.length) await screen.findByTestId(`rule-row-${rules[0].id}`);
  return { user: userEvent.setup() };
}

function rowOf(name: string): HTMLElement {
  return screen.getByTestId(`rule-row-${NAME_ID[name]}`);
}

const pageOf = (items: PricingMacroRule[], total: number, page = 1, limit = 50) => ({ items, total, page, limit });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const qBox = () => screen.getByRole('textbox', { name: 'Ghi chú hoặc mã quy tắc' });
const ruleRows = () => screen.queryAllByTestId(/^rule-row-/);
/**
 * Đợi KẾT QUẢ của lượt nạp mới: các dòng `shown` có mặt VÀ các dòng `gone` đã biến mất. Chỉ đợi «dòng cũ biến mất» là
 * chưa đủ — lúc đang tải bảng chỉ có vòng xoay nên điều kiện đó đúng cả TRƯỚC khi kết quả về.
 */
const waitForResult = ({ shown, gone = [] }: { shown: number[]; gone?: number[] }) =>
  waitFor(() => {
    for (const id of gone) expect(screen.queryByTestId(`rule-row-${id}`)).not.toBeInTheDocument();
    for (const id of shown) expect(screen.getByTestId(`rule-row-${id}`)).toBeInTheDocument();
  });
type ListParams = { page: number; limit: number; noteSearch?: string };
/**
 * Bộ lọc CHỈ có ô ghi chú/mã đi route danh sách CŨ (`getPricingMacroRulesPage({ noteSearch })`). Mock: có noteSearch ⇒
 * `byNote(...)`; không có ⇒ giữ đúng cách trả của mock hiện tại (danh sách thường).
 */
function noteListReturns(byNote: (q: string, p: ListParams) => unknown) {
  const plain = getRules.getMockImplementation();
  getRules.mockImplementation(async (p: ListParams) => (p?.noteSearch ? byNote(p.noteSearch, p) : plain?.(p)));
}

describe('PricingMacroManager — danh sách', () => {
  beforeEach(() => {
    toastMock.mockReset();
    getRules.mockReset();
    searchRules.mockReset();
    matchRules.mockReset();
    getProvinces.mockReset().mockResolvedValue(PROVINCES);
    getWards.mockReset().mockResolvedValue([]);
    createRule.mockReset();
    updateRule.mockReset();
    deleteRule.mockReset();
    bulkDelete.mockReset();
    bulkDisable.mockReset();
    bandWarnings.mockReset().mockResolvedValue({ band: {}, warnings: [] });
    getRuleHistory.mockReset().mockResolvedValue({ ruleId: 1, items: [], total: 0, wardNames: {} });
  });

  it('chỉ luật hai chiều mới có nhãn "2 chiều"; dịch vụ/xe dạng chuẩn hiển thị tiếng Việt', async () => {
    await setup();
    expect(within(rowOf('Một chiều HN-HY')).queryByText('2 chiều')).not.toBeInTheDocument();
    expect(within(rowOf('Hai chiều HN-HY')).getByText('2 chiều')).toBeInTheDocument();

    expect(within(rowOf('Một chiều HN-HY')).getByText('+30.000 đ/ghế')).toBeInTheDocument();

    const canon = within(rowOf('Tạo từ API'));
    expect(canon.getByText('Bao xe')).toBeInTheDocument(); // RIDE
    expect(canon.getByText('Xe 4 chỗ')).toBeInTheDocument(); // CAR_4
    expect(canon.getByText('+30.000 đ')).toBeInTheDocument(); // Bao xe không hiện /ghế
    expect(canon.queryByText('RIDE')).not.toBeInTheDocument();
  });

  it('chưa chọn dòng nào thì không có nút xoá hàng loạt; chọn 2 dòng thì hiện "Xoá đã chọn (2)"', async () => {
    const { user } = await setup();
    expect(screen.queryByRole('button', { name: /Xoá đã chọn/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: /^Chọn quy tắc #1\b/ }));
    await user.click(screen.getByRole('checkbox', { name: /^Chọn quy tắc #3\b/ }));
    expect(screen.getByRole('button', { name: 'Xoá đã chọn (2)' })).toBeInTheDocument();

    // bỏ chọn một dòng → giảm còn 1
    await user.click(screen.getByRole('checkbox', { name: /^Chọn quy tắc #1\b/ }));
    expect(screen.getByRole('button', { name: 'Xoá đã chọn (1)' })).toBeInTheDocument();
  });

  it('không còn 3 ô tìm cũ lẫn ô AI; lọc bằng thanh «Tìm quy tắc» gọi server; "chọn tất cả" chỉ chọn dòng của trang đang xem', async () => {
    const { user } = await setup();
    expect(screen.queryByLabelText('Tìm điểm đón')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Tìm điểm đi')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Tìm ghi chú')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Tìm kiếm thông minh bằng AI')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tìm với AI' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Gemini/)).not.toBeInTheDocument();

    // chỉ ô ghi chú/mã ⇒ route danh sách cũ với noteSearch (chạy cả trên backend chưa có …/search)
    noteListReturns(() => pageOf([TWO_WAY], 1));
    await user.type(qBox(), 'hưng yên');
    await waitFor(() => expect(getRules).toHaveBeenCalledWith({ page: 1, limit: 50, noteSearch: 'hưng yên' }));
    await waitForResult({ shown: [2], gone: [1] });
    expect(searchRules).not.toHaveBeenCalled();

    await user.click(screen.getByRole('checkbox', { name: 'Chọn tất cả quy tắc ở trang này' }));
    expect(screen.getByRole('button', { name: 'Xoá đã chọn (1)' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Xoá đã chọn (1)' }));
    await user.click(await screen.findByRole('button', { name: 'Xoá 1 quy tắc' }));
    await waitFor(() => expect(bulkDelete).toHaveBeenCalledTimes(1));
    expect(bulkDelete).toHaveBeenCalledWith([2]); // chỉ dòng đang hiện, không phải cả 3
  });

  it('hộp xác nhận xoá liệt kê "Đón → Trả" từng quy tắc đã chọn xuyên trang và báo dòng không ở trang đang xem (vẫn bị xoá)', async () => {
    getRules.mockImplementation(async (p?: { page?: number }) =>
      p?.page === 2 ? pageOf([CANONICAL], 51, 2) : pageOf([ONE_WAY, TWO_WAY], 51, 1),
    );
    const user = userEvent.setup();
    render(<PricingMacroManager />);
    await screen.findByTestId('rule-row-1');
    await user.click(screen.getByRole('checkbox', { name: /^Chọn quy tắc #1\b/ }));
    await user.click(screen.getByRole('checkbox', { name: /^Chọn quy tắc #2\b/ }));

    // chuyển sang trang 2 (cùng bộ lọc): hai dòng đã chọn không còn ở trang đang xem, chọn thêm dòng đang hiện
    await user.click(screen.getByRole('button', { name: 'Trang sau' }));
    await waitForResult({ shown: [3], gone: [1, 2] });
    await user.click(screen.getByRole('checkbox', { name: /^Chọn quy tắc #3\b/ }));
    expect(screen.getByRole('button', { name: 'Xoá đã chọn (3)' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Xoá đã chọn (3)' }));
    const list = await screen.findByTestId('bulk-delete-list');
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    expect(list).toHaveTextContent('Hà Nội → Hưng Yên'); // một chiều (#1)
    expect(list).toHaveTextContent('Hà Nội ↔ Hưng Yên'); // hai chiều (#2, #3)
    expect(within(list).getByRole('alert')).toHaveTextContent('2 quy tắc không nằm ở trang đang xem');
  });

  it('xoá hàng loạt: xác nhận → gọi API đúng id, báo kết quả, nạp lại và bỏ vùng chọn', async () => {
    const { user } = await setup();
    bulkDelete.mockResolvedValue({ deleted: [1, 3], missing: [] });

    await user.click(screen.getByRole('checkbox', { name: /^Chọn quy tắc #1\b/ }));
    await user.click(screen.getByRole('checkbox', { name: /^Chọn quy tắc #3\b/ }));
    await user.click(screen.getByRole('button', { name: 'Xoá đã chọn (2)' }));

    // hộp xác nhận: chưa gọi API cho tới khi bấm xác nhận
    expect(bulkDelete).not.toHaveBeenCalled();
    getRules.mockResolvedValue([TWO_WAY]); // sau khi xoá, danh sách còn 1 dòng
    await user.click(await screen.findByRole('button', { name: 'Xoá 2 quy tắc' }));

    await waitFor(() => expect(bulkDelete).toHaveBeenCalledTimes(1));
    expect(bulkDelete.mock.calls[0][0].slice().sort()).toEqual([1, 3]);
    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith(expect.objectContaining({ title: 'Đã xoá 2 quy tắc' })),
    );
    await waitFor(() => expect(screen.queryByTestId('rule-row-1')).not.toBeInTheDocument());
    expect(screen.queryByRole('button', { name: /Xoá đã chọn/ })).not.toBeInTheDocument();
    expect(getRules).toHaveBeenCalledTimes(2); // lần nạp đầu + nạp lại
  });

  it('sửa giá hàng loạt: đặt cùng kiểu + giá trị cho mọi dòng đã chọn, báo kết quả, nạp lại và bỏ vùng chọn', async () => {
    const { user } = await setup();
    updateRule.mockResolvedValue({});
    expect(screen.queryByRole('button', { name: /Sửa giá đã chọn/ })).not.toBeInTheDocument();

    await user.click(screen.getByRole('checkbox', { name: /^Chọn quy tắc #1\b/ }));
    await user.click(screen.getByRole('checkbox', { name: /^Chọn quy tắc #3\b/ }));
    await user.click(screen.getByRole('button', { name: 'Sửa giá đã chọn (2)' }));

    const apply = await screen.findByRole('button', { name: 'Áp dụng cho 2 quy tắc' });
    expect(apply).toBeDisabled(); // chưa nhập giá trị
    await user.type(screen.getByLabelText('Giá trị chung'), '50000');
    expect(updateRule).not.toHaveBeenCalled();
    await user.click(apply);

    await waitFor(() => expect(updateRule).toHaveBeenCalledTimes(2));
    expect(updateRule).toHaveBeenCalledWith(1, { adjustmentType: 'DELTA_AMOUNT', adjustmentValue: 50000 });
    expect(updateRule).toHaveBeenCalledWith(3, { adjustmentType: 'DELTA_AMOUNT', adjustmentValue: 50000 });
    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith(expect.objectContaining({ title: 'Đã sửa 2 quy tắc' })),
    );
    await waitFor(() => expect(screen.queryByRole('button', { name: /Sửa giá đã chọn/ })).not.toBeInTheDocument());
    expect(getRules).toHaveBeenCalledTimes(2);
  });

  it('sửa giá hàng loạt: giá trị ngoài biên bị chặn ngay trong hộp thoại', async () => {
    const { user } = await setup();
    await user.click(screen.getByRole('checkbox', { name: /^Chọn quy tắc #1\b/ }));
    await user.click(screen.getByRole('button', { name: 'Sửa giá đã chọn (1)' }));
    await user.type(await screen.findByLabelText('Giá trị chung'), '1.5'); // tiền cộng/trừ phải nguyên đồng
    expect(await screen.findByRole('alert')).toHaveTextContent('số nguyên');
    expect(screen.getByRole('button', { name: 'Áp dụng cho 1 quy tắc' })).toBeDisabled();
  });

  it('sửa giá hàng loạt: một luật lỗi → báo X/N, giữ lại dòng lỗi được chọn để thử lại, hộp thoại vẫn mở', async () => {
    const { user } = await setup();
    updateRule.mockImplementation(async (id: number) => {
      if (id === 3) throw new Error('Giá vượt biên');
      return {};
    });
    await user.click(screen.getByRole('checkbox', { name: /^Chọn quy tắc #1\b/ }));
    await user.click(screen.getByRole('checkbox', { name: /^Chọn quy tắc #3\b/ }));
    await user.click(screen.getByRole('button', { name: 'Sửa giá đã chọn (2)' }));
    await user.type(await screen.findByLabelText('Giá trị chung'), '10000');
    await user.click(screen.getByRole('button', { name: 'Áp dụng cho 2 quy tắc' }));

    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Đã sửa 1/2 quy tắc', variant: 'destructive' }),
      ),
    );
    expect(screen.getByRole('button', { name: 'Áp dụng cho 1 quy tắc' })).toBeInTheDocument();
    // checkbox nằm sau lớp modal (aria-hidden) nên phải tìm với hidden: true
    expect(screen.getByRole('checkbox', { name: /^Chọn quy tắc #3\b/, hidden: true })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /^Chọn quy tắc #1\b/, hidden: true })).not.toBeChecked();
  });

  it('sửa giá hàng loạt: xem trước cũ → mới, cảnh báo trộn theo ghế/theo chuyến và luật sàn/trần', async () => {
    const carpool = rule({ id: 1, name: 'Ghép A', serviceType: 'CARPOOL' });
    const wholeCar = rule({ id: 2, name: 'Bao B', serviceType: 'CONVENIENT' });
    const legacy = rule({ id: 3, name: 'Sàn C', serviceType: 'CONVENIENT', adjustmentType: 'MIN_FLOOR' });
    const { user } = await setup([carpool, wholeCar, legacy]);
    await user.click(screen.getByRole('checkbox', { name: 'Chọn tất cả quy tắc ở trang này' }));
    await user.click(screen.getByRole('button', { name: 'Sửa giá đã chọn (3)' }));
    await user.type(await screen.findByLabelText('Giá trị chung'), '50000');

    const list = screen.getByTestId('bulk-edit-list');
    expect(list).toHaveTextContent('+30.000 đ/ghế → +50.000 đ/ghế'); // Ghép A
    expect(list).toHaveTextContent('+30.000 đ → +50.000 đ'); // Bao B (theo chuyến)
    expect(list).toHaveTextContent('Sàn: 30.000 đ → +50.000 đ');
    expect(list).toHaveTextContent('trộn 1 quy tắc tính THEO GHẾ');
    expect(list).toHaveTextContent('1 quy tắc đang là kiểu sàn/trần');
    expect(within(list).queryByText(/không nằm ở trang đang xem/)).not.toBeInTheDocument();
  });

  it('danh sách trong hộp xác nhận rút gọn sau 8 tên, ghi số còn lại; không có cảnh báo ẩn khi mọi dòng đang hiện', async () => {
    const many = Array.from({ length: 12 }, (_, i) => rule({ id: i + 1, name: `Luật ${i + 1}` }));
    const { user } = await setup(many);
    await user.click(screen.getByRole('checkbox', { name: 'Chọn tất cả quy tắc ở trang này' }));
    await user.click(screen.getByRole('button', { name: 'Xoá đã chọn (12)' }));
    const list = await screen.findByTestId('bulk-delete-list');
    expect(within(list).getAllByRole('listitem')).toHaveLength(8);
    expect(list).toHaveTextContent('… và 4 quy tắc khác.');
    expect(within(list).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('xoá hàng loạt: báo cả số quy tắc "không còn tồn tại" (đã bị người khác xoá)', async () => {
    const { user } = await setup();
    bulkDelete.mockResolvedValue({ deleted: [1], missing: [3] });
    await user.click(screen.getByRole('checkbox', { name: /^Chọn quy tắc #1\b/ }));
    await user.click(screen.getByRole('checkbox', { name: /^Chọn quy tắc #3\b/ }));
    await user.click(screen.getByRole('button', { name: 'Xoá đã chọn (2)' }));
    await user.click(await screen.findByRole('button', { name: 'Xoá 2 quy tắc' }));

    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Đã xoá 1 quy tắc', description: '1 quy tắc không còn tồn tại.' }),
      ),
    );
  });

  it('xoá hàng loạt lỗi: báo lỗi đỏ và GIỮ vùng chọn để bấm thử lại', async () => {
    const { user } = await setup();
    bulkDelete.mockRejectedValue(new Error('Mất kết nối'));
    await user.click(screen.getByRole('checkbox', { name: /^Chọn quy tắc #1\b/ }));
    await user.click(screen.getByRole('button', { name: 'Xoá đã chọn (1)' }));
    await user.click(await screen.findByRole('button', { name: 'Xoá 1 quy tắc' }));

    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Lỗi xoá hàng loạt', variant: 'destructive' }),
      ),
    );
    // dòng vẫn còn trong danh sách (nạp lại trả cùng dữ liệu) nên vẫn đang được chọn
    await waitFor(() => expect(screen.getByRole('button', { name: 'Xoá đã chọn (1)' })).toBeInTheDocument());
  });

  it('chọn hơn 500 quy tắc: gọi API theo từng lô ≤ 500 (backend từ chối > 500 id)', async () => {
    const many = Array.from({ length: 501 }, (_, i) => rule({ id: i + 1, name: `R${i + 1}` }));
    const { user } = await setup(many);
    bulkDelete.mockImplementation(async (ids: number[]) => ({ deleted: ids, missing: [] }));

    await user.click(screen.getByRole('checkbox', { name: 'Chọn tất cả quy tắc ở trang này' }));
    await user.click(screen.getByRole('button', { name: 'Xoá đã chọn (501)' }));
    await user.click(await screen.findByRole('button', { name: 'Xoá 501 quy tắc' }));

    await waitFor(() => expect(bulkDelete).toHaveBeenCalledTimes(2), { timeout: 10_000 });
    const sizes = bulkDelete.mock.calls.map((c) => c[0].length).sort((a, b) => b - a);
    expect(sizes).toEqual([500, 1]);
    const all = bulkDelete.mock.calls.flatMap((c) => c[0] as number[]);
    expect(new Set(all).size).toBe(501); // không mất, không trùng
    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith(expect.objectContaining({ title: 'Đã xoá 501 quy tắc' })),
    );
  }, 60_000);

  it('tắt hàng loạt: hiện "Tắt đã chọn (N)", xác nhận liệt kê quy tắc + báo ẩn, gọi API theo lô ≤ 500, báo kết quả và bỏ chọn', async () => {
    getRules.mockImplementation(async (p?: { page?: number }) =>
      p?.page === 2 ? pageOf([CANONICAL], 51, 2) : pageOf([ONE_WAY, TWO_WAY], 51, 1),
    );
    const user = userEvent.setup();
    render(<PricingMacroManager />);
    await screen.findByTestId('rule-row-1');
    expect(screen.queryByRole('button', { name: /Tắt đã chọn/ })).not.toBeInTheDocument();

    bulkDisable.mockResolvedValue({ disabled: [1], alreadyInactive: [2], missing: [3] });

    await user.click(screen.getByRole('checkbox', { name: /^Chọn quy tắc #1\b/ }));
    await user.click(screen.getByRole('checkbox', { name: /^Chọn quy tắc #2\b/ }));

    // sang trang 2 (cùng bộ lọc) để #1, #2 thành ngoài trang đang xem
    await user.click(screen.getByRole('button', { name: 'Trang sau' }));
    await waitForResult({ shown: [3], gone: [1, 2] });
    await user.click(screen.getByRole('checkbox', { name: /^Chọn quy tắc #3\b/ }));

    expect(screen.getByRole('button', { name: 'Tắt đã chọn (3)' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tắt đã chọn (3)' }));

    const list = await screen.findByTestId('bulk-disable-list');
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    expect(within(list).getByRole('alert')).toHaveTextContent('2 quy tắc không nằm ở trang đang xem');
    expect(bulkDisable).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Tắt 3 quy tắc' }));

    await waitFor(() => expect(bulkDisable).toHaveBeenCalledTimes(1));
    expect(bulkDisable.mock.calls[0][0].slice().sort((a: number, b: number) => a - b)).toEqual([1, 2, 3]);
    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Đã tắt 1 quy tắc',
          description: '1 quy tắc đã tắt sẵn. 1 quy tắc không còn tồn tại.',
        }),
      ),
    );
    await waitFor(() => expect(screen.queryByRole('button', { name: /Tắt đã chọn/ })).not.toBeInTheDocument());
  });

  it('tắt hàng loạt lỗi: báo lỗi đỏ và GIỮ vùng chọn để thử lại; nút "Bỏ chọn" xoá sạch vùng chọn', async () => {
    const { user } = await setup();
    bulkDisable.mockRejectedValue(new Error('Mất kết nối'));

    await user.click(screen.getByRole('checkbox', { name: /^Chọn quy tắc #1\b/ }));
    await user.click(screen.getByRole('button', { name: 'Tắt đã chọn (1)' }));
    await user.click(await screen.findByRole('button', { name: 'Tắt 1 quy tắc' }));

    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Lỗi tắt hàng loạt', variant: 'destructive' }),
      ),
    );
    await waitFor(() => expect(screen.getByRole('button', { name: 'Tắt đã chọn (1)' })).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Bỏ chọn' }));
    expect(screen.queryByRole('button', { name: /Tắt đã chọn/ })).not.toBeInTheDocument();
  });

  it('tắt hàng loạt hơn 500 quy tắc: tự chia lô ≤ 500 và hỗ trợ chọn tất cả khớp bộ lọc nhiều trang', async () => {
    const allFiltered = Array.from({ length: 502 }, (_, i) =>
      rule({ id: i + 1, name: `F${i + 1}`, note: 'khuyến mãi tết' }),
    );
    const { user } = await setup();
    bulkDisable.mockImplementation(async (ids: number[]) => ({
      disabled: ids,
      alreadyInactive: [],
      missing: [],
    }));

    noteListReturns((_q, p) => {
      const page = p?.page ?? 1;
      const limit = p?.limit ?? 50;
      return {
        items: allFiltered.slice((page - 1) * limit, page * limit),
        total: allFiltered.length,
        page,
        limit,
      };
    });

    await user.type(qBox(), 'khuyến mãi');
    await waitFor(() => expect(screen.getByText(/Hiển thị 1–50 \/ 502 quy tắc/)).toBeInTheDocument());

    await user.click(screen.getByRole('checkbox', { name: 'Chọn tất cả quy tắc ở trang này' }));
    const banner = await screen.findByTestId('select-all-matching-banner');
    expect(banner).toHaveTextContent('Đã chọn 50 quy tắc ở trang này');

    await user.click(within(banner).getByRole('button', { name: 'Chọn tất cả 502 quy tắc khớp bộ lọc' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Tắt đã chọn (502)' })).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Tắt đã chọn (502)' }));
    await user.click(await screen.findByRole('button', { name: 'Tắt 502 quy tắc' }));

    await waitFor(() => expect(bulkDisable).toHaveBeenCalledTimes(2), { timeout: 10_000 });
    const sizes = bulkDisable.mock.calls.map((c) => c[0].length).sort((a, b) => b - a);
    expect(sizes).toEqual([500, 2]);
    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith(expect.objectContaining({ title: 'Đã tắt 502 quy tắc' })),
    );
  }, 30_000);

  it('bật/tắt nhanh chỉ gửi {isActive} (cập nhật nhẹ, không kích hoạt kiểm tra lại giá trị cũ)', async () => {
    const { user } = await setup();
    updateRule.mockResolvedValue({ ...ONE_WAY, isActive: false });
    await user.click(within(rowOf('Một chiều HN-HY')).getByRole('button', { name: 'Bật' }));
    await waitFor(() => expect(updateRule).toHaveBeenCalledTimes(1));
    expect(updateRule).toHaveBeenCalledWith(1, { isActive: false });
  });

  it('"Thêm quy tắc" mở hộp thoại nhiều xã; không còn nút "Tạo hàng loạt"; hộp thoại báo xong thì nạp lại danh sách', async () => {
    const { user } = await setup();
    expect(screen.queryByRole('button', { name: /Tạo hàng loạt/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: /Tạo hàng loạt/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Thêm quy tắc/ }));
    const dlg = await screen.findByRole('dialog', { name: /Tạo hàng loạt/ });
    expect(getRules).toHaveBeenCalledTimes(1);
    await user.click(within(dlg).getByRole('button', { name: 'giả-lập-xong' }));
    await waitFor(() => expect(getRules).toHaveBeenCalledTimes(2));
  });
});

describe('PricingMacroManager — tạo/sửa một quy tắc', () => {
  beforeEach(() => {
    toastMock.mockReset();
    getRules.mockReset();
    getProvinces.mockReset().mockResolvedValue(PROVINCES);
    getWards.mockReset().mockResolvedValue([]);
    createRule.mockReset();
    updateRule.mockReset();
    deleteRule.mockReset();
    bulkDelete.mockReset();
    searchRules.mockReset();
    matchRules.mockReset();
    bandWarnings.mockReset().mockResolvedValue({ band: {}, warnings: [] });
  });

  // Tạo mới đi qua hộp thoại nhiều xã (macro-bulk-dialog.test.tsx); form một luật chỉ còn để SỬA.
  async function openCreate(user: ReturnType<typeof userEvent.setup>, _label: string, target = 'Một chiều HN-HY') {
    await user.click(screen.getByRole('button', { name: new RegExp(`^Sửa quy tắc #${NAME_ID[target]}\\b`) }));
    const dlg = await screen.findByRole('dialog', { name: /Chỉnh sửa quy tắc macro/ });
    return dlg;
  }

  it('bỏ tích "cả chiều ngược" → gửi isBidirectional=false (luật một chiều có chủ ý)', async () => {
    const { user } = await setup([ONE_WAY, TWO_WAY]);
    updateRule.mockResolvedValue({ ...ONE_WAY, id: 11, isBidirectional: false });
    const dlg = await openCreate(user, 'Luật một chiều', 'Hai chiều HN-HY');
    await user.click(within(dlg).getByRole('checkbox', { name: /Áp dụng cả chiều ngược/ }));

    await user.click(within(dlg).getByRole('button', { name: 'Lưu quy tắc' }));
    await waitFor(() => expect(updateRule).toHaveBeenCalledTimes(1));
    expect(updateRule.mock.calls[0][1]).toMatchObject({ isBidirectional: false });
    expect(updateRule.mock.calls[0][1]).not.toHaveProperty('name'); // tên không còn nhập/gửi
    expect(toastMock).not.toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' }));
  });

  it('backend CŨ bỏ qua isBidirectional: cảnh báo đỏ, KHÔNG báo "thành công" như thể đã hai chiều', async () => {
    const { user } = await setup([ONE_WAY, TWO_WAY]);
    // Backend cũ: whitelist cắt field lạ, luật trả về không có isBidirectional.
    updateRule.mockResolvedValue({ ...ONE_WAY, id: 12 });
    const dlg = await openCreate(user, 'Luật hai chiều', 'Hai chiều HN-HY');
    await user.click(within(dlg).getByRole('button', { name: 'Lưu quy tắc' }));

    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Máy chủ chưa hỗ trợ quy tắc hai chiều',
          variant: 'destructive',
        }),
      ),
    );
    expect(toastMock).not.toHaveBeenCalledWith(expect.objectContaining({ title: 'Cập nhật quy tắc macro thành công' }));
  });

  it('chủ động bỏ hai chiều thì backend cũ KHÔNG bị cảnh báo oan', async () => {
    const { user } = await setup([ONE_WAY, TWO_WAY]);
    updateRule.mockResolvedValue({ ...ONE_WAY, id: 13 }); // không có isBidirectional
    const dlg = await openCreate(user, 'Luật thường', 'Hai chiều HN-HY');
    await user.click(within(dlg).getByRole('checkbox', { name: /Áp dụng cả chiều ngược/ }));
    await user.click(within(dlg).getByRole('button', { name: 'Lưu quy tắc' }));
    await waitFor(() => expect(updateRule).toHaveBeenCalledTimes(1));
    expect(toastMock).not.toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' }));
  });

  it('form quy tắc KHÔNG có ô "nhân theo số ghế"; kiểu điều chỉnh mặc định là cộng/trừ tiền', async () => {
    const { user } = await setup([ONE_WAY]);
    const dlg = await openCreate(user, 'Luật kiểm lựa chọn');
    expect(within(dlg).queryByText(/Áp dụng nhân theo số ghế/)).not.toBeInTheDocument();
    expect(within(dlg).queryByRole('checkbox', { name: /số ghế/i })).not.toBeInTheDocument();
    const triggers = within(dlg).getAllByRole('combobox').map((t) => t.textContent ?? '');
    expect(triggers.some((t) => /Cộng\/Trừ tiền/.test(t))).toBe(true);
    expect(within(dlg).queryByText(/sàn|trần/i)).not.toBeInTheDocument();
  });

  it('mã nguồn form KHÔNG đưa Giá sàn/Giá trần thành lựa chọn tĩnh (chỉ hiện có điều kiện cho luật cũ)', () => {
    // Radix Select không mở được ổn định trong jsdom ⇒ gác bằng nguồn: không còn SelectItem cố định cho 2 loại này.
    const src = readFileSync(
      resolve(__dirname, 'pricing-macro-manager.tsx'),
      'utf-8',
    );
    expect(src).not.toMatch(/<SelectItem value="MIN_FLOOR"/);
    expect(src).not.toMatch(/<SelectItem value="MAX_CEILING"/);
    expect(src).toMatch(/isLegacyAdjustmentType\(formData\.adjustmentType\)/);
  });

  it('lưu xong có cảnh báo của backend: toast nêu số cảnh báo + nội dung (không chặn, không đỏ)', async () => {
    const { user } = await setup([ONE_WAY]);
    updateRule.mockResolvedValue({
      ...ONE_WAY,
      id: 14,
      isBidirectional: true,
      warnings: [
        { code: 'XUNG_DOT_CUNG_CAP', ruleId: 1, message: 'Chồng phạm vi với "Một chiều HN-HY" nhưng khác mức.' },
        { code: 'PHAN_TRAM_NGOAI_BANG', ruleId: null, message: 'Luật % lọt ngoài băng chặn.' },
      ],
    });
    const dlg = await openCreate(user, 'Luật có cảnh báo');
    await user.click(within(dlg).getByRole('button', { name: 'Lưu quy tắc' }));

    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Cập nhật quy tắc macro thành công',
          description: expect.stringContaining('Có 2 cảnh báo'),
        }),
      ),
    );
    expect(toastMock).not.toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' }));
  });

  it('GET band-warnings có cảnh báo → hiện khung vàng; không có → không hiện', async () => {
    bandWarnings.mockResolvedValue({
      band: { minRatio: 0.2, maxRatio: 3, minAbsolute: 20000, maxAbsolute: 300000 },
      warnings: [{ code: 'PHAN_TRAM_NGOAI_BANG', ruleId: 5, message: 'Luật #5 (+150%) lọt ngoài băng.' }],
    });
    await setup([ONE_WAY]);
    const box = await screen.findByTestId('band-warnings');
    expect(box).toHaveTextContent('1 quy tắc % đang bật có thể làm báo giá bị từ chối');
    expect(box).toHaveTextContent('Luật #5 (+150%) lọt ngoài băng.');
  });

  it('band-warnings lỗi (backend cũ / thiếu quyền) → bỏ qua, danh sách vẫn hiện, không toast lỗi', async () => {
    bandWarnings.mockRejectedValue(new Error('403'));
    await setup([ONE_WAY]);
    expect(screen.queryByTestId('band-warnings')).not.toBeInTheDocument();
    expect(toastMock).not.toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' }));
  });

  it('luật CŨ kiểu giá sàn: hiện "ngừng áp dụng" ở bảng; mở sửa thì có ghi chú đổi/xoá', async () => {
    const floor = rule({ id: 20, name: 'Sàn cũ', adjustmentType: 'MIN_FLOOR', adjustmentValue: 150000 });
    const { user } = await setup([floor]);
    expect(within(rowOf('Sàn cũ')).getByText('ngừng áp dụng')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Sửa quy tắc #20\b/ }));
    const dlg = await screen.findByRole('dialog', { name: /Chỉnh sửa quy tắc macro/ });
    expect(within(dlg).getByRole('note')).toHaveTextContent('không còn được áp dụng vào giá');
  });

  it('giá trị ngoài biên bị chặn ở client: không gọi API, báo lý do', async () => {
    const { user } = await setup([ONE_WAY]);
    const dlg = await openCreate(user, 'Luật quá tay');
    const value = within(dlg).getByPlaceholderText(/Ví dụ: -20000/);
    fireEvent.change(value, { target: { value: '3000000' } }); // > ±2.000.000
    // submit thẳng form (bỏ qua ràng buộc min/max gốc của trình duyệt) để chạm đúng lớp kiểm tra trong code
    const form = dlg.querySelector('form') as HTMLFormElement;
    fireEvent.submit(form);

    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Giá trị chưa hợp lệ', variant: 'destructive' }),
      ),
    );
    expect(updateRule).not.toHaveBeenCalled();
  });

  it('sửa luật hai chiều: hộp "cả chiều ngược" đã tích; lưu giữ nguyên isBidirectional=true', async () => {
    const { user } = await setup([ONE_WAY, TWO_WAY]);
    updateRule.mockResolvedValue({ ...TWO_WAY });
    await user.click(screen.getByRole('button', { name: /^Sửa quy tắc #2\b/ }));
    const dlg = await screen.findByRole('dialog', { name: /Chỉnh sửa quy tắc macro/ });
    expect(within(dlg).getByRole('checkbox', { name: /Áp dụng cả chiều ngược/ })).toBeChecked();

    await user.click(within(dlg).getByRole('button', { name: 'Lưu quy tắc' }));
    await waitFor(() => expect(updateRule).toHaveBeenCalledTimes(1));
    expect(updateRule.mock.calls[0][0]).toBe(2);
    expect(updateRule.mock.calls[0][1]).toMatchObject({ isBidirectional: true });
    expect(toastMock).toHaveBeenCalledWith({ title: 'Cập nhật quy tắc macro thành công' });
  });

  it('sửa luật tạo từ API (RIDE/CAR_4): form quy về CONVENIENT/4SEATS thay vì để ô chọn trống', async () => {
    const { user } = await setup([CANONICAL]);
    updateRule.mockResolvedValue({ ...CANONICAL });
    await user.click(screen.getByRole('button', { name: /^Sửa quy tắc #3\b/ }));
    const dlg = await screen.findByRole('dialog', { name: /Chỉnh sửa quy tắc macro/ });
    await user.click(within(dlg).getByRole('button', { name: 'Lưu quy tắc' }));

    await waitFor(() => expect(updateRule).toHaveBeenCalledTimes(1));
    expect(updateRule.mock.calls[0][1]).toMatchObject({
      serviceType: 'CONVENIENT',
      vehicleType: '4SEATS',
    });
  });

  it('sửa luật dịch vụ/xe LẠ (DELIVERY, CAR_16): hiện "Khác: …" và lưu GIỮ NGUYÊN, không nới thành ALL', async () => {
    const odd = rule({ id: 7, name: 'Giao hàng', serviceType: 'DELIVERY', vehicleType: 'CAR_16' });
    const { user } = await setup([odd]);
    updateRule.mockResolvedValue({ ...odd });
    await user.click(screen.getByRole('button', { name: /^Sửa quy tắc #7\b/ }));
    const dlg = await screen.findByRole('dialog', { name: /Chỉnh sửa quy tắc macro/ });
    // ô chọn (Radix trigger) thật sự HIỂN THỊ giá trị lạ, không để trống
    const triggers = within(dlg).getAllByRole('combobox').map((t) => t.textContent);
    expect(triggers).toContain('Khác: DELIVERY');
    expect(triggers).toContain('Khác: CAR_16');

    await user.click(within(dlg).getByRole('button', { name: 'Lưu quy tắc' }));
    await waitFor(() => expect(updateRule).toHaveBeenCalledTimes(1));
    expect(updateRule.mock.calls[0][1]).toMatchObject({ serviceType: 'DELIVERY', vehicleType: 'CAR_16' });
  });

  it('xoá một quy tắc: chỉ gọi API sau khi xác nhận', async () => {
    const { user } = await setup([ONE_WAY, TWO_WAY]);
    deleteRule.mockResolvedValue(undefined);
    await user.click(screen.getByRole('button', { name: /^Xoá quy tắc #2\b/ }));
    expect(deleteRule).not.toHaveBeenCalled();
    await user.click(await screen.findByRole('button', { name: 'Xoá quy tắc' }));
    await waitFor(() => expect(deleteRule).toHaveBeenCalledWith(2));
  });
});

describe('PricingMacroManager — ô chọn tỉnh / xã (Combobox có ô tìm)', () => {
  const HN_WARDS = [
    { code: '00001', name: 'Sơn Đồng', provinceCode: '01' },
    { code: '00002', name: 'Cầu Giấy', provinceCode: '01' },
    { code: '00003', name: 'Hoàng Mai', provinceCode: '01' },
  ];

  beforeEach(() => {
    toastMock.mockReset();
    getRules.mockReset();
    getProvinces.mockReset().mockResolvedValue(PROVINCES);
    getWards.mockReset().mockImplementation(async (code: string) => (code === '01' ? HN_WARDS : []));
    getZones.mockReset().mockResolvedValue([]);
    updateRule.mockReset();
    deleteRule.mockReset();
    bulkDelete.mockReset();
    searchRules.mockReset();
    matchRules.mockReset();
    bandWarnings.mockReset().mockResolvedValue({ band: {}, warnings: [] });
  });

  async function openForm(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole('button', { name: /^Sửa quy tắc #50\b/ }));
    return await screen.findByRole('dialog', { name: /Chỉnh sửa quy tắc macro/ });
  }

  const ANYWHERE = rule({ id: 50, name: 'Luật toàn quốc', originProvinceCode: null, destProvinceCode: null });

  type Slot = 'origin-province' | 'origin-ward' | 'dest-province' | 'dest-ward';
  const slot = (dlg: HTMLElement, id: Slot) => dlg.querySelector(`#macro-${id}`) as HTMLSelectElement;
  const shown = (el: HTMLSelectElement) => el.selectedOptions[0]?.textContent;
  const optionLabels = (el: HTMLSelectElement) => Array.from(el.options).map((o) => o.textContent);

  it('ban đầu: "Toàn quốc (Bất kỳ)" ở ô tỉnh; ô xã bị khoá, nhắc "Chọn tỉnh trước"', async () => {
    const { user } = await setup([ANYWHERE]);
    const dlg = await openForm(user);
    for (const side of ['origin', 'dest'] as const) {
      const prov = slot(dlg, `${side}-province`);
      expect(shown(prov)).toBe('Toàn quốc (Bất kỳ)');
      expect(optionLabels(prov)).toEqual(['Toàn quốc (Bất kỳ)', 'Hà Nội', 'Hưng Yên']); // "tất cả" đứng đầu
      const ward = slot(dlg, `${side}-ward`);
      expect(ward).toBeDisabled();
      expect(shown(ward)).toBe('Chọn tỉnh trước');
    }
  });

  it('chọn tỉnh nạp xã của tỉnh đó, mở khoá ô xã (mục "Toàn bộ tỉnh" đứng đầu); chọn xã rồi lưu đúng mã', async () => {
    const { user } = await setup([ANYWHERE]);
    updateRule.mockResolvedValue({ ...ANYWHERE });
    const dlg = await openForm(user);

    await user.selectOptions(slot(dlg, 'origin-province'), '01');
    await waitFor(() => expect(getWards).toHaveBeenCalledWith('01'));
    await waitFor(() => expect(slot(dlg, 'origin-ward')).toBeEnabled());
    expect(optionLabels(slot(dlg, 'origin-ward'))).toEqual(['Toàn bộ tỉnh (Mọi xã)', 'Sơn Đồng', 'Cầu Giấy', 'Hoàng Mai']);
    expect(shown(slot(dlg, 'origin-ward'))).toBe('Toàn bộ tỉnh (Mọi xã)');

    await user.selectOptions(slot(dlg, 'origin-ward'), '00001');
    expect(shown(slot(dlg, 'origin-ward'))).toBe('Sơn Đồng');

    await user.click(within(dlg).getByRole('button', { name: 'Lưu quy tắc' }));
    await waitFor(() => expect(updateRule).toHaveBeenCalledTimes(1));
    expect(updateRule.mock.calls[0][1]).toMatchObject({
      originProvinceCode: '01',
      originWardCode: '00001',
      destProvinceCode: null,
      destWardCode: null,
    });
  });

  it('điểm đặc biệt đang bật của tỉnh hiện trong ô xã (đứng trước xã); chọn rồi lưu gửi ZONE:<mã>; vùng tắt/tỉnh khác không hiện', async () => {
    getZones.mockResolvedValue([
      { code: 'NOIBAI', name: 'Sân bay Nội Bài', provinceCode: '01', provinceName: 'Hà Nội', kind: 'AIRPORT', active: true },
      { code: 'OLD', name: 'Vùng tắt', provinceCode: '01', provinceName: 'Hà Nội', kind: 'AIRPORT', active: false },
      { code: 'HY1', name: 'Vùng Hưng Yên', provinceCode: '33', provinceName: 'Hưng Yên', kind: 'AIRPORT', active: true },
    ]);
    const { user } = await setup([ANYWHERE]);
    updateRule.mockResolvedValue({ ...ANYWHERE });
    const dlg = await openForm(user);
    await user.selectOptions(slot(dlg, 'origin-province'), '01');
    await waitFor(() => expect(slot(dlg, 'origin-ward')).toBeEnabled());
    await waitFor(() =>
      expect(optionLabels(slot(dlg, 'origin-ward'))).toEqual([
        'Toàn bộ tỉnh (Mọi xã)',
        'Sân bay Nội Bài (điểm đặc biệt)',
        'Sơn Đồng',
        'Cầu Giấy',
        'Hoàng Mai',
      ]),
    );
    await user.selectOptions(slot(dlg, 'origin-ward'), 'ZONE:NOIBAI');
    await user.click(within(dlg).getByRole('button', { name: 'Lưu quy tắc' }));
    await waitFor(() => expect(updateRule).toHaveBeenCalledTimes(1));
    expect(updateRule.mock.calls[0][1]).toMatchObject({ originProvinceCode: '01', originWardCode: 'ZONE:NOIBAI' });
  });

  it('"Toàn bộ tỉnh" trả xã về rỗng; "Toàn quốc" xoá cả tỉnh lẫn xã và khoá lại ô xã', async () => {
    const { user } = await setup([ANYWHERE]);
    updateRule.mockResolvedValue({ ...ANYWHERE });
    const dlg = await openForm(user);

    await user.selectOptions(slot(dlg, 'dest-province'), '01');
    await waitFor(() => expect(slot(dlg, 'dest-ward')).toBeEnabled());
    await user.selectOptions(slot(dlg, 'dest-ward'), '00002');
    expect(shown(slot(dlg, 'dest-ward'))).toBe('Cầu Giấy');

    await user.selectOptions(slot(dlg, 'dest-ward'), '__ALL__');
    expect(shown(slot(dlg, 'dest-ward'))).toBe('Toàn bộ tỉnh (Mọi xã)');

    await user.selectOptions(slot(dlg, 'dest-ward'), '00003');
    await user.selectOptions(slot(dlg, 'dest-province'), '__ALL__');
    expect(shown(slot(dlg, 'dest-province'))).toBe('Toàn quốc (Bất kỳ)');
    expect(slot(dlg, 'dest-ward')).toBeDisabled();
    expect(shown(slot(dlg, 'dest-ward'))).toBe('Chọn tỉnh trước');

    await user.click(within(dlg).getByRole('button', { name: 'Lưu quy tắc' }));
    await waitFor(() => expect(updateRule).toHaveBeenCalledTimes(1));
    expect(updateRule.mock.calls[0][1]).toMatchObject({ destProvinceCode: null, destWardCode: null });
  });

  it('bấm lại tỉnh / xã đang chọn (Combobox trả undefined) thì giữ nguyên, không đặt lại về "tất cả"', async () => {
    const { user } = await setup([ANYWHERE]);
    const dlg = await openForm(user);

    await user.selectOptions(slot(dlg, 'origin-province'), '01');
    await waitFor(() => expect(slot(dlg, 'origin-ward')).toBeEnabled());
    await user.selectOptions(slot(dlg, 'origin-ward'), '00003');

    await user.click(screen.getByRole('button', { name: 'bấm lại macro-origin-ward' }));
    await user.click(screen.getByRole('button', { name: 'bấm lại macro-origin-province' }));
    expect(shown(slot(dlg, 'origin-province'))).toBe('Hà Nội');
    expect(shown(slot(dlg, 'origin-ward'))).toBe('Hoàng Mai');
    expect(getWards).toHaveBeenCalledTimes(1);
  });

  it('sửa luật có sẵn: tỉnh và xã hiện đúng tên (xã chưa nạp xong thì hiện mã, không để ô trống)', async () => {
    const withWard = rule({ id: 40, name: 'Có xã', originProvinceCode: '01', originWardCode: '00002' });
    const { user } = await setup([withWard]);
    await user.click(screen.getByRole('button', { name: /^Sửa quy tắc #40\b/ }));
    const dlg = await screen.findByRole('dialog', { name: /Chỉnh sửa quy tắc macro/ });
    expect(shown(slot(dlg, 'origin-province'))).toBe('Hà Nội');
    expect(shown(slot(dlg, 'dest-province'))).toBe('Hưng Yên');
    await waitFor(() => expect(shown(slot(dlg, 'origin-ward'))).toBe('Cầu Giấy'));
  });
});

describe('PricingMacroManager — bỏ tên quy tắc + phân trang', () => {
  beforeEach(() => {
    toastMock.mockReset();
    getRules.mockReset();
    getProvinces.mockReset().mockResolvedValue(PROVINCES);
    getWards.mockReset().mockResolvedValue([]);
    updateRule.mockReset();
    deleteRule.mockReset();
    bulkDelete.mockReset();
    searchRules.mockReset();
    matchRules.mockReset();
    bandWarnings.mockReset().mockResolvedValue({ band: {}, warnings: [] });
  });

  it('không còn cột/ô "Tên quy tắc"; dòng hiện điểm đón/trả (tên xã nếu có) + nhãn 2 chiều + ghi chú', async () => {
    const r = rule({
      id: 9,
      name: 'tên cũ không hiển thị',
      isBidirectional: true,
      originWardCode: '13285',
      originWardName: 'Phường Phủ Lý',
      destWardCode: 'ZONE:NOIBAI',
      destWardName: 'Sân bay Nội Bài',
      note: 'Dịp lễ',
    });
    getRules.mockResolvedValue(pageOf([r], 1));
    render(<PricingMacroManager />);
    const row = await screen.findByTestId('rule-row-9');
    expect(screen.queryByRole('columnheader', { name: /Tên quy tắc/ })).not.toBeInTheDocument();
    expect(within(row).queryByText('tên cũ không hiển thị')).not.toBeInTheDocument();
    expect(within(row).getByText('Phường Phủ Lý')).toBeInTheDocument();
    expect(within(row).getByText('Sân bay Nội Bài')).toBeInTheDocument();
    expect(within(row).getByText('2 chiều')).toBeInTheDocument();
    expect(within(row).getByText('Dịp lễ')).toBeInTheDocument();
    // nhãn truy cập dùng "Đón ↔ Trả", có mã luật
    expect(
      screen.getByRole('button', { name: 'Sửa quy tắc #9 Phường Phủ Lý (Hà Nội) ↔ Sân bay Nội Bài (Hưng Yên)' }),
    ).toBeInTheDocument();
  });

  it('backend cũ không trả tên xã ⇒ hiện mã, không vỡ', async () => {
    getRules.mockResolvedValue(pageOf([rule({ id: 8, originWardCode: '13285' })], 1));
    render(<PricingMacroManager />);
    expect(within(await screen.findByTestId('rule-row-8')).getByText('Xã #13285')).toBeInTheDocument();
  });

  it('form sửa không có ô tên và không gửi tên (backend giữ nguyên tên cũ)', async () => {
    const { user } = await setup([ONE_WAY]);
    updateRule.mockResolvedValue({ ...ONE_WAY });
    await user.click(screen.getByRole('button', { name: /^Sửa quy tắc #1\b/ }));
    const dlg = await screen.findByRole('dialog', { name: /Chỉnh sửa quy tắc macro/ });
    expect(within(dlg).queryByText(/Tên quy tắc/)).not.toBeInTheDocument();
    await user.click(within(dlg).getByRole('button', { name: 'Lưu quy tắc' }));
    await waitFor(() => expect(updateRule).toHaveBeenCalledTimes(1));
    expect(updateRule.mock.calls[0][1]).not.toHaveProperty('name');
  });

  it('mặc định 50 dòng/trang; thanh phân trang cho biết khoảng đang xem và tổng', async () => {
    getRules.mockResolvedValue(pageOf([ONE_WAY, TWO_WAY], 120));
    render(<PricingMacroManager />);
    await screen.findByTestId('rule-row-1');
    expect(getRules).toHaveBeenCalledWith({ page: 1, limit: 50 });
    expect(screen.getByTestId('rules-pager')).toHaveTextContent('Hiển thị 1–2 / 120 quy tắc');
    expect(screen.getByTestId('rules-pager')).toHaveTextContent('Trang 1 / 3');
    expect(screen.getByRole('button', { name: 'Trang trước' })).toBeDisabled();
  });

  it('chọn số dòng/trang: gọi lại với limit mới và về trang 1', async () => {
    getRules.mockResolvedValue(pageOf([ONE_WAY], 120));
    render(<PricingMacroManager />);
    await screen.findByTestId('rule-row-1');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Trang sau' }));
    await waitFor(() => expect(getRules).toHaveBeenLastCalledWith({ page: 2, limit: 50 }));
    await user.selectOptions(screen.getByLabelText('Số dòng mỗi trang'), '100');
    await waitFor(() => expect(getRules).toHaveBeenLastCalledWith({ page: 1, limit: 100 }));
    expect(screen.getByTestId('rules-pager')).toHaveTextContent('Trang 1 / 2');
  });

  it('Trang sau/Trước đổi trang; ở trang cuối nút Sau bị khoá', async () => {
    getRules.mockImplementation(async (p: { page: number }) =>
      pageOf([rule({ id: 100 + p.page })], 120, p.page),
    );
    render(<PricingMacroManager />);
    const user = userEvent.setup();
    await screen.findByTestId('rule-row-101');
    await user.click(screen.getByRole('button', { name: 'Trang sau' }));
    await screen.findByTestId('rule-row-102');
    await user.click(screen.getByRole('button', { name: 'Trang sau' }));
    await screen.findByTestId('rule-row-103');
    expect(screen.getByRole('button', { name: 'Trang sau' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Trang trước' }));
    await screen.findByTestId('rule-row-102');
  });

  it('vùng chọn được GIỮ khi sang trang khác (xoá hàng loạt gồm cả dòng trang trước)', async () => {
    getRules.mockImplementation(async (p: { page: number }) =>
      pageOf([rule({ id: p.page === 1 ? 1 : 2 })], 100, p.page),
    );
    render(<PricingMacroManager />);
    const user = userEvent.setup();
    await screen.findByTestId('rule-row-1');
    await user.click(screen.getByRole('checkbox', { name: /^Chọn quy tắc #1\b/ }));
    await user.click(screen.getByRole('button', { name: 'Trang sau' }));
    await screen.findByTestId('rule-row-2');
    await user.click(screen.getByRole('checkbox', { name: /^Chọn quy tắc #2\b/ }));
    bulkDelete.mockResolvedValue({ deleted: [1, 2], missing: [] });
    await user.click(screen.getByRole('button', { name: 'Xoá đã chọn (2)' }));
    await user.click(await screen.findByRole('button', { name: 'Xoá 2 quy tắc' }));
    await waitFor(() => expect(bulkDelete).toHaveBeenCalledTimes(1));
    expect(bulkDelete.mock.calls[0][0].slice().sort()).toEqual([1, 2]);
  });

  it('xoá hết dòng của trang cuối ⇒ tự lùi về trang cuối còn dữ liệu (không kẹt ở trang trống)', async () => {
    getRules.mockImplementation(async (p: { page: number }) =>
      p.page === 2 ? pageOf([], 50, 2) : pageOf([rule({ id: 1 })], 50, 1),
    );
    render(<PricingMacroManager />);
    const user = userEvent.setup();
    await screen.findByTestId('rule-row-1');
    // giả lập đang ở trang 2 mà server báo trống nhưng tổng còn 50 ⇒ lùi về trang 1
    getRules.mockImplementation(async (p: { page: number }) =>
      p.page === 2 ? pageOf([], 50, 2, 50) : pageOf([rule({ id: 1 })], 50, 1, 50),
    );
    await user.selectOptions(screen.getByLabelText('Số dòng mỗi trang'), '20');
    await waitFor(() => expect(getRules).toHaveBeenCalledWith({ page: 1, limit: 20 }));
    expect(await screen.findByTestId('rule-row-1')).toBeInTheDocument();
  });

  it('kết quả của yêu cầu CŨ không đè lên yêu cầu mới (danh sách treo → gõ tìm; tìm A treo → tìm B)', async () => {
    let releaseList: (v: unknown) => void = () => {};
    let releaseA: (v: unknown) => void = () => {};
    // Chỉ ô ghi chú/mã ⇒ cùng route danh sách (noteSearch): lần nạp đầu treo, «a» treo, «ab» về ngay.
    getRules.mockImplementation((p: ListParams) => {
      if (!p.noteSearch) return new Promise((r) => (releaseList = r));
      if (p.noteSearch === 'a') return new Promise((r) => (releaseA = r));
      return Promise.resolve(pageOf([TWO_WAY], 1));
    });
    render(<PricingMacroManager />);
    const user = userEvent.setup();
    await user.type(qBox(), 'a');
    await waitFor(() => expect(getRules).toHaveBeenCalledWith({ page: 1, limit: 50, noteSearch: 'a' }));
    await user.type(qBox(), 'b');
    await screen.findByTestId('rule-row-2'); // tìm «ab» về trước
    releaseList(pageOf([ONE_WAY], 1)); // danh sách thường về muộn
    releaseA(pageOf([CANONICAL], 1)); // tìm «a» về muộn
    await sleep(30);
    expect(screen.queryByTestId('rule-row-1')).not.toBeInTheDocument();
    expect(screen.queryByTestId('rule-row-3')).not.toBeInTheDocument();
    expect(screen.getByTestId('rule-row-2')).toBeInTheDocument();
  });

  it('lọc mà không có kết quả ⇒ «Không có quy tắc nào khớp bộ lọc.»; không lọc mà trống ⇒ câu cũ', async () => {
    getRules.mockResolvedValue(pageOf([], 0));
    searchRules.mockResolvedValue(pageOf([], 0));
    render(<PricingMacroManager />);
    const user = userEvent.setup();
    expect(
      await screen.findByText('Chưa có quy tắc macro nào. Bấm "Thêm quy tắc" để bắt đầu cấu hình.'),
    ).toBeInTheDocument();
    await user.type(qBox(), 'zzz');
    expect(await screen.findByText('Không có quy tắc nào khớp bộ lọc.')).toBeInTheDocument();
    expect(screen.queryByText(/Chưa có quy tắc macro nào/)).not.toBeInTheDocument();
  });
});

// ───────── Thanh «Tìm quy tắc»: lọc theo mã + «quy tắc đang áp» ─────────

// Cùng bộ dữ liệu với macro-place-picker.test.tsx / ward-quick-add.test.tsx: «dai tu» = Đại Từ (chắc chắn), «cau giay» =
// Cầu Giấy, «thai nguyen» = Cả tỉnh Thái Nguyên, «Dong Anh» = chỉ có dòng «Tìm theo chữ», «san bay noi bai» = điểm đặc biệt.
const PICK_PROVINCES: ProvinceOption[] = [
  { code: '01', name: 'Hà Nội' },
  { code: '15', name: 'Lào Cai' },
  { code: '19', name: 'Thái Nguyên' },
  { code: '20', name: 'Lạng Sơn' },
  { code: '92', name: 'Cần Thơ' },
];
const PICK_WARDS: WardOption[] = [
  { code: '19001', name: 'Đại Từ', provinceCode: '19' },
  { code: '19002', name: 'Đại Phúc', provinceCode: '19' },
  { code: '19003', name: 'Phú Bình', provinceCode: '19' },
  { code: '19004', name: 'Phú Lương', provinceCode: '19' },
  { code: '01001', name: 'Phú Bình', provinceCode: '01' },
  { code: '01002', name: 'Cầu Giấy', provinceCode: '01' },
  { code: '01003', name: 'Nội Bài', provinceCode: '01' },
  { code: '01004', name: 'Láng', provinceCode: '01' },
  { code: '01005', name: 'Thanh Xuân', provinceCode: '01' },
  { code: '92001', name: 'Thạnh Xuân', provinceCode: '92' },
  { code: '15001', name: 'Lào Cai', provinceCode: '15' },
];
const PICK_ZONES: SpecialZone[] = [
  { code: 'NOIBAI', name: 'Sân bay Nội Bài', provinceCode: '01', provinceName: 'Hà Nội', kind: 'AIRPORT', active: true },
];
const DAI_TU = { originProvinceCode: '19', originWardCode: '19001' };
const CAU_GIAY = { destProvinceCode: '01', destWardCode: '01002' };

// Luật Đại Từ → Cầu Giấy — dữ liệu MÁY GIÁ SINH RA ĐƯỢC (rankMacroRules: độ cụ thể xã › tỉnh › đúng dịch vụ › đúng xe,
// rồi ưu tiên, rồi mã lớn hơn; xe null = chỉ luật «Mọi loại xe» khớp):
//  - 13, 12: xã→xã, mọi dịch vụ, Xe 7 chỗ, cùng ưu tiên 1 ⇒ 13 thắng ở ghép/7 và bao xe/7, 12 thua vì mã nhỏ hơn;
//  - 5: tỉnh→tỉnh, Xe 7 chỗ ⇒ thua vì kém cụ thể;
//  - 14, 15: xã→xã, Bao xe · Xe 4 chỗ, ưu tiên 3 / 1 ⇒ 14 thắng ở bao xe/4, 15 thua vì ưu tiên thấp hơn;
//  - ghép/4 và ghép KHÔNG chọn xe: không luật nào khớp ⇒ giữ giá gốc (tổ hợp chọn sẵn phải bỏ qua chúng);
//  - 77: khớp bộ lọc nhưng ĐANG TẮT ⇒ không có trong bảng xếp hạng nào (/match chỉ xét luật đang bật).
const TN_HN: Partial<PricingMacroRule> = {
  originProvinceCode: '19',
  originWardCode: '19001',
  originWardName: 'Đại Từ',
  destProvinceCode: '01',
  destWardCode: '01002',
  destWardName: 'Cầu Giấy',
};
const R13 = rule({ ...TN_HN, id: 13, priority: 1, vehicleType: 'CAR_7' });
const R12 = rule({ ...TN_HN, id: 12, priority: 1, vehicleType: 'CAR_7', adjustmentValue: 15000 });
const R5 = rule({
  id: 5,
  priority: 9,
  originProvinceCode: '19',
  destProvinceCode: '01',
  vehicleType: 'CAR_7',
  adjustmentType: 'PERCENTAGE',
  adjustmentValue: 5,
});
const R14 = rule({ ...TN_HN, id: 14, priority: 3, serviceType: 'RIDE', vehicleType: 'CAR_4' });
const R15 = rule({ ...TN_HN, id: 15, priority: 1, serviceType: 'RIDE', vehicleType: 'CAR_4' });
const R77 = rule({ id: 77, originProvinceCode: '19', destProvinceCode: '01', serviceType: 'RIDE', isActive: false });

type Spec = MacroMatchRankingRow['specificity'];
const WARD_VEH: Spec = { wardEnds: 2, provinceEnds: 0, serviceExact: 0, vehicleExact: 1 };
const rank = (ruleId: number, verdict: MacroMatchRankingRow['verdict'], specificity: Spec = WARD_VEH): MacroMatchRankingRow => ({
  ruleId,
  verdict,
  orientation: 'FORWARD',
  specificity,
  score: specificity.wardEnds * 100 + specificity.provinceEnds * 50 + specificity.serviceExact * 10 + specificity.vehicleExact * 10,
});
const combo = (
  serviceType: MacroMatchCombo['serviceType'],
  vehicleType: MacroMatchCombo['vehicleType'],
  winnerRuleId: number | null,
  ranking: MacroMatchRankingRow[] = [],
  flatPrice: MacroMatchCombo['flatPrice'] = null,
): MacroMatchCombo => ({
  serviceType,
  vehicleType,
  winnerRuleId,
  orientation: winnerRuleId === null ? null : 'FORWARD',
  score: winnerRuleId === null ? null : (ranking[0]?.score ?? 1),
  ranking,
  truncated: false,
  flatPrice,
});
const matchOf = (combos: MacroMatchCombo[], rules: PricingMacroRule[] = [R13, R12, R5, R14, R15]): MacroMatchResponse => ({
  origin: { provinceCode: '19', wardCode: '19001', zoneCode: null },
  dest: { provinceCode: '01', wardCode: '01002', zoneCode: null },
  combos,
  rules,
  warnings: [],
});
const R7_RANKING = () => [
  rank(13, 'WINNER'),
  rank(12, 'LOSES_ID'),
  rank(5, 'LOSES_SPECIFICITY', { wardEnds: 0, provinceEnds: 2, serviceExact: 0, vehicleExact: 1 }),
];
// Năm tổ hợp đúng thứ tự máy chủ. Hai tổ hợp ĐẦU không có luật thắng ⇒ tổ hợp chọn sẵn (không lọc) là ghép/7.
const MATCH = matchOf([
  combo('CARPOOL', 'CAR_4', null),
  combo('CARPOOL', null, null),
  combo('CARPOOL', 'CAR_7', 13, R7_RANKING()),
  combo('RIDE', 'CAR_4', 14, [
    rank(14, 'WINNER', { wardEnds: 2, provinceEnds: 0, serviceExact: 1, vehicleExact: 1 }),
    rank(15, 'LOSES_PRIORITY', { wardEnds: 2, provinceEnds: 0, serviceExact: 1, vehicleExact: 1 }),
  ]),
  combo('RIDE', 'CAR_7', 13, R7_RANKING()),
]);

// Máy chủ CŨ: `GET …/search` rơi vào route `:id` ⇒ 400 «numeric string» (đã đo ở FE1).
const UNSUPPORTED = (path = 'GET /pricing/macro-rules/search') =>
  buildApiError({
    httpStatus: 400,
    path,
    body: { success: false, error: { code: 'Bad Request', message: 'Validation failed (numeric string is expected)' } },
  });
const UNSUPPORTED_TEXT =
  'Máy chủ chưa hỗ trợ tìm kiếm mới (cần cập nhật backend) nên chưa có kết quả tìm để hiện — bấm «Xoá lọc» để xem toàn bộ danh sách.';
const MATCH_UNSUPPORTED_TEXT = 'Máy chủ chưa hỗ trợ tra quy tắc đang áp dụng (cần cập nhật backend).';

type UE = ReturnType<typeof userEvent.setup>;
type Side = 'Điểm đón' | 'Điểm đến';
const ue = () => userEvent.setup({ pointerEventsCheck: 0 });
const placeBox = (side: Side) =>
  screen.getByRole('combobox', { name: `${side}: tìm phường/xã, tỉnh hoặc điểm đặc biệt` });
const placeHint = (side: Side) => screen.getByTestId(`place-picker-hint-${side}`);
const panel = () => screen.getByTestId('macro-match-panel');
const comboButton = (label: string) => within(panel()).getByRole('button', { name: new RegExp(`^${label}`) });
/** Nhãn «ĐANG ÁP · <tổ hợp>» của một dòng (null nếu không có). */
const winnerBadgeOf = (id: number) => within(screen.getByTestId(`rule-row-${id}`)).queryByText(/^ĐANG ÁP/);
const allWinnerBadges = () => screen.queryAllByText(/^ĐANG ÁP/);

async function choose(u: UE, name: 'Dịch vụ' | 'Loại xe' | 'Trạng thái', option: string) {
  await u.click(screen.getByRole('combobox', { name }));
  await u.click(await screen.findByRole('option', { name: option }));
}

/** Chọn một điểm bằng ô chọn điểm THẬT (của FE1): gõ rồi bấm đúng dòng gợi ý. */
async function pickPlace(u: UE, side: Side, text: string, option: string) {
  await u.type(placeBox(side), text);
  await u.click(await screen.findByRole('option', { name: option }));
  await screen.findByTestId(`place-picker-chip-${side}`);
}

async function renderManager() {
  render(<PricingMacroManager />);
  await screen.findByTestId('rule-row-1');
  return ue();
}

describe('PricingMacroManager — thanh «Tìm quy tắc» (thay ô AI)', () => {
  beforeEach(() => {
    toastMock.mockReset();
    getRules.mockReset().mockResolvedValue(pageOf([ONE_WAY, TWO_WAY, CANONICAL], 3));
    searchRules.mockReset().mockResolvedValue(pageOf([], 0));
    matchRules.mockReset().mockResolvedValue(MATCH);
    getProvinces.mockReset().mockResolvedValue(PICK_PROVINCES);
    // Không mã tỉnh = ô chọn điểm nạp MỌI xã; có mã = form sửa nạp xã của một tỉnh.
    getWards.mockReset().mockImplementation(async (code?: string) => (code ? [] : PICK_WARDS));
    getZones.mockReset().mockResolvedValue(PICK_ZONES);
    updateRule.mockReset();
    deleteRule.mockReset();
    bulkDelete.mockReset();
    bulkDisable.mockReset();
    bandWarnings.mockReset().mockResolvedValue({ band: {}, warnings: [] });
    getRuleHistory.mockReset().mockResolvedValue({ ruleId: 1, items: [], total: 0, wardNames: {} });
  });
  afterEach(() => {
    window.history.pushState({}, '', '/');
  });

  it('mặc định: gọi danh sách thường y như trước, KHÔNG gọi tìm kiếm / tra «đang áp»; chưa có khung «đang áp», chưa báo gì', async () => {
    await renderManager();
    expect(getRules).toHaveBeenCalledTimes(1);
    expect(getRules).toHaveBeenCalledWith({ page: 1, limit: 50 });
    await sleep(50);
    expect(searchRules).not.toHaveBeenCalled();
    expect(matchRules).not.toHaveBeenCalled();
    expect(qBox()).toHaveValue('');
    expect(screen.queryByTestId('macro-match-panel')).not.toBeInTheDocument();
    expect(screen.queryByTestId('macro-search-unsupported')).not.toBeInTheDocument();
    expect(allWinnerBadges()).toHaveLength(0);
  });

  it('gõ ô ghi chú/mã (MỘT MÌNH): đợi ngừng gõ ~300 ms rồi gọi route danh sách CŨ với noteSearch MỘT lần (đã cắt, trang 1), KHÔNG gọi tìm kiếm mới', async () => {
    noteListReturns(() => pageOf([TWO_WAY], 1));
    const u = await renderManager();
    await u.type(qBox(), ' dịp lễ ');
    expect(getRules).toHaveBeenCalledTimes(1); // vừa gõ xong: chưa gọi
    await waitFor(() => expect(getRules).toHaveBeenCalledTimes(2));
    expect(getRules).toHaveBeenLastCalledWith({ page: 1, limit: 50, noteSearch: 'dịp lễ' });
    await waitForResult({ shown: [2], gone: [1, 3] });
    await sleep(400);
    expect(getRules).toHaveBeenCalledTimes(2);
    expect(searchRules).not.toHaveBeenCalled();
  });

  it('ô ghi chú/mã + BẤT KỲ ô lọc nào khác ⇒ tìm kiếm mới (q đi cùng các tham số khác)', async () => {
    noteListReturns(() => pageOf([TWO_WAY], 1));
    searchRules.mockResolvedValue(pageOf([CANONICAL], 1));
    const u = await renderManager();
    await u.type(qBox(), '#3');
    await waitForResult({ shown: [2], gone: [1, 3] });
    await choose(u, 'Trạng thái', 'Đang bật');
    expect(searchRules).toHaveBeenLastCalledWith({ isActive: true, q: '#3', page: 1, limit: 50 });
    await waitForResult({ shown: [3], gone: [2] });
    await pickPlace(u, 'Điểm đón', 'dai tu', 'Đại Từ, Thái Nguyên');
    expect(searchRules).toHaveBeenLastCalledWith({ ...DAI_TU, isActive: true, q: '#3', page: 1, limit: 50 });
    expect(getRules).toHaveBeenCalledTimes(2); // lần đầu + «#3» một mình
  });

  it('đang ở trang 2: đổi bộ lọc ⇒ về trang 1; sang trang khi đang lọc ⇒ GIỮ bộ lọc', async () => {
    getRules.mockImplementation(async (p: ListParams) =>
      p.noteSearch ? pageOf([rule({ id: 200 + p.page })], 120, p.page) : pageOf([ONE_WAY], 120),
    );
    searchRules.mockImplementation(async (p: { page: number }) => pageOf([rule({ id: 300 + p.page })], 120, p.page));
    const u = await renderManager();
    await u.click(screen.getByRole('button', { name: 'Trang sau' }));
    await waitFor(() => expect(getRules).toHaveBeenLastCalledWith({ page: 2, limit: 50 }));
    await waitFor(() => expect(screen.getByTestId('rules-pager')).toHaveTextContent('Trang 2 / 3'));

    await u.type(qBox(), 'lễ');
    await waitFor(() => expect(getRules).toHaveBeenLastCalledWith({ page: 1, limit: 50, noteSearch: 'lễ' }));
    await screen.findByTestId('rule-row-201');
    expect(screen.getByTestId('rules-pager')).toHaveTextContent('Trang 1 / 3');

    await u.click(screen.getByRole('button', { name: 'Trang sau' }));
    await screen.findByTestId('rule-row-202');
    expect(getRules).toHaveBeenLastCalledWith({ page: 2, limit: 50, noteSearch: 'lễ' });

    // ô chọn áp NGAY: cũng về trang 1 và giữ chữ đang lọc (giờ là tìm kiếm mới)
    await choose(u, 'Dịch vụ', 'Bao xe');
    expect(searchRules).toHaveBeenLastCalledWith({ q: 'lễ', serviceType: 'RIDE', page: 1, limit: 50 });
    await screen.findByTestId('rule-row-301');
    expect(searchRules).toHaveBeenCalledTimes(1);
    expect(getRules).toHaveBeenCalledTimes(4); // đầu, trang 2, «lễ» trang 1, «lễ» trang 2 — đổi dịch vụ không gọi lại danh sách
  });

  it('ĐANG LỌC mà trang cuối bị làm trống (vd quy tắc vừa bị xoá) ⇒ tự lùi về trang cuối còn dữ liệu, GIỮ bộ lọc', async () => {
    let emptied = false;
    searchRules.mockImplementation(async (p: { page: number }) => {
      if (emptied) return p.page === 1 ? pageOf([rule({ id: 301 })], 50, 1) : pageOf([], 50, p.page);
      return pageOf([rule({ id: 300 + p.page })], 120, p.page);
    });
    const u = await renderManager();
    await choose(u, 'Dịch vụ', 'Bao xe');
    await screen.findByTestId('rule-row-301');
    await u.click(screen.getByRole('button', { name: 'Trang sau' }));
    await screen.findByTestId('rule-row-302');
    await u.click(screen.getByRole('button', { name: 'Trang sau' }));
    await screen.findByTestId('rule-row-303');
    expect(screen.getByTestId('rules-pager')).toHaveTextContent('Trang 3 / 3');

    emptied = true; // còn 50 quy tắc ⇒ chỉ còn 1 trang
    await u.click(screen.getByRole('button', { name: 'Làm mới' }));
    await screen.findByTestId('rule-row-301');
    expect(searchRules).toHaveBeenCalledWith({ serviceType: 'RIDE', page: 3, limit: 50 });
    expect(searchRules).toHaveBeenLastCalledWith({ serviceType: 'RIDE', page: 1, limit: 50 });
    expect(screen.getByTestId('rules-pager')).toHaveTextContent('Trang 1 / 1');
    expect(getRules).toHaveBeenCalledTimes(1); // không rơi về danh sách KHÔNG lọc
  });

  it('Dịch vụ / Loại xe / Trạng thái: gọi tìm kiếm NGAY (không đợi) với đúng tham số', async () => {
    const u = await renderManager();
    await choose(u, 'Dịch vụ', 'Bao xe');
    expect(searchRules).toHaveBeenLastCalledWith({ serviceType: 'RIDE', page: 1, limit: 50 });
    await choose(u, 'Loại xe', 'Xe 7 chỗ');
    expect(searchRules).toHaveBeenLastCalledWith({ serviceType: 'RIDE', vehicleType: 'CAR_7', page: 1, limit: 50 });
    await choose(u, 'Trạng thái', 'Đang tắt');
    expect(searchRules).toHaveBeenLastCalledWith({
      serviceType: 'RIDE',
      vehicleType: 'CAR_7',
      isActive: false,
      page: 1,
      limit: 50,
    });
    expect(searchRules).toHaveBeenCalledTimes(3);
    expect(matchRules).not.toHaveBeenCalled();
    expect(screen.queryByTestId('macro-match-panel')).not.toBeInTheDocument();
  });

  it('chọn điểm đón cụ thể bằng ô chọn điểm THẬT ⇒ gửi mã tỉnh + mã xã (mặc định không cover); khung nhắc chọn đủ hai đầu, chưa tra', async () => {
    const u = await renderManager();
    await pickPlace(u, 'Điểm đón', 'dai tu', 'Đại Từ, Thái Nguyên');
    expect(searchRules).toHaveBeenLastCalledWith({ ...DAI_TU, page: 1, limit: 50 });
    expect(panel()).toHaveTextContent('Chọn cả điểm đón và điểm đến để xem quy tắc đang áp dụng.');
    expect(matchRules).not.toHaveBeenCalled();
    expect(getWards).toHaveBeenCalledTimes(1);
    expect(getWards).toHaveBeenCalledWith(); // một lần, MỌI xã
  });

  it('đủ hai đầu cụ thể ⇒ gọi CẢ tìm kiếm lẫn tra «đang áp»; dòng thắng tô xanh + «ĐANG ÁP · <tổ hợp>» cạnh mã; dòng thua có nhãn lý do', async () => {
    searchRules.mockResolvedValue(pageOf([R13, R12, R5, R77], 4));
    const u = await renderManager();
    await pickPlace(u, 'Điểm đón', 'dai tu', 'Đại Từ, Thái Nguyên');
    await pickPlace(u, 'Điểm đến', 'cau giay', 'Cầu Giấy, Hà Nội');
    expect(searchRules).toHaveBeenLastCalledWith({ ...DAI_TU, ...CAU_GIAY, page: 1, limit: 50 });
    expect(matchRules).toHaveBeenCalledTimes(1);
    expect(matchRules).toHaveBeenCalledWith({ ...DAI_TU, ...CAU_GIAY });

    // không lọc dịch vụ/xe: tổ hợp chọn sẵn = tổ hợp ĐẦU TIÊN có luật thắng (ghép/7), không phải tổ hợp 0
    await waitFor(() => expect(comboButton('Ghép xe · Xe 7 chỗ')).toHaveAttribute('aria-pressed', 'true'));
    expect(comboButton('Ghép xe · Xe 4 chỗ')).toHaveAttribute('aria-pressed', 'false');
    await waitForResult({ shown: [13, 12, 5, 77] });
    const winner = screen.getByTestId('rule-row-13');
    expect(winner).toHaveClass('bg-emerald-50/70');
    const badge = within(winner).getByText(/^ĐANG ÁP/);
    expect(badge).toHaveTextContent('ĐANG ÁP · Ghép 7 chỗ'); // ghi rõ tổ hợp, không chỉ ở title
    expect(within(winner).getByText('#13').parentElement).toContainElement(badge); // nằm cạnh mã quy tắc
    expect(within(winner).queryByText('Đang áp dụng')).not.toBeInTheDocument(); // không thêm nhãn xám «thắng»
    expect(allWinnerBadges()).toHaveLength(1);

    const r12 = screen.getByTestId('rule-row-12');
    expect(r12).not.toHaveClass('bg-emerald-50/70');
    expect(within(r12).getByText('Thua: mã nhỏ hơn')).toBeInTheDocument();
    expect(within(screen.getByTestId('rule-row-5')).getByText('Thua: kém cụ thể hơn')).toBeInTheDocument();
    const outside = screen.getByTestId('rule-row-77'); // đang tắt: không có trong bảng xếp hạng
    expect(outside).not.toHaveClass('bg-emerald-50/70');
    expect(within(outside).queryByText(/^Thua|ĐANG ÁP|Đang áp dụng|Không áp dụng/)).not.toBeInTheDocument();
  });

  it('bấm tổ hợp khác ⇒ dòng tô xanh và nhãn lý do chuyển theo ĐÚNG tổ hợp đó (không gọi lại máy chủ)', async () => {
    searchRules.mockResolvedValue(pageOf([R13, R12, R5, R14, R15, R77], 6));
    const u = await renderManager();
    await pickPlace(u, 'Điểm đón', 'dai tu', 'Đại Từ, Thái Nguyên');
    await pickPlace(u, 'Điểm đến', 'cau giay', 'Cầu Giấy, Hà Nội');
    await waitFor(() => expect(winnerBadgeOf(13)).toBeInTheDocument());

    await u.click(comboButton('Bao xe · Xe 4 chỗ'));
    expect(comboButton('Bao xe · Xe 4 chỗ')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('rule-row-14')).toHaveClass('bg-emerald-50/70');
    expect(winnerBadgeOf(14)).toHaveTextContent('ĐANG ÁP · Bao xe 4 chỗ');
    expect(screen.getByTestId('rule-row-13')).not.toHaveClass('bg-emerald-50/70');
    expect(winnerBadgeOf(13)).not.toBeInTheDocument();
    expect(within(screen.getByTestId('rule-row-15')).getByText('Thua: ưu tiên thấp hơn')).toBeInTheDocument();
    expect(within(screen.getByTestId('rule-row-13')).queryByText(/^Thua/)).not.toBeInTheDocument(); // không có trong tổ hợp này
    expect(within(screen.getByTestId('rule-row-5')).queryByText(/^Thua/)).not.toBeInTheDocument();

    // tổ hợp không có quy tắc nào: không dòng nào được tô
    await u.click(comboButton('Ghép xe · Xe 4 chỗ'));
    expect(allWinnerBadges()).toHaveLength(0);
    expect(screen.queryByText(/^Thua/)).not.toBeInTheDocument();
    expect(matchRules).toHaveBeenCalledTimes(1);
  });

  // Lỗi C1 của lượt review: tổ hợp mặc định bỏ qua bộ lọc ⇒ bảng (đã lọc bao xe 7 chỗ) tô «ĐANG ÁP» cho luật thắng của
  // ghép/4, còn luật thắng THẬT của bao xe/7 không có nhãn gì.
  describe('tổ hợp đang xem theo bộ lọc Dịch vụ / Loại xe', () => {
    // #10 «Tất cả» ưu tiên 5; #11 «Bao xe · Xe 7 chỗ» ưu tiên 0. Máy giá: bao xe/7 ⇒ #11 (cụ thể hơn thắng ưu tiên); còn lại #10.
    const R10 = rule({ ...TN_HN, id: 10, priority: 5 });
    const R11 = rule({ ...TN_HN, id: 11, priority: 0, serviceType: 'RIDE', vehicleType: 'CAR_7' });
    const ALL: Spec = { wardEnds: 2, provinceEnds: 0, serviceExact: 0, vehicleExact: 0 };
    const EXACT: Spec = { wardEnds: 2, provinceEnds: 0, serviceExact: 1, vehicleExact: 1 };
    const C1_MATCH = matchOf(
      [
        combo('CARPOOL', 'CAR_4', 10, [rank(10, 'WINNER', ALL)]),
        combo('CARPOOL', null, 10, [rank(10, 'WINNER', ALL)]),
        combo('CARPOOL', 'CAR_7', 10, [rank(10, 'WINNER', ALL)]),
        combo('RIDE', 'CAR_4', 10, [rank(10, 'WINNER', ALL)]),
        combo('RIDE', 'CAR_7', 11, [rank(11, 'WINNER', EXACT), rank(10, 'LOSES_SPECIFICITY', ALL)]),
      ],
      [R10, R11],
    );
    beforeEach(() => {
      matchRules.mockResolvedValue(C1_MATCH);
      searchRules.mockResolvedValue(pageOf([R10, R11], 2));
    });

    it('lọc «Bao xe» + «Xe 7 chỗ» rồi chọn hai điểm ⇒ #11 «ĐANG ÁP · Bao xe 7 chỗ», #10 KHÔNG (thua kém cụ thể)', async () => {
      const u = await renderManager();
      await choose(u, 'Dịch vụ', 'Bao xe');
      await choose(u, 'Loại xe', 'Xe 7 chỗ');
      await pickPlace(u, 'Điểm đón', 'dai tu', 'Đại Từ, Thái Nguyên');
      await pickPlace(u, 'Điểm đến', 'cau giay', 'Cầu Giấy, Hà Nội');
      await waitFor(() => expect(winnerBadgeOf(11)).toHaveTextContent('ĐANG ÁP · Bao xe 7 chỗ'));
      expect(screen.getByTestId('rule-row-11')).toHaveClass('bg-emerald-50/70');
      expect(winnerBadgeOf(10)).not.toBeInTheDocument();
      expect(screen.getByTestId('rule-row-10')).not.toHaveClass('bg-emerald-50/70');
      expect(within(screen.getByTestId('rule-row-10')).getByText('Thua: kém cụ thể hơn')).toBeInTheDocument();
      expect(comboButton('Bao xe · Xe 7 chỗ')).toHaveAttribute('aria-pressed', 'true');
      expect(comboButton('Ghép xe · Xe 4 chỗ')).toHaveAttribute('aria-pressed', 'false');
    });

    it('đổi bộ lọc SAU khi đã có kết quả ⇒ đồng bộ lại ngay (không tra lại máy chủ)', async () => {
      const u = await renderManager();
      await pickPlace(u, 'Điểm đón', 'dai tu', 'Đại Từ, Thái Nguyên');
      await pickPlace(u, 'Điểm đến', 'cau giay', 'Cầu Giấy, Hà Nội');
      await waitFor(() => expect(winnerBadgeOf(10)).toHaveTextContent('ĐANG ÁP · Ghép 4 chỗ'));

      await choose(u, 'Dịch vụ', 'Bao xe'); // tổ hợp bao xe ĐẦU TIÊN có luật thắng: bao xe/4
      await waitFor(() => expect(winnerBadgeOf(10)).toHaveTextContent('ĐANG ÁP · Bao xe 4 chỗ'));
      await choose(u, 'Loại xe', 'Xe 7 chỗ');
      await waitFor(() => expect(winnerBadgeOf(11)).toHaveTextContent('ĐANG ÁP · Bao xe 7 chỗ'));
      expect(winnerBadgeOf(10)).not.toBeInTheDocument();
      expect(matchRules).toHaveBeenCalledTimes(1);
    });

    it('tổ hợp người dùng bấm được GIỮ khi đổi bộ lọc mà nó vẫn khớp; bị BỎ khi không còn khớp', async () => {
      const u = await renderManager();
      await pickPlace(u, 'Điểm đón', 'dai tu', 'Đại Từ, Thái Nguyên');
      await pickPlace(u, 'Điểm đến', 'cau giay', 'Cầu Giấy, Hà Nội');
      await waitFor(() => expect(winnerBadgeOf(10)).toBeInTheDocument());
      await u.click(comboButton('Bao xe · Xe 7 chỗ'));
      expect(winnerBadgeOf(11)).toHaveTextContent('ĐANG ÁP · Bao xe 7 chỗ');

      await choose(u, 'Dịch vụ', 'Bao xe'); // bao xe/7 vẫn khớp «Bao xe» ⇒ giữ (mặc định sẽ là bao xe/4)
      await waitForResult({ shown: [10, 11] });
      expect(comboButton('Bao xe · Xe 7 chỗ')).toHaveAttribute('aria-pressed', 'true');
      expect(winnerBadgeOf(11)).toHaveTextContent('ĐANG ÁP · Bao xe 7 chỗ');

      await choose(u, 'Loại xe', 'Xe 4 chỗ'); // không còn khớp ⇒ về mặc định của bộ lọc mới: bao xe/4
      await waitFor(() => expect(winnerBadgeOf(10)).toHaveTextContent('ĐANG ÁP · Bao xe 4 chỗ'));
      expect(winnerBadgeOf(11)).not.toBeInTheDocument();
      expect(comboButton('Bao xe · Xe 4 chỗ')).toHaveAttribute('aria-pressed', 'true');

      await choose(u, 'Loại xe', 'Tất cả loại xe'); // lựa chọn cũ đã bị bỏ: KHÔNG quay lại bao xe/7
      await waitForResult({ shown: [10, 11] });
      expect(winnerBadgeOf(10)).toHaveTextContent('ĐANG ÁP · Bao xe 4 chỗ');
    });

    it('«Ghép xe · không chọn loại xe»: nhãn riêng; bấm ⇒ bảng tô luật thắng của tổ hợp đó; lọc «Xe 4 chỗ» ⇒ bỏ (không khớp)', async () => {
      // #20 «Ghép · Xe 4 chỗ» thắng ghép/4; #21 «Ghép · Mọi loại xe» thua ở ghép/4 (kém cụ thể) nhưng là luật DUY NHẤT áp
      // khi chuyến không chọn loại xe (máy giá bỏ luật chỉ định xe).
      const R20 = rule({ ...TN_HN, id: 20, serviceType: 'CARPOOL', vehicleType: 'CAR_4' });
      const R21 = rule({ ...TN_HN, id: 21, serviceType: 'CARPOOL' });
      const SVC: Spec = { wardEnds: 2, provinceEnds: 0, serviceExact: 1, vehicleExact: 0 };
      matchRules.mockResolvedValue(
        matchOf(
          [
            combo('CARPOOL', 'CAR_4', 20, [rank(20, 'WINNER', EXACT), rank(21, 'LOSES_SPECIFICITY', SVC)]),
            combo('CARPOOL', null, 21, [rank(21, 'WINNER', SVC)]),
            combo('CARPOOL', 'CAR_7', 21, [rank(21, 'WINNER', SVC)]),
            combo('RIDE', 'CAR_4', null),
            combo('RIDE', 'CAR_7', null),
          ],
          [R20, R21],
        ),
      );
      searchRules.mockResolvedValue(pageOf([R20, R21], 2));
      const u = await renderManager();
      await choose(u, 'Dịch vụ', 'Ghép xe');
      await pickPlace(u, 'Điểm đón', 'dai tu', 'Đại Từ, Thái Nguyên');
      await pickPlace(u, 'Điểm đến', 'cau giay', 'Cầu Giấy, Hà Nội');
      await waitFor(() => expect(winnerBadgeOf(20)).toHaveTextContent('ĐANG ÁP · Ghép 4 chỗ'));
      const nullCombo = comboButton('Ghép xe · không chọn loại xe');
      expect(nullCombo).toHaveTextContent('#21');

      await u.click(nullCombo);
      expect(comboButton('Ghép xe · không chọn loại xe')).toHaveAttribute('aria-pressed', 'true');
      expect(winnerBadgeOf(21)).toHaveTextContent('ĐANG ÁP · Ghép, không chọn xe');
      expect(winnerBadgeOf(20)).not.toBeInTheDocument();

      await choose(u, 'Loại xe', 'Xe 4 chỗ');
      await waitFor(() => expect(winnerBadgeOf(20)).toHaveTextContent('ĐANG ÁP · Ghép 4 chỗ'));
      expect(winnerBadgeOf(21)).not.toBeInTheDocument();
      expect(comboButton('Ghép xe · không chọn loại xe')).toHaveAttribute('aria-pressed', 'false');
    });
  });

  it('lưu sửa / «Làm mới» (cùng cặp điểm) ⇒ tra lại nhưng GIỮ tổ hợp người dùng đang xem', async () => {
    searchRules.mockResolvedValue(pageOf([R13, R12, R14, R15], 4));
    updateRule.mockResolvedValue({ ...R14 });
    const u = await renderManager();
    await pickPlace(u, 'Điểm đón', 'dai tu', 'Đại Từ, Thái Nguyên');
    await pickPlace(u, 'Điểm đến', 'cau giay', 'Cầu Giấy, Hà Nội');
    await waitFor(() => expect(winnerBadgeOf(13)).toBeInTheDocument()); // mặc định ghép/7
    await u.click(comboButton('Bao xe · Xe 4 chỗ'));
    expect(winnerBadgeOf(14)).toHaveTextContent('ĐANG ÁP · Bao xe 4 chỗ');

    await u.click(screen.getByRole('button', { name: /^Sửa quy tắc #14\b/ }));
    const dlg = await screen.findByRole('dialog', { name: /Chỉnh sửa quy tắc macro/ });
    await u.click(within(dlg).getByRole('button', { name: 'Lưu quy tắc' }));
    await waitFor(() => expect(matchRules).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(winnerBadgeOf(14)).toHaveTextContent('ĐANG ÁP · Bao xe 4 chỗ'));
    expect(comboButton('Bao xe · Xe 4 chỗ')).toHaveAttribute('aria-pressed', 'true');
    expect(winnerBadgeOf(13)).not.toBeInTheDocument();

    await u.click(screen.getByRole('button', { name: 'Làm mới' }));
    await waitFor(() => expect(matchRules).toHaveBeenCalledTimes(3));
    await waitFor(() => expect(winnerBadgeOf(14)).toHaveTextContent('ĐANG ÁP · Bao xe 4 chỗ'));
    expect(comboButton('Bao xe · Xe 4 chỗ')).toHaveAttribute('aria-pressed', 'true');
  });

  it('nạp lại cùng cặp khi CHƯA bấm tổ hợp nào: tổ hợp đang xem KHÔNG nhảy, kể cả khi luật thắng của nó vừa bị xoá', async () => {
    searchRules.mockResolvedValue(pageOf([R13, R14], 2));
    deleteRule.mockResolvedValue(undefined);
    const u = await renderManager();
    await pickPlace(u, 'Điểm đón', 'dai tu', 'Đại Từ, Thái Nguyên');
    await pickPlace(u, 'Điểm đến', 'cau giay', 'Cầu Giấy, Hà Nội');
    await waitFor(() => expect(winnerBadgeOf(13)).toHaveTextContent('ĐANG ÁP · Ghép 7 chỗ')); // mặc định ghép/7

    // xoá #13 (và #12, #5 không còn): ghép/7 hết luật; tổ hợp có luật thắng ĐẦU TIÊN giờ là bao xe/4 (#14)
    matchRules.mockResolvedValue(
      matchOf([
        combo('CARPOOL', 'CAR_4', null),
        combo('CARPOOL', null, null),
        combo('CARPOOL', 'CAR_7', null),
        combo('RIDE', 'CAR_4', 14, [rank(14, 'WINNER'), rank(15, 'LOSES_PRIORITY')]),
        combo('RIDE', 'CAR_7', null),
      ]),
    );
    await u.click(screen.getByRole('button', { name: /^Xoá quy tắc #13\b/ }));
    await u.click(await screen.findByRole('button', { name: 'Xoá quy tắc' }));
    await waitFor(() => expect(matchRules).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(comboButton('Ghép xe · Xe 7 chỗ')).toHaveTextContent('Không có quy tắc nào áp (giữ giá gốc)'),
    );
    expect(comboButton('Ghép xe · Xe 7 chỗ')).toHaveAttribute('aria-pressed', 'true');
    await waitForResult({ shown: [14] });
    expect(winnerBadgeOf(14)).not.toBeInTheDocument(); // không tự nhảy sang tổ hợp bao xe/4

    // tổ hợp được giữ KHÔNG phải do người dùng bấm ⇒ đổi bộ lọc là chọn lại theo bộ lọc mới (ghép: không ai thắng ⇒
    // tổ hợp ghép đầu tiên)
    await choose(u, 'Dịch vụ', 'Ghép xe');
    await waitFor(() => expect(comboButton('Ghép xe · Xe 4 chỗ')).toHaveAttribute('aria-pressed', 'true'));
    expect(comboButton('Ghép xe · Xe 7 chỗ')).toHaveAttribute('aria-pressed', 'false');
  });

  it('nạp lại khi tổ hợp người dùng bấm NẰM NGOÀI bộ lọc Dịch vụ ⇒ chọn lại tổ hợp mặc định của bộ lọc', async () => {
    searchRules.mockResolvedValue(pageOf([R13, R14], 2));
    const u = await renderManager();
    await choose(u, 'Dịch vụ', 'Bao xe');
    await pickPlace(u, 'Điểm đón', 'dai tu', 'Đại Từ, Thái Nguyên');
    await pickPlace(u, 'Điểm đến', 'cau giay', 'Cầu Giấy, Hà Nội');
    await waitFor(() => expect(winnerBadgeOf(14)).toHaveTextContent('ĐANG ÁP · Bao xe 4 chỗ'));
    await u.click(comboButton('Ghép xe · Xe 7 chỗ')); // xem thử tổ hợp ngoài bộ lọc: được
    expect(winnerBadgeOf(13)).toHaveTextContent('ĐANG ÁP · Ghép 7 chỗ');

    await u.click(screen.getByRole('button', { name: 'Làm mới' }));
    await waitFor(() => expect(matchRules).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(winnerBadgeOf(14)).toHaveTextContent('ĐANG ÁP · Bao xe 4 chỗ'));
    expect(winnerBadgeOf(13)).not.toBeInTheDocument();
  });

  it('đổi cặp điểm rồi quay lại ⇒ câu trả lời mới chọn lại tổ hợp mặc định (không giữ lựa chọn của lần trước)', async () => {
    searchRules.mockResolvedValue(pageOf([R13, R14], 2));
    const u = await renderManager();
    await pickPlace(u, 'Điểm đón', 'dai tu', 'Đại Từ, Thái Nguyên');
    await pickPlace(u, 'Điểm đến', 'cau giay', 'Cầu Giấy, Hà Nội');
    await waitFor(() => expect(winnerBadgeOf(13)).toBeInTheDocument());
    await u.click(comboButton('Bao xe · Xe 4 chỗ'));
    expect(winnerBadgeOf(14)).toBeInTheDocument();

    await u.click(screen.getByRole('button', { name: 'Bỏ Điểm đến' }));
    await pickPlace(u, 'Điểm đến', 'cau giay', 'Cầu Giấy, Hà Nội');
    await waitFor(() => expect(matchRules).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(winnerBadgeOf(13)).toHaveTextContent('ĐANG ÁP · Ghép 7 chỗ'));
    expect(comboButton('Ghép xe · Xe 7 chỗ')).toHaveAttribute('aria-pressed', 'true');
  });

  it('một đầu theo chữ ⇒ khung báo chưa biết chính xác xã nào, KHÔNG gọi tra «đang áp»; tìm kiếm gửi chữ cho đầu đó', async () => {
    const u = await renderManager();
    await pickPlace(u, 'Điểm đón', 'Dong Anh', 'Tìm theo chữ «Dong Anh» (gồm tên huyện/tỉnh cũ)');
    await pickPlace(u, 'Điểm đến', 'cau giay', 'Cầu Giấy, Hà Nội');
    expect(searchRules).toHaveBeenLastCalledWith({ originSearch: 'Dong Anh', ...CAU_GIAY, page: 1, limit: 50 });
    expect(panel()).toHaveTextContent('Đã chọn theo chữ nên chưa biết chính xác xã nào');
    await sleep(50);
    expect(matchRules).not.toHaveBeenCalled();
    expect(screen.queryByText('ĐANG ÁP')).not.toBeInTheDocument();
  });

  it('một đầu «Cả tỉnh» ⇒ VẪN tra, nhưng luật thắng cấp tỉnh tô VÀNG «CẤP TỈNH — xã có luật riêng thì thắng», KHÔNG xanh «ĐANG ÁP»', async () => {
    // #6 cấp tỉnh Thái Nguyên → Cầu Giấy thắng mọi tổ hợp KHI CHỈ XÉT cấp tỉnh; #16 cấp xã Đại Từ → Cầu Giấy (cùng tỉnh, có
    // trong danh sách) không được /match xét ở đầu «Cả tỉnh» — chuyến thật ở Đại Từ sẽ áp #16.
    const R6 = rule({ id: 6, originProvinceCode: '19', destProvinceCode: '01', destWardCode: '01002', destWardName: 'Cầu Giấy' });
    const R16 = rule({ ...TN_HN, id: 16 });
    const P1W1: Spec = { wardEnds: 1, provinceEnds: 1, serviceExact: 0, vehicleExact: 0 };
    matchRules.mockResolvedValue(
      matchOf(
        [
          combo('CARPOOL', 'CAR_4', 6, [rank(6, 'WINNER', P1W1)]),
          combo('CARPOOL', null, 6, [rank(6, 'WINNER', P1W1)]),
          combo('CARPOOL', 'CAR_7', 6, [rank(6, 'WINNER', P1W1)]),
          combo('RIDE', 'CAR_4', 6, [rank(6, 'WINNER', P1W1)]),
          combo('RIDE', 'CAR_7', 6, [rank(6, 'WINNER', P1W1)]),
        ],
        [R6],
      ),
    );
    searchRules.mockResolvedValue(pageOf([R6, R16], 2));
    const u = await renderManager();
    await pickPlace(u, 'Điểm đón', 'thai nguyen', 'Cả tỉnh Thái Nguyên');
    await pickPlace(u, 'Điểm đến', 'cau giay', 'Cầu Giấy, Hà Nội');
    expect(searchRules).toHaveBeenLastCalledWith({ originProvinceCode: '19', ...CAU_GIAY, page: 1, limit: 50 });
    expect(matchRules).toHaveBeenCalledWith({ originProvinceCode: '19', ...CAU_GIAY });
    expect(panel()).toHaveTextContent('Bạn chọn cả tỉnh nên quy tắc cấp xã không được xét');
    await waitFor(() => expect(comboButton('Ghép xe · Xe 4 chỗ')).toHaveAttribute('aria-pressed', 'true'));
    await waitForResult({ shown: [6, 16] });
    const r6 = screen.getByTestId('rule-row-6');
    expect(r6).not.toHaveClass('bg-emerald-50/70');
    expect(r6).toHaveClass('bg-amber-50/70');
    expect(allWinnerBadges()).toHaveLength(0);
    const badge = within(r6).getByText('CẤP TỈNH — xã có luật riêng thì thắng');
    expect(badge).toHaveAttribute('title', expect.stringContaining('quy tắc cấp xã chưa được xét'));
    expect(within(r6).getByText('#6').parentElement).toContainElement(badge);
    expect(within(screen.getByTestId('rule-row-16')).queryByText(/CẤP TỈNH|ĐANG ÁP|^Thua/)).not.toBeInTheDocument();
  });

  it('cặp điểm trúng ĐỒNG GIÁ ⇒ băng vàng trong khung; luật macro «thắng» của tổ hợp đồng giá có nhãn xám «Bị đồng giá bỏ qua», KHÔNG xanh', async () => {
    const FLAT = { source: 'FLAT_DEFAULT' as const, rowId: 31, price: 250000, unit: 'SEAT' as const };
    matchRules.mockResolvedValue(
      matchOf([
        combo('CARPOOL', 'CAR_4', null, [], FLAT),
        combo('CARPOOL', null, null, [], FLAT),
        combo('CARPOOL', 'CAR_7', 13, R7_RANKING(), FLAT),
        combo('RIDE', 'CAR_4', 14, [rank(14, 'WINNER'), rank(15, 'LOSES_PRIORITY')]), // bao xe: bảng đồng giá không có hàng
        combo('RIDE', 'CAR_7', 13, R7_RANKING()),
      ]),
    );
    searchRules.mockResolvedValue(pageOf([R13, R12, R14], 3));
    const u = await renderManager();
    await pickPlace(u, 'Điểm đón', 'dai tu', 'Đại Từ, Thái Nguyên');
    await pickPlace(u, 'Điểm đến', 'cau giay', 'Cầu Giấy, Hà Nội');
    expect(await within(panel()).findByTestId('macro-match-flat-banner')).toHaveTextContent('Xem tab «Sân bay & đồng giá».');
    expect(comboButton('Ghép xe · Xe 7 chỗ')).toHaveAttribute('aria-pressed', 'true');
    expect(comboButton('Ghép xe · Xe 7 chỗ')).toHaveTextContent('Đồng giá 250.000đ/ghế (hàng #31) — mọi quy tắc bị bỏ qua');
    await waitForResult({ shown: [13, 12, 14] });
    const r13 = screen.getByTestId('rule-row-13');
    expect(r13).not.toHaveClass('bg-emerald-50/70');
    expect(winnerBadgeOf(13)).not.toBeInTheDocument();
    expect(within(r13).getByText('Bị đồng giá bỏ qua')).toBeInTheDocument();

    // tổ hợp KHÔNG đồng giá: như thường
    await u.click(comboButton('Bao xe · Xe 4 chỗ'));
    expect(winnerBadgeOf(14)).toHaveTextContent('ĐANG ÁP · Bao xe 4 chỗ');
    expect(screen.getByTestId('rule-row-14')).toHaveClass('bg-emerald-50/70');
    expect(screen.queryByText('Bị đồng giá bỏ qua')).not.toBeInTheDocument();
  });

  it('máy chủ CŨ (400 «numeric string»): báo đỏ phía trên bảng, bảng KHÔNG còn dòng nào (không bao giờ hiện danh sách không lọc)', async () => {
    searchRules.mockRejectedValue(UNSUPPORTED());
    const u = await renderManager();
    expect(ruleRows()).toHaveLength(3);
    await choose(u, 'Dịch vụ', 'Bao xe');
    expect(await screen.findByTestId('macro-search-unsupported')).toHaveTextContent(UNSUPPORTED_TEXT);
    expect(ruleRows()).toHaveLength(0);
    expect(screen.queryByText('Không có quy tắc nào khớp bộ lọc.')).not.toBeInTheDocument();
    expect(toastMock).not.toHaveBeenCalled();

    // «Xoá lọc» ⇒ về danh sách thường (máy chủ cũ vẫn có), hết báo
    await u.click(screen.getByRole('button', { name: 'Xoá lọc' }));
    await screen.findByTestId('rule-row-1');
    expect(screen.queryByTestId('macro-search-unsupported')).not.toBeInTheDocument();
  });

  it('máy chủ CŨ với tra «đang áp»: khung báo cùng câu đỏ, không dòng nào được tô', async () => {
    searchRules.mockResolvedValue(pageOf([R13, R12], 2));
    matchRules.mockRejectedValue(UNSUPPORTED('GET /pricing/macro-rules/match'));
    const u = await renderManager();
    await pickPlace(u, 'Điểm đón', 'dai tu', 'Đại Từ, Thái Nguyên');
    await pickPlace(u, 'Điểm đến', 'cau giay', 'Cầu Giấy, Hà Nội');
    expect(await screen.findByTestId('macro-match-error')).toHaveTextContent(MATCH_UNSUPPORTED_TEXT);
    await screen.findByTestId('rule-row-13');
    expect(allWinnerBadges()).toHaveLength(0);
  });

  it('lỗi tìm kiếm khác: toast «Lỗi tìm kiếm» kèm câu lỗi; không để lại dòng của danh sách trước', async () => {
    searchRules.mockRejectedValue(new Error('Máy chủ đang gặp sự cố'));
    const u = await renderManager();
    await choose(u, 'Dịch vụ', 'Bao xe');
    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith({
        title: 'Lỗi tìm kiếm',
        description: 'Máy chủ đang gặp sự cố',
        variant: 'destructive',
      }),
    );
    expect(await screen.findByText('Không tải được kết quả tìm kiếm — bấm «Làm mới» để thử lại.')).toBeInTheDocument();
    expect(screen.queryByTestId('macro-search-unsupported')).not.toBeInTheDocument();
    expect(ruleRows()).toHaveLength(0);
  });

  it('lỗi khác khi tra «đang áp»: khung ghi rõ lỗi, không dòng nào được tô, không toast', async () => {
    searchRules.mockResolvedValue(pageOf([R13, R12], 2));
    matchRules.mockRejectedValue(new Error('Hết thời gian chờ'));
    const u = await renderManager();
    await pickPlace(u, 'Điểm đón', 'dai tu', 'Đại Từ, Thái Nguyên');
    await pickPlace(u, 'Điểm đến', 'cau giay', 'Cầu Giấy, Hà Nội');
    expect(await screen.findByTestId('macro-match-error')).toHaveTextContent(
      'Không tra được quy tắc đang áp dụng: Hết thời gian chờ',
    );
    await waitForResult({ shown: [13, 12] });
    expect(allWinnerBadges()).toHaveLength(0);
    expect(toastMock).not.toHaveBeenCalled();
  });

  it('liên kết sâu ?ruleId=12: lần nạp ĐẦU là route danh sách CŨ với noteSearch «#12» (chạy cả trên backend cũ), KHÔNG BAO GIỜ gọi tìm kiếm mới; «Xoá lọc» về danh sách thường', async () => {
    window.history.pushState({}, '', '/master-data?ruleId=12');
    noteListReturns(() => pageOf([R12], 1));
    render(<PricingMacroManager />);
    await screen.findByTestId('rule-row-12');
    expect(getRules).toHaveBeenCalledTimes(1);
    expect(getRules).toHaveBeenCalledWith({ page: 1, limit: 50, noteSearch: '#12' });
    expect(qBox()).toHaveValue('#12');
    expect(screen.queryByRole('button', { name: 'Bỏ lọc quy tắc' })).not.toBeInTheDocument(); // chip cũ đã bỏ

    const u = ue();
    await u.click(screen.getByRole('button', { name: 'Xoá lọc' }));
    await screen.findByTestId('rule-row-1');
    expect(getRules).toHaveBeenCalledTimes(2);
    expect(getRules).toHaveBeenLastCalledWith({ page: 1, limit: 50 });
    expect(qBox()).toHaveValue('');
    await sleep(400);
    expect(getRules).toHaveBeenCalledTimes(2); // «Xoá lọc» áp ngay, không có lượt «#12» thừa
    expect(searchRules).not.toHaveBeenCalled();
  });

  it('liên kết sâu trên backend CŨ (…/search không có): vẫn hiện đúng quy tắc, không báo «máy chủ chưa hỗ trợ»', async () => {
    window.history.pushState({}, '', '/master-data?ruleId=12');
    searchRules.mockRejectedValue(UNSUPPORTED());
    noteListReturns(() => pageOf([R12], 1));
    render(<PricingMacroManager />);
    await screen.findByTestId('rule-row-12');
    await sleep(30);
    expect(searchRules).not.toHaveBeenCalled();
    expect(screen.queryByTestId('macro-search-unsupported')).not.toBeInTheDocument();
  });

  it('danh sách THƯỜNG nạp lỗi ngay sau một lượt có lọc ⇒ không giữ dòng đã lọc dưới thanh lọc trống (vẫn toast)', async () => {
    searchRules.mockResolvedValue(pageOf([R13, R12], 2));
    const u = await renderManager();
    await choose(u, 'Dịch vụ', 'Bao xe');
    await waitForResult({ shown: [13, 12], gone: [1] });

    getRules.mockRejectedValue(new Error('Mất kết nối'));
    await u.click(screen.getByRole('button', { name: 'Xoá lọc' }));
    await waitFor(() =>
      expect(toastMock).toHaveBeenCalledWith({
        title: 'Lỗi tải dữ liệu Macro',
        description: 'Mất kết nối',
        variant: 'destructive',
      }),
    );
    await waitFor(() => expect(ruleRows()).toHaveLength(0));
    expect(screen.getByText('Không tải được danh sách quy tắc — bấm «Làm mới» để thử lại.')).toBeInTheDocument();
    expect(screen.queryByText(/Chưa có quy tắc macro nào/)).not.toBeInTheDocument();
    expect(screen.getByText(/Danh sách Quy tắc Điều chỉnh Khu vực \(0\)/)).toBeInTheDocument();
  });

  it('danh sách THƯỜNG nạp lỗi khi bảng đang là danh sách thường ⇒ giữ nguyên dòng như cũ (chỉ toast)', async () => {
    const u = await renderManager();
    getRules.mockRejectedValue(new Error('Mất kết nối'));
    await u.click(screen.getByRole('button', { name: 'Làm mới' }));
    await waitFor(() => expect(toastMock).toHaveBeenCalledTimes(1));
    await waitForResult({ shown: [1, 2, 3] });
  });

  it('?ruleId= không phải số ⇒ bỏ qua, danh sách thường', async () => {
    window.history.pushState({}, '', '/master-data?ruleId=12abc');
    await renderManager();
    expect(getRules).toHaveBeenCalledWith({ page: 1, limit: 50 });
    expect(searchRules).not.toHaveBeenCalled();
    expect(qBox()).toHaveValue('');
  });

  it('kết quả tra «đang áp» CŨ về muộn không đè kết quả của cặp điểm mới', async () => {
    // Cặp mới Đại Từ → Nội Bài: #40 (xã→xã, mọi dịch vụ/xe) thắng cả 5 tổ hợp.
    const R40 = rule({ ...TN_HN, id: 40, destWardCode: '01003', destWardName: 'Nội Bài' });
    const ALL: Spec = { wardEnds: 2, provinceEnds: 0, serviceExact: 0, vehicleExact: 0 };
    let releaseOld: (v: unknown) => void = () => {};
    matchRules.mockImplementation((p: { destWardCode?: string }) =>
      p.destWardCode === '01002'
        ? new Promise((r) => (releaseOld = r))
        : Promise.resolve(
            matchOf(
              [
                combo('CARPOOL', 'CAR_4', 40, [rank(40, 'WINNER', ALL)]),
                combo('CARPOOL', null, 40, [rank(40, 'WINNER', ALL)]),
                combo('CARPOOL', 'CAR_7', 40, [rank(40, 'WINNER', ALL)]),
                combo('RIDE', 'CAR_4', 40, [rank(40, 'WINNER', ALL)]),
                combo('RIDE', 'CAR_7', 40, [rank(40, 'WINNER', ALL)]),
              ],
              [R40],
            ),
          ),
    );
    searchRules.mockResolvedValue(pageOf([R13, R40], 2));
    const u = await renderManager();
    await pickPlace(u, 'Điểm đón', 'dai tu', 'Đại Từ, Thái Nguyên');
    await pickPlace(u, 'Điểm đến', 'cau giay', 'Cầu Giấy, Hà Nội'); // tra lần 1: treo
    await u.click(screen.getByRole('button', { name: 'Bỏ Điểm đến' }));
    await pickPlace(u, 'Điểm đến', 'noi bai', 'Nội Bài, Hà Nội'); // tra lần 2: về ngay
    await waitFor(() => expect(winnerBadgeOf(40)).toBeInTheDocument());
    expect(matchRules).toHaveBeenLastCalledWith({ ...DAI_TU, destProvinceCode: '01', destWardCode: '01003' });

    releaseOld(MATCH); // lần 1 (13 thắng ở ghép/7) về muộn
    await sleep(30);
    expect(winnerBadgeOf(40)).toBeInTheDocument();
    expect(winnerBadgeOf(13)).not.toBeInTheDocument();
    expect(comboButton('Ghép xe · Xe 4 chỗ')).toHaveAttribute('aria-pressed', 'true');
  });

  it('xoá một quy tắc khi đang lọc ⇒ nạp lại ĐÚNG bộ lọc đang có và tra lại «đang áp» (quy tắc có thể đã đổi)', async () => {
    searchRules.mockResolvedValue(pageOf([R13, R12, R14, R15], 4));
    deleteRule.mockResolvedValue(undefined);
    const u = await renderManager();
    await pickPlace(u, 'Điểm đón', 'dai tu', 'Đại Từ, Thái Nguyên');
    await pickPlace(u, 'Điểm đến', 'cau giay', 'Cầu Giấy, Hà Nội');
    await waitFor(() => expect(winnerBadgeOf(13)).toHaveTextContent('ĐANG ÁP · Ghép 7 chỗ'));
    await choose(u, 'Dịch vụ', 'Bao xe');
    await screen.findByTestId('rule-row-12');
    // lọc «Bao xe» ⇒ tổ hợp bao xe ĐẦU TIÊN có luật thắng (bao xe/4: #14), không còn tô luật của ghép/7
    await waitFor(() => expect(winnerBadgeOf(14)).toHaveTextContent('ĐANG ÁP · Bao xe 4 chỗ'));
    expect(winnerBadgeOf(13)).not.toBeInTheDocument();
    expect(matchRules).toHaveBeenCalledTimes(1); // đổi dịch vụ không tra lại (5 tổ hợp đã đủ)
    const before = searchRules.mock.calls.length;

    await u.click(screen.getByRole('button', { name: /^Xoá quy tắc #12\b/ }));
    await u.click(await screen.findByRole('button', { name: 'Xoá quy tắc' }));
    await waitFor(() => expect(deleteRule).toHaveBeenCalledWith(12));
    await waitFor(() => expect(searchRules.mock.calls.length).toBe(before + 1));
    expect(searchRules).toHaveBeenLastCalledWith({
      ...DAI_TU,
      ...CAU_GIAY,
      serviceType: 'RIDE',
      page: 1,
      limit: 50,
    });
    await waitFor(() => expect(matchRules).toHaveBeenCalledTimes(2));
    expect(getRules).toHaveBeenCalledTimes(1);
  });

  it('lưu sửa một quy tắc khi đang lọc ⇒ nạp lại ĐÚNG bộ lọc đang có', async () => {
    noteListReturns(() => pageOf([TWO_WAY], 1));
    updateRule.mockResolvedValue({ ...TWO_WAY });
    const u = await renderManager();
    await u.type(qBox(), '#2');
    await waitForResult({ shown: [2], gone: [1, 3] });
    expect(getRules).toHaveBeenCalledTimes(2);

    await u.click(screen.getByRole('button', { name: /^Sửa quy tắc #2\b/ }));
    const dlg = await screen.findByRole('dialog', { name: /Chỉnh sửa quy tắc macro/ });
    await u.click(within(dlg).getByRole('button', { name: 'Lưu quy tắc' }));
    await waitFor(() => expect(updateRule).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(getRules).toHaveBeenCalledTimes(3));
    expect(getRules).toHaveBeenLastCalledWith({ page: 1, limit: 50, noteSearch: '#2' });
    expect(searchRules).not.toHaveBeenCalled();
  });

  it('vùng chọn tự XOÁ khi đổi bộ lọc (tránh sửa/xoá nhầm quy tắc của bộ lọc hoặc quận trước)', async () => {
    searchRules.mockResolvedValue(pageOf([rule({ id: 9 })], 1));
    bulkDelete.mockResolvedValue({ deleted: [9], missing: [] });
    const u = await renderManager();
    await u.click(screen.getByRole('checkbox', { name: /^Chọn quy tắc #1\b/ }));
    expect(screen.getByRole('button', { name: 'Xoá đã chọn (1)' })).toBeInTheDocument();

    await choose(u, 'Dịch vụ', 'Bao xe');
    await screen.findByTestId('rule-row-9');
    expect(screen.queryByTestId('rule-row-1')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Xoá đã chọn/ })).not.toBeInTheDocument();

    await u.click(screen.getByRole('checkbox', { name: /^Chọn quy tắc #9\b/ }));
    await u.click(screen.getByRole('button', { name: 'Xoá đã chọn (1)' }));
    await u.click(await screen.findByRole('button', { name: 'Xoá 1 quy tắc' }));
    await waitFor(() => expect(bulkDelete).toHaveBeenCalledTimes(1));
    expect(bulkDelete.mock.calls[0][0]).toEqual([9]);
  });

  it('lọc quận cũ (Quận Thanh Xuân) gửi originLegacyDistrictCode, bật giáp ranh gửi includeBoundaryOverlap và gắn nhãn «Giáp ranh»', async () => {
    getWards.mockResolvedValue([
      { code: '00352', name: 'Phương Liệt', provinceCode: '01' },
      { code: '00364', name: 'Khương Đình', provinceCode: '01' },
      { code: '00367', name: 'Thanh Xuân', provinceCode: '01' },
      { code: '00175', name: 'Yên Hoà', provinceCode: '01' },
    ]);
    searchRules.mockImplementation(async (params: { includeBoundaryOverlap?: boolean }) =>
      params.includeBoundaryOverlap
        ? pageOf(
            [
              rule({ id: 101, originProvinceCode: '01', originWardCode: '00352', originWardName: 'Phương Liệt' }),
              rule({ id: 102, originProvinceCode: '01', originWardCode: '00175', originWardName: 'Yên Hoà' }),
            ],
            2,
          )
        : pageOf([rule({ id: 101, originProvinceCode: '01', originWardCode: '00352', originWardName: 'Phương Liệt' })], 1),
    );
    const u = await renderManager();
    await u.type(placeBox('Điểm đón'), 'Quận Thanh Xuân');
    await u.click(await screen.findByRole('option', { name: /^Quận Thanh Xuân,/ }));

    await waitFor(() =>
      expect(searchRules).toHaveBeenCalledWith(
        expect.objectContaining({ originLegacyDistrictCode: '009' }),
      ),
    );
    await screen.findByTestId('rule-row-101');
    expect(screen.queryByTestId('rule-row-102')).not.toBeInTheDocument();

    const overlapToggle = screen.getByRole('checkbox', { name: /Gồm cả 1 xã giáp ranh \(Yên Hoà\)/ });
    await u.click(overlapToggle);
    await waitFor(() =>
      expect(searchRules).toHaveBeenCalledWith(
        expect.objectContaining({ originLegacyDistrictCode: '009', includeBoundaryOverlap: true }),
      ),
    );
    const coreRow = await screen.findByTestId('rule-row-101');
    const overlapRow = await screen.findByTestId('rule-row-102');
    expect(within(coreRow).queryByText('Giáp ranh')).not.toBeInTheDocument();
    expect(within(overlapRow).getByText('Giáp ranh')).toBeInTheDocument();
  });

  describe('trạng thái điểm đặc biệt tới ô chọn điểm (zonesStatus)', () => {
    it('ĐANG tải ⇒ ô chọn điểm báo đang tải và KHÔNG tô sẵn dòng nào (Enter không tự chọn)', async () => {
      getZones.mockReturnValue(new Promise(() => {}));
      const u = await renderManager();
      await u.type(placeBox('Điểm đón'), 'dai tu');
      const option = await screen.findByRole('option', { name: 'Đại Từ, Thái Nguyên' });
      expect(placeHint('Điểm đón')).toHaveTextContent('Đang tải điểm đặc biệt (sân bay…)…');
      await sleep(30);
      expect(option).toHaveAttribute('aria-selected', 'false');
      await u.keyboard('{Enter}');
      expect(screen.queryByTestId('place-picker-chip-Điểm đón')).not.toBeInTheDocument();
    });

    it('LỖI ⇒ trang vẫn chạy; ô chọn điểm báo lỗi và KHÔNG tô sẵn dòng nào', async () => {
      getZones.mockRejectedValue(new Error('500'));
      const u = await renderManager();
      expect(ruleRows()).toHaveLength(3);
      await u.type(placeBox('Điểm đón'), 'dai tu');
      const option = await screen.findByRole('option', { name: 'Đại Từ, Thái Nguyên' });
      await waitFor(() => expect(placeHint('Điểm đón')).toHaveTextContent('Không tải được điểm đặc biệt (sân bay…)'));
      expect(option).toHaveAttribute('aria-selected', 'false');
      expect(toastMock).not.toHaveBeenCalled();
    });

    it('ĐÃ tải ⇒ tô sẵn dòng chắc chắn (Enter chọn được) và tìm được sân bay (ZONE:<mã>)', async () => {
      const u = await renderManager();
      await u.type(placeBox('Điểm đón'), 'dai tu');
      await waitFor(() =>
        expect(screen.getByRole('option', { name: 'Đại Từ, Thái Nguyên' })).toHaveAttribute('aria-selected', 'true'),
      );
      expect(placeHint('Điểm đón')).not.toHaveTextContent(/điểm đặc biệt \(sân bay/);
      await u.keyboard('{Enter}');
      expect(searchRules).toHaveBeenLastCalledWith({ ...DAI_TU, page: 1, limit: 50 });

      await u.type(placeBox('Điểm đến'), 'san bay noi bai');
      await waitFor(() =>
        expect(screen.getByRole('option', { name: 'Sân bay Nội Bài, Hà Nội · điểm đặc biệt' })).toHaveAttribute(
          'aria-selected',
          'true',
        ),
      );
      await u.keyboard('{Enter}');
      expect(searchRules).toHaveBeenLastCalledWith({
        ...DAI_TU,
        destProvinceCode: '01',
        destWardCode: 'ZONE:NOIBAI',
        page: 1,
        limit: 50,
      });
      expect(matchRules).toHaveBeenLastCalledWith({ ...DAI_TU, destProvinceCode: '01', destWardCode: 'ZONE:NOIBAI' });
    });
  });

  it('StrictMode (effect chạy hai lần): liên kết sâu, điểm đặc biệt «đã tải» (Enter tự chọn) và tô dòng thắng vẫn đúng', async () => {
    window.history.pushState({}, '', '/master-data?ruleId=12');
    noteListReturns(() => pageOf([R12], 1));
    searchRules.mockResolvedValue(pageOf([R13, R12, R5], 3));
    render(<PricingMacroManager />, { reactStrictMode: true });
    await screen.findByTestId('rule-row-12');
    expect(getRules).toHaveBeenLastCalledWith({ page: 1, limit: 50, noteSearch: '#12' });
    expect(getRules.mock.calls.every(([p]) => p.noteSearch === '#12')).toBe(true); // không lượt nào KHÔNG lọc
    expect(searchRules).not.toHaveBeenCalled();
    expect(qBox()).toHaveValue('#12');

    const u = ue();
    await u.type(placeBox('Điểm đón'), 'dai tu');
    await waitFor(() =>
      expect(screen.getByRole('option', { name: 'Đại Từ, Thái Nguyên' })).toHaveAttribute('aria-selected', 'true'),
    );
    await u.keyboard('{Enter}');
    await pickPlace(u, 'Điểm đến', 'cau giay', 'Cầu Giấy, Hà Nội');
    await waitFor(() => expect(winnerBadgeOf(13)).toBeInTheDocument());
    expect(searchRules).toHaveBeenLastCalledWith({ q: '#12', ...DAI_TU, ...CAU_GIAY, page: 1, limit: 50 });
  });

  describe('sắp xếp quy tắc (ô chọn + tiêu đề cột)', () => {
    it('chọn từ ô «Sắp xếp quy tắc» đưa về trang 1 và gửi sortBy/sortOrder xuống danh sách thường', async () => {
      getRules.mockImplementation(async (p: { page: number }) =>
        pageOf([p.page === 1 ? ONE_WAY : rule({ id: 400 + p.page })], 120, p.page),
      );
      const u = await renderManager();
      await u.click(screen.getByRole('button', { name: 'Trang sau' }));
      await waitFor(() => expect(getRules).toHaveBeenLastCalledWith({ page: 2, limit: 50 }));
      await waitFor(() => expect(screen.getByTestId('rules-pager')).toHaveTextContent('Trang 2 / 3'));

      await u.click(screen.getByRole('combobox', { name: 'Sắp xếp quy tắc' }));
      await u.click(await screen.findByRole('option', { name: 'Giá / Điều chỉnh: Thấp → Cao' }));

      await waitFor(() =>
        expect(getRules).toHaveBeenLastCalledWith({
          page: 1,
          limit: 50,
          sortBy: 'adjustmentValue',
          sortOrder: 'ASC',
        }),
      );
      expect(screen.getByTestId('rules-pager')).toHaveTextContent('Trang 1 / 3');
    });

    it('bấm tiêu đề cột «Mức điều chỉnh» đảo ASC → DESC → Mặc định, đồng bộ với ô chọn và tìm kiếm có lọc', async () => {
      searchRules.mockResolvedValue(pageOf([CANONICAL], 1));
      const u = await renderManager();

      const sortTrigger = screen.getByRole('combobox', { name: 'Sắp xếp quy tắc' });
      const adjHeader = screen.getByRole('button', { name: /^Mức điều chỉnh/ });

      // Lần 1: Thấp → Cao (ASC)
      await u.click(adjHeader);
      await waitFor(() =>
        expect(getRules).toHaveBeenLastCalledWith({
          page: 1,
          limit: 50,
          sortBy: 'adjustmentValue',
          sortOrder: 'ASC',
        }),
      );
      expect(sortTrigger).toHaveTextContent('Giá / Điều chỉnh: Thấp → Cao');

      // Lần 2: Cao → Thấp (DESC)
      await u.click(adjHeader);
      await waitFor(() =>
        expect(getRules).toHaveBeenLastCalledWith({
          page: 1,
          limit: 50,
          sortBy: 'adjustmentValue',
          sortOrder: 'DESC',
        }),
      );
      expect(sortTrigger).toHaveTextContent('Giá / Điều chỉnh: Cao → Thấp');

      // Lần 3: về Mặc định (bỏ sortBy/sortOrder)
      await u.click(adjHeader);
      await waitFor(() => expect(getRules).toHaveBeenLastCalledWith({ page: 1, limit: 50 }));
      expect(sortTrigger).toHaveTextContent('Mặc định (Ưu tiên & Mới nhất)');

      // Khi đang lọc nâng cao, bấm cột «Điểm đón (Tỉnh / Xã)» gửi sortBy=origin, sortOrder=ASC qua searchPricingMacroRules
      await choose(u, 'Dịch vụ', 'Bao xe');
      await waitFor(() => expect(searchRules).toHaveBeenLastCalledWith({ serviceType: 'RIDE', page: 1, limit: 50 }));

      await u.click(screen.getByRole('button', { name: /^Điểm đón \(Tỉnh \/ Xã\)/ }));
      await waitFor(() =>
        expect(searchRules).toHaveBeenLastCalledWith({
          serviceType: 'RIDE',
          page: 1,
          limit: 50,
          sortBy: 'origin',
          sortOrder: 'ASC',
        }),
      );
    });
  });

  describe('lịch sử sửa đổi quy tắc (badge, hộp thoại & lọc chỉ rule đã sửa)', () => {
    it('hiện badge «Đã sửa N lần» + mức giá cũ → mới, bấm vào mở hộp thoại lịch sử chi tiết', async () => {
      const editedRule = rule({
        id: 77,
        adjustmentType: 'DELTA_AMOUNT',
        adjustmentValue: 50000,
        editCount: 2,
        lastEditedAt: '2026-12-16T03:30:00.000Z',
        lastEditedByName: 'Nguyễn Vận Hành',
        lastChanges: [{ field: 'adjustmentValue', from: 30000, to: 50000 }],
      });
      getRules.mockResolvedValue([editedRule]);
      getRuleHistory.mockResolvedValue({
        ruleId: 77,
        total: 2,
        wardNames: {},
        items: [
          {
            id: 201,
            ruleId: 77,
            action: 'UPDATE',
            changedByUserId: 'u-1',
            changedByName: 'Nguyễn Vận Hành',
            beforeSnapshot: {
              name: '',
              isActive: true,
              priority: 0,
              serviceType: 'ALL',
              vehicleType: 'ALL',
              originProvinceCode: '01',
              originWardCode: null,
              destProvinceCode: '33',
              destWardCode: null,
              adjustmentType: 'DELTA_AMOUNT',
              adjustmentValue: 30000,
              applyPerSeat: true,
              isBidirectional: false,
              note: null,
            },
            afterSnapshot: {
              name: '',
              isActive: true,
              priority: 0,
              serviceType: 'ALL',
              vehicleType: 'ALL',
              originProvinceCode: '01',
              originWardCode: null,
              destProvinceCode: '33',
              destWardCode: null,
              adjustmentType: 'DELTA_AMOUNT',
              adjustmentValue: 50000,
              applyPerSeat: true,
              isBidirectional: false,
              note: null,
            },
            changes: [{ field: 'adjustmentValue', from: 30000, to: 50000 }],
            createdAt: '2026-12-16T03:30:00.000Z',
          },
          {
            id: 200,
            ruleId: 77,
            action: 'CREATE',
            changedByUserId: 'u-1',
            changedByName: 'Nguyễn Vận Hành',
            beforeSnapshot: null,
            afterSnapshot: {
              name: '',
              isActive: true,
              priority: 0,
              serviceType: 'ALL',
              vehicleType: 'ALL',
              originProvinceCode: '01',
              originWardCode: null,
              destProvinceCode: '33',
              destWardCode: null,
              adjustmentType: 'DELTA_AMOUNT',
              adjustmentValue: 30000,
              applyPerSeat: true,
              isBidirectional: false,
              note: null,
            },
            changes: [],
            createdAt: '2026-12-15T02:00:00.000Z',
          },
        ],
      });

      render(<PricingMacroManager />);
      const row = await screen.findByTestId('rule-row-77');
      const u = ue();
      const badge = within(row).getByTestId('rule-edited-badge-77');
      expect(badge).toHaveTextContent('Đã sửa 2 lần');
      expect(row).toHaveTextContent('+30.000 đ/ghế → +50.000 đ/ghế');

      await u.click(badge);
      await waitFor(() => expect(getRuleHistory).toHaveBeenCalledWith(77, 100));
      const dialog = await screen.findByRole('dialog');
      expect(dialog).toHaveTextContent('Lịch sử sửa đổi quy tắc #77');
      expect(await within(dialog).findByTestId('macro-history-item-201')).toHaveTextContent('Nguyễn Vận Hành');
      expect(within(dialog).getByTestId('macro-history-item-201')).toHaveTextContent('+30.000 đ/ghế');
      expect(within(dialog).getByTestId('macro-history-item-201')).toHaveTextContent('+50.000 đ/ghế');
      expect(within(dialog).getByTestId('macro-history-item-200')).toHaveTextContent('Tạo mới');
    });

    it('tích «Chỉ quy tắc đã từng chỉnh sửa» gọi searchPricingMacroRules với editedOnly: true', async () => {
      searchRules.mockResolvedValue(pageOf([TWO_WAY], 1));
      const u = await renderManager();

      await u.click(screen.getByRole('checkbox', { name: 'Chỉ quy tắc đã từng chỉnh sửa' }));
      await waitFor(() =>
        expect(searchRules).toHaveBeenLastCalledWith({
          editedOnly: true,
          page: 1,
          limit: 50,
        }),
      );
    });
  });
});
