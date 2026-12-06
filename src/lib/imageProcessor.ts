export const SUPPORTED_PHOTO_MIMES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_HD_PHOTO_BYTES = 25 * 1024 * 1024; // 25 MB
export const MAX_STANDARD_PHOTO_BYTES = 12 * 1024 * 1024; // 12 MB
const STANDARD_MAX_DIMENSION = 1600;
const STANDARD_QUALITY_LEVEL = 0.82;

export interface InspectedPhoto {
  file: File;
  fileName: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
  previewUrl: string;
}

export interface PreparedStandardPhoto {
  blob: Blob;
  fileName: string;
  mimeType: string;
  width: number;
  height: number;
  sizeBytes: number;
  wasCompressed: boolean;
}

export function resolveSupportedPhotoMime(file: File): string | null {
  const rawType = (file.type || '').split(';')[0].trim().toLowerCase();
  if (rawType === 'image/jpg') return 'image/jpeg';
  if ((SUPPORTED_PHOTO_MIMES as readonly string[]).includes(rawType)) {
    return rawType;
  }
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) return 'image/jpeg';
  if (lowerName.endsWith('.png')) return 'image/png';
  if (lowerName.endsWith('.webp')) return 'image/webp';
  return null;
}

export function isSupportedPhotoFile(file: File): boolean {
  return resolveSupportedPhotoMime(file) !== null;
}

export function formatPhotoFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatPhotoFormatLabel(mimeType?: string | null): string {
  if (!mimeType) return 'IMAGE';
  const base = mimeType.split(';')[0].trim().toLowerCase();
  if (base === 'image/jpeg' || base === 'image/jpg') return 'JPG';
  if (base === 'image/png') return 'PNG';
  if (base === 'image/webp') return 'WebP';
  if (base === 'image/gif') return 'GIF';
  return base.replace('image/', '').toUpperCase();
}

async function readImageDimensions(file: File, objectUrl: string): Promise<{ width: number; height: number }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      const dims = { width: bitmap.width, height: bitmap.height };
      bitmap.close();
      return dims;
    } catch {
      // Fall through to HTMLImageElement decoding
    }
  }

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => reject(new Error('Unable to read image. The file may be corrupted or unsupported.'));
    img.src = objectUrl;
  });
}

export async function inspectPhotoFile(file: File): Promise<InspectedPhoto> {
  const mimeType = resolveSupportedPhotoMime(file);
  if (!mimeType) {
    throw new Error('Only JPG, PNG, and WebP photos are supported for HD & Standard photo sharing.');
  }
  if (file.size === 0) {
    throw new Error('The selected photo file is empty.');
  }
  if (file.size > MAX_HD_PHOTO_BYTES) {
    throw new Error(`Photo is ${formatPhotoFileSize(file.size)}. Maximum allowed size is 25 MB.`);
  }

  const previewUrl = URL.createObjectURL(file);
  try {
    const { width, height } = await readImageDimensions(file, previewUrl);
    if (width <= 0 || height <= 0) {
      throw new Error('Could not determine photo dimensions.');
    }
    return {
      file,
      fileName: file.name || 'photo.jpg',
      mimeType,
      width,
      height,
      sizeBytes: file.size,
      previewUrl,
    };
  } catch (err) {
    URL.revokeObjectURL(previewUrl);
    throw err;
  }
}

function replaceExtForMime(fileName: string, mimeType: string): string {
  const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
  const dotIdx = fileName.lastIndexOf('.');
  const base = dotIdx > 0 ? fileName.slice(0, dotIdx) : fileName;
  return `${base}.${ext}`;
}

export async function optimizePhotoForStandard(inspected: InspectedPhoto): Promise<PreparedStandardPhoto> {
  const { file, fileName, mimeType, width: origW, height: origH, previewUrl } = inspected;
  const longestSide = Math.max(origW, origH);
  const scale = longestSide > STANDARD_MAX_DIMENSION ? STANDARD_MAX_DIMENSION / longestSide : 1;
  const targetW = Math.max(1, Math.round(origW * scale));
  const targetH = Math.max(1, Math.round(origH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Image optimizer is unavailable in this browser.');
  }

  let drew = false;
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, targetW, targetH);
      bitmap.close();
      drew = true;
    } catch {
      // Fallback to HTMLImageElement
    }
  }

  if (!drew) {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode photo for optimization.'));
      el.src = previewUrl;
    });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, targetW, targetH);
  }

  // Prefer WebP for high visual clarity at smaller size (and alpha preservation); fallback to JPEG
  const encodeBlob = (type: string, quality: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), type, quality));

  let outputMime = 'image/webp';
  let encoded = await encodeBlob('image/webp', STANDARD_QUALITY_LEVEL);
  if (!encoded || (encoded.type && encoded.type !== 'image/webp')) {
    outputMime = 'image/jpeg';
    encoded = await encodeBlob('image/jpeg', STANDARD_QUALITY_LEVEL);
  }

  if (!encoded) {
    throw new Error('Unable to compress photo for Standard quality.');
  }

  // Never send a "standard" re-encode that is larger than the original file if already within limit
  if (encoded.size >= file.size && file.size <= MAX_STANDARD_PHOTO_BYTES) {
    return {
      blob: file,
      fileName,
      mimeType,
      width: origW,
      height: origH,
      sizeBytes: file.size,
      wasCompressed: false,
    };
  }

  if (encoded.size > MAX_STANDARD_PHOTO_BYTES) {
    // Second pass with slightly stronger compression so large high-res files stay well below 12 MB
    const secondPass = await encodeBlob(outputMime, 0.7);
    if (secondPass && secondPass.size <= MAX_STANDARD_PHOTO_BYTES) {
      encoded = secondPass;
    } else {
      throw new Error('Optimized photo still exceeds the 12 MB Standard limit.');
    }
  }

  return {
    blob: encoded,
    fileName: replaceExtForMime(fileName, outputMime),
    mimeType: outputMime,
    width: targetW,
    height: targetH,
    sizeBytes: encoded.size,
    wasCompressed: true,
  };
}
