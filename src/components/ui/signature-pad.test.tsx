import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SignaturePad, type SignaturePadHandle } from './signature-pad';

function installCanvasMocks(opts: { toBlobReturnsNull?: boolean } = {}) {
  const ctx = {
    save: vi.fn(),
    restore: vi.fn(),
    setTransform: vi.fn(),
    scale: vi.fn(),
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fillStyle: '#ffffff',
    strokeStyle: '#0f172a',
    lineCap: 'round',
    lineJoin: 'round',
    lineWidth: 2,
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as any);
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (cb, type) {
    if (opts.toBlobReturnsNull) {
      cb(null);
      return;
    }
    cb(new Blob(['fake-png-bytes'], { type: type || 'image/png' }));
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  );
  return ctx;
}

describe('SignaturePad', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('từ chối chấm nhẹ nhỏ hơn ngưỡng nét ký và chỉ nhận khi vẽ đủ nét', async () => {
    const ctx = installCanvasMocks();
    const onChange = vi.fn();
    const ref = React.createRef<SignaturePadHandle>();

    render(<SignaturePad ref={ref} onChange={onChange} ariaLabel="Khung chữ ký test" />);
    const canvas = screen.getByLabelText('Khung chữ ký test');

    // Chấm nhẹ 3px — không tính là chữ ký
    fireEvent.pointerDown(canvas, { clientX: 10, clientY: 10, button: 0, pointerId: 1 });
    fireEvent.pointerMove(canvas, { clientX: 13, clientY: 10, pointerId: 1 });
    fireEvent.pointerUp(canvas, { pointerId: 1 });

    expect(ref.current?.isEmpty()).toBe(true);
    expect(onChange).not.toHaveBeenCalled();

    // Vẽ nét dài >= 18px
    fireEvent.pointerDown(canvas, { clientX: 10, clientY: 20, button: 0, pointerId: 2 });
    fireEvent.pointerMove(canvas, { clientX: 45, clientY: 30, pointerId: 2 });
    fireEvent.pointerUp(canvas, { pointerId: 2 });

    expect(ctx.stroke).toHaveBeenCalled();
    expect(ref.current?.isEmpty()).toBe(false);
    expect(onChange).toHaveBeenCalledWith(true);

    const blob = await ref.current!.toPngBlob();
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe('image/png');
    expect(blob.size).toBeGreaterThan(0);

    // Bấm nút Xoá ký lại
    fireEvent.click(screen.getByRole('button', { name: /Xoá ký lại/i }));
    expect(ref.current?.isEmpty()).toBe(true);
    expect(onChange).toHaveBeenLastCalledWith(false);
  });

  it('fallback sang toDataURL khi canvas.toBlob trả null (Zalo WebView cũ)', async () => {
    installCanvasMocks({ toBlobReturnsNull: true });
    const ref = React.createRef<SignaturePadHandle>();

    render(<SignaturePad ref={ref} ariaLabel="Khung fallback" />);
    const canvas = screen.getByLabelText('Khung fallback');

    fireEvent.pointerDown(canvas, { clientX: 5, clientY: 5, button: 0, pointerId: 1 });
    fireEvent.pointerMove(canvas, { clientX: 40, clientY: 25, pointerId: 1 });
    fireEvent.pointerUp(canvas, { pointerId: 1 });

    const blob = await ref.current!.toPngBlob();
    expect(blob.type).toBe('image/png');
    expect(blob.size).toBeGreaterThan(0);
  });

  it('báo lỗi khi gọi toPngBlob lúc chưa ký', async () => {
    installCanvasMocks();
    const ref = React.createRef<SignaturePadHandle>();
    render(<SignaturePad ref={ref} />);
    await expect(ref.current!.toPngBlob()).rejects.toThrow(/ký tay rõ nét/i);
  });
});
