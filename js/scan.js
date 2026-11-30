// Continuous camera barcode scanning. Tries the browser's own BarcodeDetector,
// and falls back to the bundled ZXing WebAssembly reader if it is missing or fails.
// Frames are copied to a canvas first, which every reader accepts.

import { sleep } from './util.js';

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];
let zxingPromise;

function zxingDetector() {
  zxingPromise ||= (async () => {
    const P = window.BarcodeDetectionAPI;
    if (!P) throw new Error('Barcode reader file did not load');
    const overrides = {
      locateFile: (path, prefix) => (path.endsWith('.wasm') ? new URL('vendor/' + path, document.baseURI).href : prefix + path),
    };
    await P.prepareZXingModule({ overrides, fireImmediately: true });
    return { engine: 'ZXing', det: new P.BarcodeDetector({ formats: FORMATS }) };
  })();
  zxingPromise.catch(() => { zxingPromise = null; });
  return zxingPromise;
}

async function nativeDetector() {
  if (!('BarcodeDetector' in window)) return null;
  try {
    const supported = await window.BarcodeDetector.getSupportedFormats();
    const formats = FORMATS.filter((f) => supported.includes(f));
    if (!formats.length) return null;
    const det = new window.BarcodeDetector({ formats });
    const probe = document.createElement('canvas');
    probe.width = probe.height = 16;
    await det.detect(probe);
    return { engine: 'native', det };
  } catch {
    return null;
  }
}

export const getDetector = () => zxingDetector();

export class Scanner {
  constructor(video, onCode, onStatus = () => {}) {
    this.video = video;
    this.onCode = onCode;
    this.onStatus = onStatus;
    this.running = false;
    this.last = '';
    this.lastSeen = 0;
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.status = { engine: '', frames: 0, error: '' };
  }

  setStatus(patch) {
    Object.assign(this.status, patch);
    this.onStatus(this.status);
  }

  async start() {
    if (this.running) return;
    this.setStatus({ engine: 'starting', frames: 0, error: '' });
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
    });
    const v = this.video;
    v.setAttribute('playsinline', '');
    v.setAttribute('muted', '');
    v.muted = true;
    v.srcObject = this.stream;
    await v.play().catch(() => {});
    try {
      this.reader = (await nativeDetector()) || (await zxingDetector());
    } catch (e) {
      this.stop();
      this.setStatus({ engine: 'none', error: 'Barcode reader failed to load: ' + (e?.message || e) });
      throw e;
    }
    this.fails = 0;
    this.running = true;
    this.setStatus({ engine: this.reader.engine });
    this.loop();
  }

  stop() {
    this.running = false;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }

  // Copy the middle of the frame (where the guide box is) to a canvas no wider than 1280px.
  grab() {
    const v = this.video;
    const vw = v.videoWidth, vh = v.videoHeight;
    if (!vw || !vh) return null;
    const sw = vw, sh = Math.round(vh * 0.7), sy = Math.round((vh - sh) / 2);
    const scale = Math.min(1, 1280 / sw);
    const w = Math.round(sw * scale), h = Math.round(sh * scale);
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
    this.ctx.drawImage(v, 0, sy, sw, sh, 0, 0, w, h);
    return this.canvas;
  }

  async loop() {
    while (this.running) {
      const t0 = performance.now();
      try {
        const frame = this.video.readyState >= 2 ? this.grab() : null;
        if (frame) {
          const codes = await this.reader.det.detect(frame);
          this.fails = 0;
          this.status.frames++;
          if (this.status.frames % 10 === 0 || codes.length) this.setStatus({ error: '' });
          for (const c of codes) this.handle(c.rawValue);
        }
      } catch (e) {
        this.fails++;
        this.setStatus({ error: String(e?.message || e) });
        if (this.reader.engine === 'native' && this.fails >= 5) {
          try {
            this.reader = await zxingDetector();
            this.fails = 0;
            this.setStatus({ engine: this.reader.engine, error: '' });
          } catch (err) {
            this.setStatus({ error: 'Barcode reader failed to load: ' + (err?.message || err) });
          }
        }
      }
      await sleep(Math.max(30, 120 - (performance.now() - t0)));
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
