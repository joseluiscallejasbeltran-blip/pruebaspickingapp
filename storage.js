/* storage.js - encapsulates localStorage operations for per-surtidor logs */

export function loadOperators(){
  // original hard-coded operators list moved here
  return [
    "Adrian Valenzuela",
    "Daniel Cota",
    "Rodrigo Meza",
    "Everardo García",
    "Vidal Vega",
    "Omar Romero",
    "Lester Gregorio"
  ];
}

const PREFIX = "ocr_log_v1__";

function storageKeyFor(surtidor){
  const normalized = surtidor ? String(surtidor) : "GLOBAL";
  return `${PREFIX}${normalized}`;
}

export function loadLog(surtidor){
  if(!surtidor){
    const all = [];
    for(let i=0;i<localStorage.length;i++){
      const key = localStorage.key(i);
      if(key && key.startsWith(PREFIX)){
        try{
          const raw = localStorage.getItem(key);
          const arr = raw ? JSON.parse(raw) : [];
          all.push(...arr);
        }catch(e){}
      }
    }
    return all.sort((a,b)=> new Date(b.datetime) - new Date(a.datetime));
  }
  const raw = localStorage.getItem(storageKeyFor(surtidor));
  return raw ? JSON.parse(raw) : [];
}

export function saveLog(data, surtidor){
  localStorage.setItem(storageKeyFor(surtidor), JSON.stringify(data));
}

export function addLogEntry(surtidor, num){
  const normalizedSurtidor = surtidor || '—';
  const log = loadLog(normalizedSurtidor);
  const exists = log.some(e => e.number === num);
  if(exists) return false;
  const entry = { surtidor: normalizedSurtidor, number: num, datetime: new Date().toISOString(), completed: false };
  log.unshift(entry);
  saveLog(log, normalizedSurtidor);
  return true;
}

export function clearLogFor(surtidor){
  if(surtidor){
    localStorage.removeItem(storageKeyFor(surtidor));
    return;
  }
  const toRemove = [];
  for(let i=0;i<localStorage.length;i++){
    const key = localStorage.key(i);
    if(key && key.startsWith(PREFIX)) toRemove.push(key);
  }
  toRemove.forEach(k=>localStorage.removeItem(k));
}

export function exportCSV(surtidor){
  const log = loadLog(surtidor);
  let csv = "Número,Fecha y hora\n";
  log.slice().reverse().forEach(r=>{
    csv += `"${r.number}","${r.datetime}"\n`;
  });
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = (surtidor ? `bitacora_ocr_${surtidor}.csv` : "bitacora_ocr_all.csv");
  a.click();
  URL.revokeObjectURL(url);
}

/* Movements: global chronological registry of actions across operators */
const MOV_PREFIX = "ocr_moves_v1__";

function movesKey(){
  return MOV_PREFIX + "ALL";
}

export function addMovement(operator, number, type, status){
  // Normalize movement type to only "Picking" or "Recepción"
  let normalizedType = "Picking";
  try{
    const t = (type || "").toString().toLowerCase();
    if(t.includes("recep") || t.includes("recepción") || t.includes("recepcion") || t.includes("recepción")){
      normalizedType = "Recepción";
    } else {
      normalizedType = "Picking";
    }
  }catch(e){
    normalizedType = "Picking";
  }

  const arr = loadMovements();
  const entry = {
    operator: operator || "—",
    number: number || "—",
    type: normalizedType,
    status: status || "—",
    datetime: new Date().toISOString()
  };
  arr.unshift(entry);
  localStorage.setItem(movesKey(), JSON.stringify(arr));
}

export function loadMovements(){
  try{
    const raw = localStorage.getItem(movesKey());
    return raw ? JSON.parse(raw) : [];
  }catch(e){
    return [];
  }
}

export function clearMovementsFor(){
  localStorage.removeItem(movesKey());
}

export function exportMovementsCSV(){
  const moves = loadMovements();
  let csv = "Fecha y hora,Operador,Tipo,Estatus,Número\n";
  moves.slice().reverse().forEach(m=>{
    csv += `"${m.datetime}","${m.operator}","${m.type}","${m.status}","${m.number}"\n`;
  });
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "movimientos_ocr.csv";
  a.click();
  URL.revokeObjectURL(url);
}