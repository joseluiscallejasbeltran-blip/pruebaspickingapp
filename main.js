/* main.js - application entry point */
import { initUI, setSurtidorButtons } from "./ui.js";
import { initOCR } from "./ocr.js";
import { loadOperators } from "./storage.js";

document.addEventListener("DOMContentLoaded", async () => {
  // initialize OCR worker and UI wiring
  await initOCR();        // warm up tesseract worker (no camera start)
  initUI();               // wire UI and render initial state

  // provide operator/surtidor list to UI
  const operators = loadOperators();
  setSurtidorButtons(operators);
});