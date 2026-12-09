export const MAX_VIDEO_BYTES = 500 * 1024 * 1024; // 500 MB (450 MB+ HD video support)
export const MAX_IMAGE_DIMENSION = 1600;
export const IMAGE_JPEG_QUALITY = 0.82;

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function isVideoFile(file: File): boolean {
  if (file.type.startsWith('video/')) return true;
  return /\.(mp4|mov|webm|m4v|3gp)$/i.test(file.name);
}

export function isImageFile(file: File): boolean {
  if (file.type.startsWith('image/')) return true;
  return /\.(jpe?g|png|webp|gif|avif|heic)$/i.test(file.name);
}

/**
 * Compresses an image file on the client (max 1600px on longest side, ~82% JPEG quality)
 * for fast mobile 5G/Wi-Fi uploads. Falls back to the original file if canvas decode fails.
 */
export async function compressImageFile(file: File): Promise<File> {
  if (!isImageFile(file)) return file;

  try {
    let bitmap: ImageBitmap | null = null;
    let width = 0;
    let height = 0;

    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(file);
      width = bitmap.width;
      height = bitmap.height;
    } else {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const el = new Image();
        el.onload = () => {
          URL.revokeObjectURL(url);
          resolve(el);
        };
        el.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error('Image load failed'));
        };
        el.src = url;
      });
      width = img.naturalWidth;
      height = img.naturalHeight;
      const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(width, height));
      const targetW = Math.max(1, Math.round(width * scale));
      const targetH = Math.max(1, Math.round(height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return file;
      ctx.drawImage(img, 0, 0, targetW, targetH);
      const blob = await new Promise<Blob | null>((res) =>
        canvas.toBlob(res, 'image/jpeg', IMAGE_JPEG_QUALITY)
      );
      if (!blob || blob.size >= file.size) return file;
      const outName = file.name.replace(/\.[^.]+$/, '') + '.jpg';
      return new File([blob], outName, { type: 'image/jpeg' });
    }

    const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(width, height));
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return file;
    }
    ctx.drawImage(bitmap, 0, 0, targetW, targetH);
    bitmap.close();

    const blob = await new Promise<Blob | null>((res) =>
      canvas.toBlob(res, 'image/jpeg', IMAGE_JPEG_QUALITY)
    );
    if (!blob || blob.size >= file.size) return file;
    const outName = file.name.replace(/\.[^.]+$/, '') + '.jpg';
    return new File([blob], outName, { type: 'image/jpeg' });
  } catch {
    return file;
  }
}
