/* ui.js - DOM wiring, render logic and interaction handlers */
import { loadLog, saveLog, addLogEntry, loadOperators, clearLogFor, exportCSV,
         addMovement, loadMovements, clearMovementsFor, exportMovementsCSV } from "./storage.js";
import { configureScanner, startScanner, stopScanner, finalizeDetected, initOCR } from "./ocr.js";

const qs = sel => document.querySelector(sel);
const qsa = sel => Array.from(document.querySelectorAll(sel));

let selectedSurtidor = null;

export function initUI(){
  // wire navigation
  const screens = qsa(".screen");
  function showScreen(id){
    screens.forEach(s=>{
      const el = s;
      if(el.id===id){
        el.classList.add("active");
        el.setAttribute("aria-hidden","false");
      }else{
        el.classList.remove("active");
        el.setAttribute("aria-hidden","true");
      }
    });
    // when showing movements screen, render movements
    if(id === "screen-movimientos") renderMovements();
  }
  qsa(".module-btn").forEach(btn=>{
    btn.addEventListener("click", (e)=>{
      const target = e.currentTarget.dataset.screen;
      if(target === "screen-picking"){
        // Open the scanning screen and start the camera immediately
        showScreen("screen-scan");
        // startScanner may rely on selectedSurtidor; call it with current selection (may be null)
        try{
          startScanner(selectedSurtidor);
        }catch(err){
          console.error("startScanner failed:", err);
        }
      } else {
        showScreen(target);
      }
    });
  });
  qsa(".nav-back").forEach(b=>b.addEventListener("click",(e)=>{
    const target = e.currentTarget.dataset.screen;
    if(target) showScreen(target);
    else showScreen("screen-home");
  }));
  qsa("[data-screen]").forEach(b=>{
    b.addEventListener("click", (e)=>{
      const t = e.currentTarget.dataset.screen;
      if(t && t!=="screen-picking") showScreen(t);
    });
  });

  // picker will be populated by setSurtidorButtons
  // connect scan buttons
  qs("#btn-start-scan").addEventListener("click", ()=> showScreen("screen-scan"));
  qs("#btn-stop-scan").addEventListener("click", ()=>{
    stopScanner();
    showScreen("screen-picking-process");
  });

  // manual Guardar button: prompt for folio, validate and save to selected surtidor
  const btnManualSave = qs("#btn-manual-save");
  if(btnManualSave){
    btnManualSave.addEventListener("click", ()=>{
      const candidate = (prompt("Ingrese número de folio (4-10 dígitos):") || "").trim();
      const m = candidate.match(/^([0-9]{4,10})$/);
      if(!m){
        alert("Folio inválido. Debe tener entre 4 y 10 dígitos.");
        return;
      }
      const folio = m[1];
      const saved = finalizeDetected(selectedSurtidor, folio);
      if(!saved){
        alert(`El folio ${folio} ya fue registrado para el operador seleccionado.`);
        return;
      }
      addMovement(selectedSurtidor, folio, "Picking", "Registrado");
      renderLog();
      renderMovements();
      alert(`Guardado: ${folio} (Operador: ${selectedSurtidor || '—'})`);
    });
  }

  // OCR callbacks / configuration
  configureScanner({
    video: qs("#video"),
    onDetected: (folio) => {
      openAssignModal(folio);
    },
    onStatus: (txt) => qs("#scan-info").textContent = txt,
    resizeOverlay: () => resizeOverlay(),
    clearOverlay: () => clearOverlay(),
    drawGuide: () => drawGuide()
  });

  // Assign modal logic
  function openAssignModal(folio){
    const modal = qs("#assign-modal");
    const container = qs("#assign-buttons");
    const sub = qs("#assign-sub");
    container.innerHTML = "";
    sub.textContent = `Folio detectado: ${folio}. Selecciona operador:`;
    // populate operator buttons (use loadOperators imported from storage)
    const ops = loadOperators();
    ops.forEach(name=>{
      const b = document.createElement("button");
      b.textContent = name;
      b.addEventListener("click", async ()=>{
        // save to selected operator immediately
        const saved = finalizeDetected(name, folio);
        if(!saved){
          alert(`El folio ${folio} ya fue registrado para ${name}.`);
          return;
        }
        addMovement(name, folio, "Picking", "Asignado");
        renderLog();
        renderMovements();
        modal.style.display = "none";
        qs("#scan-info").textContent = `Guardado: ${folio} (Operador: ${name})`;
      });
      container.appendChild(b);
    });
    // also allow assigning to current selectedSurtidor quickly
    const quick = document.createElement("button");
    quick.textContent = selectedSurtidor ? `Asignar a ${selectedSurtidor}` : "Asignar al operador seleccionado";
    quick.style.gridColumn = "1 / -1";
    quick.addEventListener("click", ()=>{
      const target = selectedSurtidor;
      if(!target){
        alert("No hay operador seleccionado actualmente.");
        return;
      }
      const saved = finalizeDetected(target, folio);
      if(!saved){
        alert(`El folio ${folio} ya fue registrado para ${target}.`);
        return;
      }
      addMovement(target, folio, "Picking", "Asignado");
      renderLog();
      renderMovements();
      modal.style.display = "none";
      qs("#scan-info").textContent = `Guardado: ${folio} (Operador: ${target})`;
    });
    container.appendChild(quick);

    modal.style.display = "flex";
  }

  qs("#assign-cancel").addEventListener("click", ()=>{
    qs("#assign-modal").style.display = "none";
    qs("#scan-info").textContent = "Continuando escaneo...";
  });

  // observe screen attribute to start/stop scanner
  const screenScan = qs("#screen-scan");
  const observer2 = new MutationObserver((mutations)=>{
    mutations.forEach(m=>{
      if(m.target && m.target.id==="screen-scan"){
        const isActive = m.target.classList.contains("active");
        if(isActive) startScanner(selectedSurtidor);
        else stopScanner();
      }
    });
  });
  observer2.observe(screenScan, { attributes: true });

  // manual save
  qs("#btn-save-detected").addEventListener("click", ()=>{
    const candidate = (qs("#detected-number").textContent || "").trim();
    const m = candidate.match(/^([0-9]{4,10})$/);
    if(!m){
      alert("No hay un folio válido seleccionado (debe tener entre 4 y 10 dígitos)");
      return;
    }
    const folio = m[1];
    qs("#btn-save-detected").disabled = true;
    const saved = finalizeDetected(selectedSurtidor, folio);
    if(!saved){
      alert(`El folio ${folio} ya fue registrado para el operador seleccionado.`);
      qs("#btn-save-detected").disabled = false;
      qs("#scan-info").textContent = `El folio ${folio} ya existe para este operador.`;
      return;
    }
    // record movement (mark registrations as Picking)
    addMovement(selectedSurtidor, folio, "Picking", "Registrado");
    qs("#scan-info").textContent = `Guardado: ${folio} (Operador: ${selectedSurtidor || '—'})`;
    qs("#ocr-preview").style.display = "none";
    qs("#detected-number").textContent = "—";
    setTimeout(()=>{
      qs("#btn-save-detected").disabled = false;
      qs("#scan-info").textContent = "Escaneando...";
      renderLog();
      renderMovements();
    }, 900);
  });

  qs("#btn-retry-ocr").addEventListener("click", ()=>{
    qs("#ocr-preview").style.display = "none";
    qs("#scan-info").textContent = "Continuando escaneo...";
  });

  qs("#btn-clear-log").addEventListener("click", ()=> {
    if(confirm("Limpiar bitácora?")){
      clearLogFor(selectedSurtidor);
      renderLog();
    }
  });
  qs("#btn-export-log").addEventListener("click", ()=> exportCSV(selectedSurtidor));

  // overlay helpers
  const videoElem = qs("#video");
  const canvas = qs("#overlay");
  const ctx = canvas.getContext("2d");
  function resizeOverlay(){
    const rect = videoElem.getBoundingClientRect();
    canvas.width = rect.width;
    canvas.height = rect.height;
    canvas.style.width = rect.width + "px";
    canvas.style.height = rect.height + "px";
    drawGuide();
  }
  function clearOverlay(){
    ctx.clearRect(0,0,canvas.width,canvas.height);
  }
  function drawGuide(){
    clearOverlay();
    const w = canvas.width;
    const h = canvas.height;
    const boxW = w * 0.8;
    const boxH = h * 0.25;
    const x = (w - boxW)/2;
    const y = (h - boxH)/2;
    ctx.strokeStyle = "#ffffff88";
    ctx.lineWidth = 3;
    ctx.strokeRect(x,y,boxW,boxH);
  }
  window.addEventListener("resize", resizeOverlay);
  // move Guardar button to sit beside Exportar CSV in the bitácora card
  (function relocateManualSave(){
    const btnSave = qs("#btn-manual-save");
    const exportBtn = qs("#btn-export-log");
    if(btnSave && exportBtn){
      // ensure visual grouping: place save button just before export button
      exportBtn.parentElement.insertBefore(btnSave, exportBtn);
      // adjust classes and appearance
      btnSave.classList.remove("primary-btn");
      btnSave.classList.add("save-btn");
      // tighten spacing
      btnSave.style.marginRight = "8px";
    }
  })();

  // initial render
  renderLog();
}

