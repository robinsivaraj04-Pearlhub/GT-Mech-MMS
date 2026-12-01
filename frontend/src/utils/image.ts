// Shrinks a photo before it is saved (photos are stored inside the database record):
// max side `maxPx`, JPEG quality `q`. Keeps the original if it is not an image or the result is not smaller.
export function shrinkImageDataUrl(dataUrl: string, maxPx = 480, q = 0.82): Promise<string> {
  return new Promise(resolve => {
    if (!/^data:image\/(png|jpe?g|webp|gif|bmp|heic|heif)/i.test(dataUrl || '')) return resolve(dataUrl);
    const img = new Image();
    img.onload = () => {
      try {
        const k = Math.min(1, maxPx / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        const ctx = c.getContext('2d'); if (!ctx) return resolve(dataUrl);
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(img, 0, 0, w, h);
        const out = c.toDataURL('image/jpeg', q);
        resolve(out.length < dataUrl.length ? out : dataUrl);
      } catch { resolve(dataUrl); }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}
/** size of a base64 data URL in bytes (approx.) */
export const dataUrlBytes = (s?: string) => (s ? Math.round(s.length * 0.75) : 0);
