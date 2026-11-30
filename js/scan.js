// Continuous camera barcode scanning. Uses the native BarcodeDetector when the
// browser has one, otherwise the bundled ZXing WebAssembly polyfill (iPhone Safari).

import { sleep } from './util.js';

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];
let detectorPromise;

async function makeDetector() {
  if ('BarcodeDetector' in window) {
    try {
      const supported = await window.BarcodeDetector.getSupportedFormats();
      const formats = FORMATS.filter((f) => supported.includes(f));
      if (formats.length) return new window.BarcodeDetector({ formats });
    } catch {}
  }
  const P = window.BarcodeDetectionAPI;
  if (!P) throw new Error('Barcode reader did not load.');
  P.setZXingModuleOverrides({
    locateFile: (path, prefix) => (path.endsWith('.wasm') ? new URL('vendor/' + path, document.baseURI).href : prefix + path),
  });
  return new P.BarcodeDetector({ formats: FORMATS });
}

export const getDetector = () => (detectorPromise ||= makeDetector());

export class Scanner {
  constructor(video, onCode) {
    this.video = video;
    this.onCode = onCode;
    this.running = false;
    this.last = '';
    this.lastSeen = 0;
  }

  async start() {
    if (this.running) return;
    const detector = await getDetector();
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    });
    const v = this.video;
    v.setAttribute('playsinline', '');
    v.muted = true;
    v.srcObject = this.stream;
    await v.play().catch(() => {});
    this.detector = detector;
    this.running = true;
    this.loop();
  }

  stop() {
    this.running = false;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }

  async loop() {
    while (this.running) {
      const t0 = performance.now();
      try {
        if (this.video.readyState >= 2) {
          const codes = await this.detector.detect(this.video);
          for (const c of codes) this.handle(c.rawValue);
        }
      } catch {}
      await sleep(Math.max(40, 140 - (performance.now() - t0)));
    }
  }

  // Ignore the same code while it stays in view; a gap of 2.5s lets the same
  // barcode count again (a second copy of a record).
  handle(raw) {
    const code = String(raw || '').trim();
    if (!/^\d{8,14}$/.test(code)) return;
    const now = Date.now();
    if (code === this.last && now - this.lastSeen < 2500) {
      this.lastSeen = now;
      return;
    }
    this.last = code;
    this.lastSeen = now;
    this.onCode(code);
  }
}