export function setSurtidorButtons(operators){
  const pickerContainer = qs("#picker-buttons");
  pickerContainer.innerHTML = "";
  operators.forEach(name=>{
    const btn = document.createElement("button");
    btn.textContent = name;
    btn.addEventListener("click", ()=> selectOperator(name));
    pickerContainer.appendChild(btn);
  });
}

function selectOperator(name){
  selectedSurtidor = name;
  qs("#surtidor-name").textContent = name;
  renderLog();
  // navigate to picking process
  qsa(".screen").forEach(s=> s.classList.remove("active"));
  qs("#screen-picking-process").classList.add("active");
  qs("#screen-picking-process").setAttribute("aria-hidden","false");
}

// render log entries scoped to selectedSurtidor
export function renderLog(){
  const body = qs("#log-table tbody");
  body.innerHTML = "";
  const log = loadLog(selectedSurtidor) || [];
  // sort numerically ascending by number (smallest to largest)
  const filtered = log.slice().sort((a,b)=>{
    const na = Number(a.number || 0);
    const nb = Number(b.number || 0);
    return na - nb;
  });
  filtered.forEach((row, idx)=>{
    const tr = document.createElement("tr");
    const iTd = document.createElement("td"); iTd.textContent = idx + 1;
    const nTd = document.createElement("td"); nTd.textContent = row.number;
    const dTd = document.createElement("td"); dTd.textContent = (new Date(row.datetime)).toLocaleString();
    const doneTd = document.createElement("td");
    const delTd = document.createElement("td");

    const doneBtn = document.createElement("button");
    doneBtn.textContent = row.completed ? "Finalizado" : "Finalizar";
    doneBtn.className = "done-btn" + (row.completed ? " done" : "");
    doneBtn.addEventListener("click", ()=>{
      toggleEntryCompleted(row);
    });

    const del = document.createElement("button");
    del.textContent = "−";
    del.className = "delete-btn";
    del.title = "Eliminar";
    del.setAttribute("aria-label", "Eliminar");
    del.addEventListener("click", ()=>{
      // record deletion movement
      addMovement(selectedSurtidor, row.number, "Eliminado", "Eliminado");
      if(selectedSurtidor){
        const newLog = loadLog(selectedSurtidor).filter(l=>!(l.number===row.number && l.datetime===row.datetime));
        saveLog(newLog, selectedSurtidor);
      } else {
        for(let i=0;i<localStorage.length;i++){
          const key = localStorage.key(i);
          if(!key || !key.startsWith("ocr_log_v1__")) continue;
          try{
            const arr = JSON.parse(localStorage.getItem(key) || "[]");
            const filteredArr = arr.filter(l=>!(l.number===row.number && l.datetime===row.datetime));
            localStorage.setItem(key, JSON.stringify(filteredArr));
          }catch(e){}
        }
      }
      renderLog();
      renderMovements();
    });

    doneTd.appendChild(doneBtn);
    delTd.appendChild(del);

    tr.appendChild(iTd);
    tr.appendChild(nTd);
    tr.appendChild(dTd);
    tr.appendChild(doneTd);
    tr.appendChild(delTd);
    body.appendChild(tr);
  });
}

