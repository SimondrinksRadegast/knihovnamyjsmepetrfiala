/**
 * Utility for recognizing, extracting and validating printed ISBN text without barcodes.
 * Supports both ISBN-10 and ISBN-13 with standard checksum algorithms,
 * hyphenated or raw numbers, and OCR via Shape Detection API (TextDetector)
 * or Tesseract.js fallback.
 */

import { createWorker, type Worker } from 'tesseract.js';
import workerPath from 'tesseract.js/dist/worker.min.js?url';
import corePath from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url';
import modelPath from '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url';
import { normalizeIsbn, isValidIsbn } from './isbn';

export interface IsbnRecognitionResult {
  rawText: string;
  detectedIsbn: string | null;
  isbnType: 'ISBN-10' | 'ISBN-13' | null;
  isValidChecksum: boolean;
  formattedIsbn: string | null;
  confidence?: number;
}

export function extractIsbnFromText(text: string): IsbnRecognitionResult {
  const empty: IsbnRecognitionResult = {
    rawText: text, detectedIsbn: null, isbnType: null, isValidChecksum: false, formattedIsbn: null,
  };
  const normalized = text.replace(/[‐‑‒–—−]/g, '-')
    .replace(/(\d)[oO](?=\d)/g, (_, digit) => digit + '0')
    .replace(/(\d)[lI](?=\d)/g, (_, digit) => digit + '1')
    .replace(/-\s*\n\s*(?=[\dXx])/g, '-')
    .replace(/\bISBN(?:\s*-\s*1[03])?\s*:?\s*/gi, '\n');
  // Keep complete runs of digits. Cutting a prefix off a longer number can create a false ISBN.
  const candidates = normalized.match(/\b\d(?:[ \t-]*\d)*(?:[ \t-]*[Xx])?\b/g) || [];
  let uncertain = empty;
  for (const candidate of candidates) {
    const isbn = normalizeIsbn(candidate);
    if (!/^97[89]\d{10}$|^\d{9}[\dX]$/.test(isbn)) continue;
    const result: IsbnRecognitionResult = {
      rawText: text, detectedIsbn: isbn, isbnType: isbn.length === 13 ? 'ISBN-13' : 'ISBN-10',
      formattedIsbn: candidate.trim().toUpperCase(), isValidChecksum: isValidIsbn(isbn),
    };
    if (result.isValidChecksum) return result;
    if (!uncertain.detectedIsbn) uncertain = result;
  }
  return uncertain;
}

let workerPromise: Promise<Worker> | undefined;

async function initializeWorker() {
  const langPath = new URL('.', new URL(modelPath, window.location.href)).href;
  const worker = await new Promise<Worker>((resolve, reject) => {
    createWorker('eng', 1, { workerPath, corePath, langPath, workerBlobURL: false, errorHandler: reject })
      .then(resolve, reject);
  });
  await worker.setParameters({ tessedit_char_whitelist: '0123456789- ISBNXx:' });
  return worker;
}

function getTesseractWorker() {
  workerPromise ??= initializeWorker().catch(error => {
    workerPromise = undefined;
    throw error;
  });
  return workerPromise;
}

/**
 * Pre-processes an image element or canvas for OCR:
 * - Converts to grayscale
 * - Boosts contrast and binarizes for clean text edges
 */
export function preprocessCanvasForOcr(
  source: HTMLCanvasElement | HTMLImageElement | HTMLVideoElement,
  cropRect?: { x: number; y: number; width: number; height: number }
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const sx = cropRect ? cropRect.x : 0;
  const sy = cropRect ? cropRect.y : 0;
  const sw = cropRect ? cropRect.width : (source instanceof HTMLVideoElement ? source.videoWidth : source.width);
  const sh = cropRect ? cropRect.height : (source instanceof HTMLVideoElement ? source.videoHeight : source.height);

  canvas.width = sw;
  canvas.height = sh;

  // Draw cropped / full source
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);

  // Apply Grayscale and Contrast Filter
  try {
    const imgData = ctx.getImageData(0, 0, sw, sh);
    const data = imgData.data;

    for (let i = 0; i < data.length; i += 4) {
      // Perceptual grayscale
      const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      // High contrast adjustment
      const factor = (259 * (128 + 255)) / (255 * (259 - 128));
      const contrasted = factor * (gray - 128) + 128;
      const finalVal = contrasted > 140 ? 255 : contrasted < 90 ? 0 : contrasted;

      data[i] = finalVal;
      data[i + 1] = finalVal;
      data[i + 2] = finalVal;
    }

    ctx.putImageData(imgData, 0, 0);
  } catch {
    // If CORS or tainted canvas, return unmodified canvas
  }

  return canvas;
}

/**
 * Recognizes text and extracts ISBN from an image, canvas or video frame.
 * Tries the modern native TextDetector API if available in browser,
 * otherwise utilizes the optimized Tesseract.js engine.
 */
export async function recognizeIsbnFromImage(
  imageSource: HTMLImageElement | HTMLCanvasElement | HTMLVideoElement | string,
  cropRect?: { x: number; y: number; width: number; height: number }
): Promise<IsbnRecognitionResult> {
  let recognizedText = '';
  let confidence: number | undefined;

  // 1. Try modern native browser Shape Detection API (TextDetector) if available
  if (typeof window !== 'undefined' && 'TextDetector' in window) {
    try {
      const TextDetectorClass = (window as any).TextDetector;
      const textDetector = new TextDetectorClass();

      let targetElement: any = imageSource;
      if (typeof imageSource === 'string') {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.src = imageSource;
        await new Promise((res, rej) => {
          img.onload = res;
          img.onerror = rej;
        });
        targetElement = img;
      }

      if (cropRect && (targetElement instanceof HTMLImageElement || targetElement instanceof HTMLVideoElement || targetElement instanceof HTMLCanvasElement)) {
        targetElement = preprocessCanvasForOcr(targetElement, cropRect);
      }

      const detectedBlocks = await textDetector.detect(targetElement);
      if (detectedBlocks && detectedBlocks.length > 0) {
        recognizedText = detectedBlocks.map((b: any) => b.rawValue).join('\n');
        const result = extractIsbnFromText(recognizedText);
        if (result.isValidChecksum) {
          return {
            ...result,
            confidence: 95,
          };
        }
      }
    } catch {
      // Native detector unavailable or failed, fallback to Tesseract.js
    }
  }

  // 2. Tesseract.js OCR Recognition
  try {
    const worker = await getTesseractWorker();

    let processedSource: any = imageSource;
    if (imageSource instanceof HTMLImageElement || imageSource instanceof HTMLVideoElement) {
      processedSource = preprocessCanvasForOcr(imageSource, cropRect);
    }

    const { data } = await worker.recognize(processedSource);
    recognizedText = data.text || '';
    confidence = data.confidence;
  } catch (err) {
    throw new Error('Nepodařilo se přečíst snímek.', { cause: err });
  }

  const extracted = extractIsbnFromText(recognizedText);
  return {
    ...extracted,
    confidence,
  };
}
