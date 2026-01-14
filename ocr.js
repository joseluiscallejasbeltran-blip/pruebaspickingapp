/* ocr.js - encapsulates tesseract worker and camera start/stop logic
   Updated: add robust error handling around worker init and guard OCR loop
   to prevent runtime failures (wasm memory issues) from breaking the app.
*/
import { createWorker } from "tesseract.js";
import { addLogEntry } from "./storage.js";

const OCR_INTERVAL_MS = 900;

let ocrWorker = null;
let ocrAvailable = false;
let ocrInterval = null;
let currentStream = null;
let videoElem = null;
let detectedCallback = null;
let statusCallback = null;
let overlayCallbacks = null;

export async function initOCR(){
  if(ocrWorker || ocrAvailable) return;
  try{
    ocrWorker = createWorker({ logger: m => {} });
    await ocrWorker.load();
    await ocrWorker.loadLanguage('spa');
    await ocrWorker.initialize('spa');
    await ocrWorker.setParameters({
      tessedit_char_whitelist: '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ: ',
      preserve_interword_spaces: '0'
    });
    ocrAvailable = true;
  }catch(err){
    // If worker fails (wasm memory errors, unsupported platform, etc.) we mark OCR unavailable
    console.error("initOCR failed:", err);
    ocrWorker = null;
    ocrAvailable = false;
    if(statusCallback) statusCallback("OCR no disponible en este dispositivo.");
  }
}

// provide DOM elements and callbacks to integrate with UI
export function configureScanner(opts){
  videoElem = opts.video;
  detectedCallback = opts.onDetected; // receives folio string
  statusCallback = opts.onStatus;    // receives status text
  overlayCallbacks = {
    resize: opts.resizeOverlay,
    clear: opts.clearOverlay,
    draw: opts.drawGuide
  };
}

export async function startScanner(selectedSurtidor){
  if(!videoElem) throw new Error("Scanner not configured");
  if(statusCallback) statusCallback("Iniciando cámara...");
  try{
    const devices = await navigator.mediaDevices.enumerateDevices();
    const hasCamera = devices.some(d=>d.kind==="videoinput");
    if(!hasCamera){
      if(statusCallback) statusCallback("No se detectó cámara en este dispositivo.");
      return;
    }
    // prefer rear camera with conservative resolution and a max 15 fps to save resources;
    // fall back to a generic video stream if the constrained request fails
    let stream = null;
    const preferredConstraints = {
      video: {
        facingMode: { ideal: "environment" }, // prefer rear camera when available
        width: { ideal: 1280, max: 1280 },    // moderate resolution cap
        height: { ideal: 720, max: 720 },
        frameRate: { max: 15 }                // limit to 15 fps
      },
      audio: false
    };
    try{
      stream = await navigator.mediaDevices.getUserMedia(preferredConstraints);
    }catch(err){
      // some browsers/devices may reject strict constraints; try a more permissive request
      try{
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, frameRate: { max: 15 } }, audio: false });
      }catch(e){
        // final fallback to any available camera
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
    }
    currentStream = stream;
    videoElem.srcObject = stream;
    await videoElem.play();
    overlayCallbacks.resize && overlayCallbacks.resize();

    // ensure OCR initialized; if not possible, inform user and skip OCR loop
    if(!ocrAvailable){
      try{
        await initOCR();
      }catch(e){
        // initOCR already handles errors; continue
      }
    }

    if(!ocrAvailable){
      if(statusCallback) statusCallback("Escaneo activo — OCR no disponible; use Guardar manual.");
      return;
    }

    if(statusCallback) statusCallback("Escaneando... mantén el número enfocado y estable.");

    ocrInterval = setInterval(async ()=>{
      if(!ocrAvailable) return;
      if(videoElem.readyState < 2) return;
      const vw = videoElem.videoWidth;
      const vh = videoElem.videoHeight;
      if(!vw || !vh) return;
      const cropW = Math.floor(vw * 0.7);
      const cropH = Math.floor(vh * 0.25);
      const sx = Math.max(0, Math.floor((vw - cropW)/2));
      const sy = Math.max(0, Math.floor((vh - cropH)/2));
      const tCanvas = document.createElement("canvas");
      tCanvas.width = cropW; tCanvas.height = cropH;
      const tCtx = tCanvas.getContext("2d");
      tCtx.drawImage(videoElem, sx, sy, cropW, cropH, 0, 0, cropW, cropH);
      const imgData = tCtx.getImageData(0,0,cropW,cropH);
      const data = imgData.data;
      for(let i=0;i<data.length;i+=4){
        const r = data[i], g = data[i+1], b = data[i+2];
        const gray = (r*0.3 + g*0.59 + b*0.11);
        const v = gray < 200 ? gray * 1.2 : gray;
        data[i]=data[i+1]=data[i+2]=v;
      }
      tCtx.putImageData(imgData,0,0);

      try{
        const res = await ocrWorker.recognize(tCanvas);
        const raw = (res && res.data && res.data.text) ? res.data.text : "";
        const match = raw.match(/folio:\s*([0-9]{4,10})/i);
        if(match && match[1]){
          const folio = match[1];
          detectedCallback && detectedCallback(folio);
        }
      }catch(e){
        // If runtime errors arise while recognizing, disable OCR to avoid repeated crashes
        console.error("OCR recognize error, disabling OCR:", e);
        ocrAvailable = false;
        try{ await stopScanner(); }catch(_){}
        if(statusCallback) statusCallback("Error en OCR; la funcionalidad ha sido desactivada.");
      }
    }, OCR_INTERVAL_MS);

  }catch(err){
    console.error(err);
    if(statusCallback) statusCallback("Error al activar la cámara: " + (err.message || err));
  }
}

export function stopScanner(){
  if(ocrInterval){ clearInterval(ocrInterval); ocrInterval = null; }
  if(currentStream){ currentStream.getTracks().forEach(t=>t.stop()); currentStream = null; }
  overlayCallbacks && overlayCallbacks.clear && overlayCallbacks.clear();
}

export function finalizeDetected(selectedSurtidor, folio){
  const saved = addLogEntry(selectedSurtidor, folio);
  return saved;
}