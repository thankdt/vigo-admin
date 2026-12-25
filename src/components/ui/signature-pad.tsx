'use client';

import React from 'react';
import { RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export const MIN_SIGNATURE_STROKE_PX = 18;

export interface SignaturePadHandle {
  clear: () => void;
  isEmpty: () => boolean;
  toPngBlob: () => Promise<Blob>;
}

export interface SignaturePadProps {
  onChange?: (hasSignature: boolean) => void;
  disabled?: boolean;
  height?: number;
  className?: string;
  hint?: string;
  ariaLabel?: string;
}

function dataUrlToBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(',');
  const header = parts[0] || '';
  const mimeMatch = header.match(/data:([^;]+);base64/i);
  const mime = mimeMatch ? mimeMatch[1] : 'image/png';
  const raw = atob(parts[1] || '');
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    bytes[i] = raw.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export const SignaturePad = React.forwardRef<SignaturePadHandle, SignaturePadProps>(
  function SignaturePad(
    {
      onChange,
      disabled = false,
      height = 180,
      className,
      hint = 'Ký tay bằng ngón tay hoặc chuột vào khung trắng',
      ariaLabel = 'Khung ký tay điện tử',
    },
    ref,
  ) {
    const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
    const initializedRef = React.useRef(false);
    const dprRef = React.useRef(1);
    const isDrawingRef = React.useRef(false);
    const activePointerIdRef = React.useRef<number | null>(null);
    const capturedPointerIdRef = React.useRef<number | null>(null);
    const lastPointRef = React.useRef<{ x: number; y: number } | null>(null);
    const strokeDistanceRef = React.useRef(0);
    const hasValidSignatureRef = React.useRef(false);
    const [hasSignature, setHasSignature] = React.useState(false);

    const notifyChange = React.useCallback(
      (next: boolean) => {
        if (hasValidSignatureRef.current !== next) {
          hasValidSignatureRef.current = next;
          setHasSignature(next);
          onChange?.(next);
        }
      },
      [onChange],
    );

    const fillWhiteBackground = React.useCallback((canvas: HTMLCanvasElement) => {
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.restore();
    }, []);

    const setupCanvas = React.useCallback(
      (preserveContent: boolean) => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const cssWidth = Math.max(240, Math.round(rect.width || canvas.clientWidth || 480));
        const cssHeight = height;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const targetW = Math.round(cssWidth * dpr);
        const targetH = Math.round(cssHeight * dpr);

        if (initializedRef.current && canvas.width === targetW && canvas.height === targetH) {
          return;
        }

        let snapshot: HTMLCanvasElement | null = null;
        if (
          preserveContent &&
          initializedRef.current &&
          strokeDistanceRef.current > 0 &&
          canvas.width > 0 &&
          canvas.height > 0
        ) {
          snapshot = document.createElement('canvas');
          snapshot.width = canvas.width;
          snapshot.height = canvas.height;
          const sctx = snapshot.getContext('2d');
          sctx?.drawImage(canvas, 0, 0);
        }

        canvas.width = targetW;
        canvas.height = targetH;
        dprRef.current = dpr;
        initializedRef.current = true;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, targetW, targetH);

        if (snapshot) {
          ctx.drawImage(snapshot, 0, 0, targetW, targetH);
        }

        ctx.scale(dpr, dpr);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = '#0f172a';
      },
      [height],
    );

    React.useEffect(() => {
      setupCanvas(false);
      const handleResize = () => setupCanvas(true);
      window.addEventListener('resize', handleResize);
      return () => {
        window.removeEventListener('resize', handleResize);
      };
    }, [setupCanvas]);

    const clear = React.useCallback(() => {
      const canvas = canvasRef.current;
      isDrawingRef.current = false;
      activePointerIdRef.current = null;
      capturedPointerIdRef.current = null;
      lastPointRef.current = null;
      strokeDistanceRef.current = 0;
      if (canvas) {
        fillWhiteBackground(canvas);
      }
      notifyChange(false);
    }, [fillWhiteBackground, notifyChange]);

    const toPngBlob = React.useCallback(async (): Promise<Blob> => {
      const canvas = canvasRef.current;
      if (!canvas) {
        throw new Error('Không tìm thấy khung ký tên.');
      }
      if (!hasValidSignatureRef.current) {
        throw new Error('Vui lòng ký tay rõ nét vào khung trước khi xác nhận.');
      }
      return new Promise<Blob>((resolve, reject) => {
        if (typeof canvas.toBlob === 'function') {
          canvas.toBlob((blob) => {
            if (blob && blob.size > 0) {
              resolve(blob);
              return;
            }
            try {
              const fallback = dataUrlToBlob(canvas.toDataURL('image/png'));
              resolve(fallback);
            } catch {
              reject(new Error('Không thể xuất ảnh chữ ký. Vui lòng thử lại.'));
            }
          }, 'image/png');
        } else {
          try {
            resolve(dataUrlToBlob(canvas.toDataURL('image/png')));
          } catch {
            reject(new Error('Trình duyệt không hỗ trợ xuất ảnh chữ ký.'));
          }
        }
      });
    }, []);

    React.useImperativeHandle(
      ref,
      () => ({
        clear,
        isEmpty: () => !hasValidSignatureRef.current,
        toPngBlob,
      }),
      [clear, toPngBlob],
    );

    const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
      const canvas = canvasRef.current;
      if (!canvas) return { x: 0, y: 0 };
      const rect = canvas.getBoundingClientRect();
      const logicalW = canvas.width / (dprRef.current || 1);
      const logicalH = canvas.height / (dprRef.current || 1);
      const scaleX = rect.width > 0 ? logicalW / rect.width : 1;
      const scaleY = rect.height > 0 ? logicalH / rect.height : 1;
      return {
        x: (e.clientX - rect.left) * scaleX,
        y: (e.clientY - rect.top) * scaleY,
      };
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (disabled) return;
      if (isDrawingRef.current) return;
      if (e.button !== undefined && e.button !== 0 && e.pointerType === 'mouse') return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      setupCanvas(true);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      capturedPointerIdRef.current = null;
      try {
        if (typeof canvas.setPointerCapture === 'function') {
          canvas.setPointerCapture(e.pointerId);
          capturedPointerIdRef.current = e.pointerId;
        }
      } catch {
        /* ignore in unsupported WebViews / jsdom */
      }

      const pt = getPoint(e);
      isDrawingRef.current = true;
      activePointerIdRef.current = e.pointerId;
      lastPointRef.current = pt;
      ctx.beginPath();
      ctx.moveTo(pt.x, pt.y);
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!isDrawingRef.current || disabled) return;
      if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const pt = getPoint(e);
      const prev = lastPointRef.current;
      if (!prev) {
        lastPointRef.current = pt;
        return;
      }

      const dx = pt.x - prev.x;
      const dy = pt.y - prev.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 0.5) return;

      ctx.beginPath();
      ctx.moveTo(prev.x, prev.y);
      ctx.lineTo(pt.x, pt.y);
      ctx.stroke();

      lastPointRef.current = pt;
      strokeDistanceRef.current += dist;
      if (strokeDistanceRef.current >= MIN_SIGNATURE_STROKE_PX) {
        notifyChange(true);
      }
    };

    const finishDrawing = (e: React.PointerEvent<HTMLCanvasElement>) => {
      if (!isDrawingRef.current) return;
      if (activePointerIdRef.current !== null && e.pointerId !== activePointerIdRef.current) return;
      isDrawingRef.current = false;
      activePointerIdRef.current = null;
      lastPointRef.current = null;
      const canvas = canvasRef.current;
      if (canvas && capturedPointerIdRef.current === e.pointerId) {
        try {
          if (typeof canvas.releasePointerCapture === 'function') {
            canvas.releasePointerCapture(e.pointerId);
          }
        } catch {
          /* ignore */
        }
      }
      capturedPointerIdRef.current = null;
    };

    const handlePointerLeave = (e: React.PointerEvent<HTMLCanvasElement>) => {
      // Nếu trình duyệt đã giữ pointerCapture thì không cắt nét khi tay/chuột lướt qua viền khung.
      if (capturedPointerIdRef.current === e.pointerId) return;
      finishDrawing(e);
    };

    return (
      <div className={cn('space-y-2', className)}>
        <div
          className={cn(
            'relative overflow-hidden rounded-lg border-2 border-dashed bg-white transition-colors',
            disabled ? 'opacity-60 pointer-events-none' : 'border-slate-300 hover:border-primary/60',
          )}
        >
          <canvas
            ref={canvasRef}
            role="img"
            aria-label={ariaLabel}
            style={{ height: `${height}px`, touchAction: 'none' }}
            className="block w-full cursor-crosshair select-none bg-white"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishDrawing}
            onPointerCancel={finishDrawing}
            onLostPointerCapture={finishDrawing}
            onPointerLeave={handlePointerLeave}
          />
          {!hasSignature && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4 text-center">
              <span className="text-xs sm:text-sm text-slate-400 select-none">{hint}</span>
            </div>
          )}
        </div>
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span>
            {hasSignature
              ? 'Đã ghi nhận chữ ký tay.'
              : 'Ký rõ nét (kéo dài nét ký để hệ thống nhận diện).'}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs gap-1"
            disabled={disabled || !hasSignature}
            onClick={clear}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Xoá ký lại
          </Button>
        </div>
      </div>
    );
  },
);
