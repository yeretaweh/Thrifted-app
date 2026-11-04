const MAX_UPLOAD = 8 * 1024 * 1024;
const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

export type ImageResult = { ok: true; dataUrl: string } | { ok: false; error: string };

/**
 * Reads an uploaded photo, centre-crops it to the given aspect ratio and
 * re-encodes it as a compressed JPEG data URL suitable for local storage.
 */
export async function processImage(file: File, width: number, height: number, quality = 0.82): Promise<ImageResult> {
  if (!ACCEPTED.includes(file.type)) return { ok: false, error: 'Please choose a JPG, PNG, WebP or GIF image.' };
  if (file.size > MAX_UPLOAD) return { ok: false, error: 'That image is larger than 8MB. Please choose a smaller one.' };
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.max(width / bitmap.width, height / bitmap.height);
    const sw = width / scale;
    const sh = height / scale;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, (bitmap.width - sw) / 2, (bitmap.height - sh) / 2, sw, sh, 0, 0, width, height);
    bitmap.close();
    return { ok: true, dataUrl: canvas.toDataURL('image/jpeg', quality) };
  } catch {
    return { ok: false, error: 'We could not read that image. Please try another file.' };
  }
}
