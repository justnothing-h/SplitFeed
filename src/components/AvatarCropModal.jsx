import React, { useState, useEffect, useRef } from 'react';
import { X, ZoomIn, ZoomOut, Check } from 'lucide-react';

const CROP_VIEWPORT = 256;

/**
 * Interactive Touch & Mouse Gallery Photo Cropper:
 * - Initiated directly when selecting an image from user's gallery.
 * - Lets user drag to position and zoom before exporting a crisp 256x256 circular crop.
 */
export function AvatarCropModal({ imageSrc, onCancel, onConfirm }) {
  const [naturalSize, setNaturalSize] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [exporting, setExporting] = useState(false);
  const dragRef = useRef({ active: false, startX: 0, startY: 0, origX: 0, origY: 0 });
  const imgRef = useRef(null);

  useEffect(() => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  }, [imageSrc]);

  if (!imageSrc) return null;

  const baseScale =
    naturalSize.width > 0 && naturalSize.height > 0
      ? Math.max(CROP_VIEWPORT / naturalSize.width, CROP_VIEWPORT / naturalSize.height)
      : 1;
  const effectiveScale = baseScale * zoom;
  const renderedW = naturalSize.width * effectiveScale;
  const renderedH = naturalSize.height * effectiveScale;
  const maxOffsetX = Math.max(0, (renderedW - CROP_VIEWPORT) / 2);
  const maxOffsetY = Math.max(0, (renderedH - CROP_VIEWPORT) / 2);

  const clampOffset = (nextX, nextY, nextZoom = zoom) => {
    const scale = baseScale * nextZoom;
    const rw = naturalSize.width * scale;
    const rh = naturalSize.height * scale;
    const mx = Math.max(0, (rw - CROP_VIEWPORT) / 2);
    const my = Math.max(0, (rh - CROP_VIEWPORT) / 2);
    return {
      x: Math.max(-mx, Math.min(mx, nextX)),
      y: Math.max(-my, Math.min(my, nextY)),
    };
  };

  const handlePointerDown = (e) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: offset.x,
      origY: offset.y,
    };
  };

  const handlePointerMove = (e) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setOffset(clampOffset(dragRef.current.origX + dx, dragRef.current.origY + dy));
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const handleZoomChange = (nextZoomVal) => {
    const clampedZoom = Math.max(1, Math.min(3, nextZoomVal));
    setZoom(clampedZoom);
    setOffset((prev) => clampOffset(prev.x, prev.y, clampedZoom));
  };

  const handleConfirm = async () => {
    if (!imgRef.current || naturalSize.width <= 0 || exporting) return;
    setExporting(true);
    try {
      const clamped = clampOffset(offset.x, offset.y, zoom);
      const imgLeft = (CROP_VIEWPORT - renderedW) / 2 + clamped.x;
      const imgTop = (CROP_VIEWPORT - renderedH) / 2 + clamped.y;

      const sx = Math.max(0, -imgLeft / effectiveScale);
      const sy = Math.max(0, -imgTop / effectiveScale);
      const sSize = CROP_VIEWPORT / effectiveScale;

      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 256;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(imgRef.current, sx, sy, sSize, sSize, 0, 0, 256, 256);

      const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
      const blob = await new Promise((resolve) => {
        canvas.toBlob((b) => resolve(b), 'image/webp', 0.85);
      });
      await onConfirm({ blob, dataUrl });
    } finally {
      setExporting(false);
    }
  };

  const clampedOffset = {
    x: Math.max(-maxOffsetX, Math.min(maxOffsetX, offset.x)),
    y: Math.max(-maxOffsetY, Math.min(maxOffsetY, offset.y)),
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90 p-4 backdrop-blur-sm">
      <div className="w-full max-w-sm rounded-[26px] border border-white/10 bg-[#0A0A0D] p-5 shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-3">
          <h3 className="font-display text-base font-bold text-white">Crop Photo</h3>
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
            aria-label="Cancel crop"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 flex flex-col items-center">
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            style={{ width: CROP_VIEWPORT, height: CROP_VIEWPORT }}
            className="relative touch-none select-none overflow-hidden rounded-2xl border border-white/15 bg-black cursor-grab active:cursor-grabbing"
          >
            <img
              ref={imgRef}
              src={imageSrc}
              alt="Crop preview"
              draggable={false}
              onLoad={(e) => {
                setNaturalSize({
                  width: e.currentTarget.naturalWidth,
                  height: e.currentTarget.naturalHeight,
                });
              }}
              style={{
                width: renderedW || CROP_VIEWPORT,
                height: renderedH || CROP_VIEWPORT,
                left: '50%',
                top: '50%',
                transform: `translate(calc(-50% + ${clampedOffset.x}px), calc(-50% + ${clampedOffset.y}px))`,
              }}
              className="pointer-events-none absolute max-w-none"
            />
            {/* Circular Crop Guide */}
            <div
              className="pointer-events-none absolute inset-0 rounded-full border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.58)]"
              aria-hidden="true"
            />
          </div>

          <p className="mt-2.5 text-xs text-zinc-400">Drag to position · Pinch/slide to zoom</p>

          <div className="mt-3 flex w-full items-center gap-3 px-2">
            <button
              type="button"
              onClick={() => handleZoomChange(zoom - 0.2)}
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
              aria-label="Zoom out"
            >
              <ZoomOut className="h-4 w-4" />
            </button>
            <input
              type="range"
              min="1"
              max="3"
              step="0.05"
              value={zoom}
              onChange={(e) => handleZoomChange(Number(e.target.value))}
              className="h-1.5 flex-1 accent-white"
              aria-label="Zoom level"
            />
            <button
              type="button"
              onClick={() => handleZoomChange(zoom + 0.2)}
              className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/10 hover:text-white"
              aria-label="Zoom in"
            >
              <ZoomIn className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="mt-5 flex items-center gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="flex-1 rounded-full border border-white/15 py-2.5 text-sm font-medium text-zinc-300 hover:bg-white/10"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={exporting || naturalSize.width === 0}
            onClick={handleConfirm}
            className="brutal-btn flex flex-1 items-center justify-center gap-1.5 rounded-full bg-white py-2.5 text-sm font-bold text-black disabled:opacity-50"
          >
            <Check className="h-4 w-4" />
            <span>{exporting ? 'Saving...' : 'Save Photo'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
