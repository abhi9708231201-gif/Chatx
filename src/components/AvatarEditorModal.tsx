import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, Check, Loader2, RotateCcw, SwitchCamera, Upload, X, ZoomIn, ZoomOut } from 'lucide-react';

export const ALLOWED_AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_RAW_AVATAR_BYTES = 10 * 1024 * 1024; // 10 MB pre-crop limit

interface AvatarEditorModalProps {
  initialMode: 'gallery' | 'camera';
  initialImageSrc?: string | null;
  onClose: () => void;
  onSaveCropped: (blob: Blob, mimeType: string) => Promise<void>;
}

export function AvatarEditorModal({
  initialMode,
  initialImageSrc = null,
  onClose,
  onSaveCropped,
}: AvatarEditorModalProps) {
  const [step, setStep] = useState<'camera' | 'crop'>(initialImageSrc ? 'crop' : initialMode === 'camera' ? 'camera' : 'crop');
  const [imageSrc, setImageSrc] = useState<string | null>(initialImageSrc);
  const [imgSize, setImgSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Camera state
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraLoading, setCameraLoading] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const captureInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  // Crop viewport drag tracking
  const cropBoxRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  const stopCameraStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraReady(false);
  }, []);

  useEffect(() => {
    if (step !== 'camera') {
      stopCameraStream();
      return;
    }

    let cancelled = false;
    setError(null);
    setCameraLoading(true);
    setCameraReady(false);

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraLoading(false);
      setError('Live camera preview is unavailable here. Use the device camera button below.');
      return;
    }

    navigator.mediaDevices
      .getUserMedia({
        video: { facingMode, width: { ideal: 1080 }, height: { ideal: 1080 } },
        audio: false,
      })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
        setCameraReady(true);
      })
      .catch(() => {
        if (!cancelled) {
          setError('Camera permission denied or no camera found. You can choose a photo from your gallery instead.');
        }
      })
      .finally(() => {
        if (!cancelled) setCameraLoading(false);
      });

    return () => {
      cancelled = true;
      stopCameraStream();
    };
  }, [step, facingMode, stopCameraStream]);

  // Revoke object URLs created inside modal on unmount
  const createdUrlsRef = useRef<string[]>([]);
  useEffect(() => {
    return () => {
      stopCameraStream();
      createdUrlsRef.current.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [stopCameraStream]);

  const loadFileIntoCropper = (file: File) => {
    setError(null);
    if (!ALLOWED_AVATAR_TYPES.includes(file.type)) {
      setError('Unsupported format. Please select a JPG, PNG, or WebP image.');
      return;
    }
    if (file.size === 0 || file.size > MAX_RAW_AVATAR_BYTES) {
      setError('Image is too large. Please pick a photo under 10 MB.');
      return;
    }
    const url = URL.createObjectURL(file);
    createdUrlsRef.current.push(url);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setImageSrc(url);
    setStep('crop');
  };

  const handleCaptureFrame = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    if (facingMode === 'user') {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setError('Could not capture photo from camera.');
          return;
        }
        const url = URL.createObjectURL(blob);
        createdUrlsRef.current.push(url);
        stopCameraStream();
        setZoom(1);
        setOffset({ x: 0, y: 0 });
        setImageSrc(url);
        setStep('crop');
      },
      'image/jpeg',
      0.92
    );
  };

  // Compute rendered image dimensions inside the square crop box so it covers the box at zoom = 1
  const getCoverScale = useCallback(
    (boxSize: number) => {
      if (!imgSize.w || !imgSize.h) return 1;
      const baseScale = Math.max(boxSize / imgSize.w, boxSize / imgSize.h);
      return baseScale * zoom;
    },
    [imgSize.w, imgSize.h, zoom]
  );

  const clampOffset = useCallback(
    (nextX: number, nextY: number, targetZoom = zoom) => {
      const boxSize = cropBoxRef.current?.clientWidth || 280;
      if (!imgSize.w || !imgSize.h) return { x: 0, y: 0 };
      const scale = Math.max(boxSize / imgSize.w, boxSize / imgSize.h) * targetZoom;
      const renderedW = imgSize.w * scale;
      const renderedH = imgSize.h * scale;
      const maxX = Math.max(0, (renderedW - boxSize) / 2);
      const maxY = Math.max(0, (renderedH - boxSize) / 2);
      return {
        x: Math.max(-maxX, Math.min(maxX, nextX)),
        y: Math.max(-maxY, Math.min(maxY, nextY)),
      };
    },
    [imgSize.w, imgSize.h, zoom]
  );

  const handleZoomChange = (nextZoom: number) => {
    const clampedZoom = Math.max(1, Math.min(3, nextZoom));
    setZoom(clampedZoom);
    setOffset((prev) => clampOffset(prev.x, prev.y, clampedZoom));
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!imageSrc) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: offset.x,
      origY: offset.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active) return;
    const dx = e.clientX - dragStateRef.current.startX;
    const dy = e.clientY - dragStateRef.current.startY;
    setOffset(clampOffset(dragStateRef.current.origX + dx, dragStateRef.current.origY + dy));
  };

  const handlePointerUp = () => {
    dragStateRef.current.active = false;
  };

  const handleSave = async () => {
    if (!imageSrc || !imgSize.w || !imgSize.h || saving) return;
    setSaving(true);
    setError(null);
    try {
      const boxSize = cropBoxRef.current?.clientWidth || 280;
      const outputSize = 512;
      const ratio = outputSize / boxSize;
      const scale = getCoverScale(boxSize);

      const img = new Image();
      img.crossOrigin = 'anonymous';
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Unable to process selected image.'));
        img.src = imageSrc;
      });

      const canvas = document.createElement('canvas');
      canvas.width = outputSize;
      canvas.height = outputSize;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable.');

      const drawW = imgSize.w * scale * ratio;
      const drawH = imgSize.h * scale * ratio;
      const drawX = (outputSize - drawW) / 2 + offset.x * ratio;
      const drawY = (outputSize - drawH) / 2 + offset.y * ratio;

      ctx.fillStyle = '#07070A';
      ctx.fillRect(0, 0, outputSize, outputSize);
      ctx.drawImage(img, drawX, drawY, drawW, drawH);

      const exportMime = 'image/webp';
      let blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, exportMime, 0.9));
      let finalMime = exportMime;
      if (!blob || blob.type !== 'image/webp') {
        finalMime = 'image/jpeg';
        blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, finalMime, 0.9));
      }
      if (!blob) throw new Error('Could not export cropped photo.');

      await onSaveCropped(blob, finalMime);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save profile photo.');
    } finally {
      setSaving(false);
    }
  };

  const boxSizeForRender = cropBoxRef.current?.clientWidth || 280;
  const coverScale = getCoverScale(boxSizeForRender);

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-[#101016] border border-white/10 p-5 sm:p-6 space-y-5 max-h-[92dvh] overflow-y-auto">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-bold text-white">
            {step === 'camera' ? 'Take Profile Photo' : 'Adjust Profile Picture'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close photo editor"
            className="min-w-[40px] min-h-[40px] rounded-xl bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-zinc-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#07070A] border border-white/[0.06]">
          <button
            type="button"
            onClick={() => galleryInputRef.current?.click()}
            className={`min-h-[40px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              step === 'crop' ? 'bg-violet-600 text-white' : 'text-zinc-300 hover:text-white'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            Choose from Gallery
          </button>
          <button
            type="button"
            onClick={() => setStep('camera')}
            className={`min-h-[40px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
              step === 'camera' ? 'bg-violet-600 text-white' : 'text-zinc-300 hover:text-white'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            Use Camera
          </button>
        </div>

        <input
          ref={galleryInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) loadFileIntoCropper(f);
          }}
          className="hidden"
        />
        <input
          ref={captureInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          capture="user"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) loadFileIntoCropper(f);
          }}
          className="hidden"
        />

        {error && (
          <div className="rounded-xl bg-red-500/15 border border-red-500/30 px-3.5 py-2.5 text-xs text-red-200">
            {error}
          </div>
        )}

        {step === 'camera' ? (
          <div className="space-y-4">
            <div className="relative mx-auto w-[280px] h-[280px] sm:w-[320px] sm:h-[320px] rounded-3xl overflow-hidden bg-[#07070A] border border-white/10 flex items-center justify-center">
              <video
                ref={videoRef}
                playsInline
                muted
                className={`w-full h-full object-cover ${facingMode === 'user' ? '-scale-x-100' : ''}`}
              />
              {cameraLoading && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#07070A]/80 text-xs text-zinc-300">
                  <Loader2 className="w-6 h-6 animate-spin text-violet-400" />
                  <span>Starting camera…</span>
                </div>
              )}
              {!cameraLoading && !cameraReady && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-5 text-center">
                  <Camera className="w-8 h-8 text-zinc-500" />
                  <button
                    type="button"
                    onClick={() => captureInputRef.current?.click()}
                    className="h-10 px-4 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white"
                  >
                    Open Device Camera
                  </button>
                </div>
              )}
            </div>

            {cameraReady && (
              <div className="flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => setFacingMode((m) => (m === 'user' ? 'environment' : 'user'))}
                  aria-label="Switch camera"
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 flex items-center justify-center"
                >
                  <SwitchCamera className="w-5 h-5" />
                </button>
                <button
                  type="button"
                  onClick={handleCaptureFrame}
                  className="h-12 px-6 rounded-2xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold flex items-center gap-2"
                >
                  <Camera className="w-4 h-4" />
                  Take Picture
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {imageSrc ? (
              <>
                {/* Interactive Crop Viewport */}
                <div
                  ref={cropBoxRef}
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={handlePointerUp}
                  className="relative mx-auto w-[280px] h-[280px] sm:w-[320px] sm:h-[320px] rounded-3xl overflow-hidden bg-[#07070A] border border-violet-500/40 cursor-grab active:cursor-grabbing touch-none select-none"
                >
                  <img
                    src={imageSrc}
                    alt="Crop preview"
                    draggable={false}
                    onLoad={(e) => {
                      setImgSize({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight });
                    }}
                    style={{
                      width: imgSize.w ? `${imgSize.w * coverScale}px` : '100%',
                      height: imgSize.h ? `${imgSize.h * coverScale}px` : '100%',
                      maxWidth: 'none',
                      position: 'absolute',
                      left: '50%',
                      top: '50%',
                      transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))`,
                    }}
                  />
                  {/* Subtle avatar frame guide */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-3 rounded-2xl border border-white/30 shadow-[0_0_0_9999px_rgba(7,7,10,0.45)]"
                  />
                </div>

                <p className="text-[11px] text-center text-zinc-400">Drag to reposition · Pinch or slide to zoom</p>

                {/* Zoom & Reset Controls */}
                <div className="flex items-center gap-3 px-1">
                  <button
                    type="button"
                    onClick={() => handleZoomChange(zoom - 0.15)}
                    aria-label="Zoom out"
                    className="min-w-[40px] min-h-[40px] rounded-xl bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-zinc-300"
                  >
                    <ZoomOut className="w-4 h-4" />
                  </button>
                  <input
                    type="range"
                    min={1}
                    max={3}
                    step={0.05}
                    value={zoom}
                    onChange={(e) => handleZoomChange(Number(e.target.value))}
                    aria-label="Zoom level"
                    className="flex-1 accent-violet-500 h-2 bg-white/10 rounded-lg cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={() => handleZoomChange(zoom + 0.15)}
                    aria-label="Zoom in"
                    className="min-w-[40px] min-h-[40px] rounded-xl bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-zinc-300"
                  >
                    <ZoomIn className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setZoom(1);
                      setOffset({ x: 0, y: 0 });
                    }}
                    aria-label="Reset crop"
                    className="min-w-[40px] min-h-[40px] rounded-xl bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-zinc-300"
                  >
                    <RotateCcw className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={onClose}
                    disabled={saving}
                    className="flex-1 h-11 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] text-sm font-medium text-zinc-200"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleSave}
                    disabled={saving}
                    className="flex-1 h-11 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2"
                  >
                    {saving ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Saving…
                      </>
                    ) : (
                      <>
                        <Check className="w-4 h-4" />
                        Save Photo
                      </>
                    )}
                  </button>
                </div>
              </>
            ) : (
              <div className="rounded-2xl bg-[#07070A] border border-dashed border-white/15 p-8 text-center space-y-3">
                <Upload className="w-7 h-7 text-violet-400 mx-auto" />
                <div className="text-sm font-semibold text-white">Select a JPG, PNG, or WebP photo</div>
                <p className="text-xs text-zinc-400">Up to 10 MB. You can crop, zoom, and adjust before saving.</p>
                <button
                  type="button"
                  onClick={() => galleryInputRef.current?.click()}
                  className="h-10 px-4 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white"
                >
                  Browse Device Gallery
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