function toggleEntryCompleted(targetRow){
  // find entry within current selectedSurtidor aggregate
  const log = loadLog(selectedSurtidor);
  const found = log.find(l => l.number === targetRow.number && l.datetime === targetRow.datetime && l.surtidor === targetRow.surtidor);
  if(!found) return;
  if(!found.completed){
    const ok = confirm("¿Desea cambiar el estatus a Finalizado?");
    if(!ok) return;
    found.completed = true;
    // record movement
    addMovement(selectedSurtidor, found.number, "Finalizado", "Finalizado");
  } else {
    const ok = confirm("¿Desea reanudar este folio?");
    if(!ok) return;
    found.completed = false;
    addMovement(selectedSurtidor, found.number, "Reanudar", "Activo");
  }
  saveLog(log, selectedSurtidor);
  renderLog();
}

// Movements rendering & controls
export function renderMovements(){
  const body = qs("#movements-table tbody");
  if(!body) return;
  body.innerHTML = "";
  const moves = loadMovements();
  moves.forEach((m, idx)=>{
    const tr = document.createElement("tr");
    const iTd = document.createElement("td"); iTd.textContent = moves.length - idx;
    const dTd = document.createElement("td"); dTd.textContent = (new Date(m.datetime)).toLocaleString();
    const tTd = document.createElement("td"); tTd.textContent = m.type || "—";

    // Number cell: clickable to jump to surtidor log and ask to toggle status
    const nTd = document.createElement("td");
    const nBtn = document.createElement("button");
    nBtn.textContent = m.number || "—";
    nBtn.className = "secondary-btn";
    nBtn.style.padding = "6px 8px";
    nBtn.style.minHeight = "auto";
    nBtn.addEventListener("click", ()=>{
      // set selected surtidor (operator field stored in movements may still hold surtidor info) and show picking process
      selectedSurtidor = m.operator || null;
      qs("#surtidor-name").textContent = selectedSurtidor || '—';
      // navigate
      qsa(".screen").forEach(s=> s.classList.remove("active"));
      qs("#screen-picking-process").classList.add("active");
      qs("#screen-picking-process").setAttribute("aria-hidden","false");
      // render log and try to locate the entry
      renderLog();
      // find the matching row in the log table
      const rows = Array.from(qs("#log-table tbody").children);
      const targetRow = rows.find(r=>{
        const numCell = r.children[1];
        return numCell && (numCell.textContent === (m.number || ""));
      });
      // if found, ask to toggle immediately
      if(targetRow){
        // visual focus
        targetRow.scrollIntoView({behavior:"smooth",block:"center"});
        targetRow.style.transition = "background .3s";
        const prevBg = targetRow.style.background;
        targetRow.style.background = "#fff7cc";
        setTimeout(()=> targetRow.style.background = prevBg, 900);
        // locate entry data from storage and prompt to toggle
        const log = loadLog(selectedSurtidor);
        const entry = log.find(l => l.number === (m.number || ""));
        if(entry){
          // reuse existing toggle flow
          toggleEntryCompleted(entry);
        } else {
          alert("No se encontró el folio en la bitácora del surtidor.");
        }
      } else {
        alert("No se encontró el folio en la bitácora del surtidor.");
      }
    });
    nTd.appendChild(nBtn);

    // Status cell: display colored "Finalizado" or "No terminado"
    const sTd = document.createElement("td");
    const statusText = (m.status && m.status.toLowerCase().includes("final")) ? "Finalizado" : "No terminado";
    sTd.textContent = statusText;
    sTd.style.fontWeight = "700";
    sTd.style.color = statusText === "Finalizado" ? "#16a34a" : "#b91c1c";

    tr.appendChild(iTd); tr.appendChild(dTd); tr.appendChild(tTd); tr.appendChild(nTd); tr.appendChild(sTd);
    body.appendChild(tr);
  });
}

// wire movement clear/export buttons (if present)
const btnClearMoves = qs("#btn-clear-movements");
if(btnClearMoves){
  btnClearMoves.addEventListener("click", ()=>{
    if(confirm("Limpiar todos los movimientos?")){
      clearMovementsFor();
      renderMovements();
    }
  });
}
const btnExportMoves = qs("#btn-export-movements");
if(btnExportMoves){
  btnExportMoves.addEventListener("click", ()=> exportMovementsCSV());
}