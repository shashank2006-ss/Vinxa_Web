import { createWorker } from "tesseract.js";

/**
 * Clean raw OCR text extracted from a meeting tile nameplate.
 * Rejects short/noisy strings instead of fabricating participant names.
 */
export function cleanParticipantName(rawText) {
  if (!rawText || typeof rawText !== "string") return null;

  const lines = rawText
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/[|_~`^=+*<>[\]{}\\]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
    )
    .filter((l) => l.length >= 2);

  if (lines.length === 0) return null;

  // Prefer the longest alphabetic-looking line
  let best = lines.sort((a, b) => b.length - a.length)[0];
  best = best.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9).]+$/g, "").trim();

  // Require at least 2 letters and avoid pure numeric/time/garbage strings
  const letterCount = (best.match(/[A-Za-z]/g) || []).length;
  if (letterCount < 2 || best.length > 48) {
    return null;
  }
  return best;
}

/**
 * Preprocess a cropped video nameplate ROI (usually white text on dark translucent pill)
 * into high-contrast black-on-white 2x upscaled pixels for fast, accurate Tesseract OCR.
 */
function preprocessNameplateCanvas(videoEl, box) {
  const vw = videoEl.videoWidth || 1280;
  const vh = videoEl.videoHeight || 720;

  const sx = Math.max(0, Math.floor(box.x * vw));
  const sy = Math.max(0, Math.floor(box.y * vh));
  const sw = Math.max(24, Math.min(vw - sx, Math.floor(box.w * vw)));
  const sh = Math.max(16, Math.min(vh - sy, Math.floor(box.h * vh)));

  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = sw * scale;
  canvas.height = sh * scale;

  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(videoEl, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);

  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;

  // Invert & boost contrast when background is dark (typical Zoom/Meet/Teams nameplate)
  let avgLuma = 0;
  for (let i = 0; i < d.length; i += 16) {
    avgLuma += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
  }
  avgLuma /= Math.max(1, d.length / 16);
  const darkBg = avgLuma < 140;

  for (let i = 0; i < d.length; i += 4) {
    const luma = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    let val = darkBg ? 255 - luma : luma;
    // Contrast stretch
    val = val < 135 ? Math.max(0, val * 0.45) : Math.min(255, 255 - (255 - val) * 0.3);
    d[i] = val;
    d[i + 1] = val;
    d[i + 2] = val;
    d[i + 3] = 255;
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

export class ParticipantOcrService {
  constructor() {
    this.worker = null;
    this.initPromise = null;
    this.busy = false;
  }

  async ensureWorker() {
    if (this.worker) return this.worker;
    if (!this.initPromise) {
      this.initPromise = (async () => {
        const w = await createWorker("eng", 1, {
          logger: () => {},
        });
        await w.setParameters({
          tessedit_pageseg_mode: "7", // Single text line
        });
        this.worker = w;
        return w;
      })();
    }
    return this.initPromise;
  }

  async recognizeNameplate(videoEl, nameplateBox) {
    if (this.busy || !videoEl || videoEl.readyState < 2) {
      return null;
    }
    this.busy = true;
    try {
      const worker = await this.ensureWorker();
      const canvas = preprocessNameplateCanvas(videoEl, nameplateBox);
      const { data } = await worker.recognize(canvas);
      const confidence = Math.max(0, Math.min(1, (data?.confidence || 0) / 100));
      const cleaned = cleanParticipantName(data?.text || "");
      if (!cleaned || confidence < 0.45) {
        return { name: null, confidence };
      }
      return { name: cleaned, confidence };
    } catch {
      return null;
    } finally {
      this.busy = false;
    }
  }

  async terminate() {
    if (this.worker) {
      try {
        await this.worker.terminate();
      } catch {
        // Ignore termination errors
      }
      this.worker = null;
    }
    this.initPromise = null;
    this.busy = false;
  }
}
