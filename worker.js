'use strict';

// Dedicated Web Worker: loads, decompresses, parses, indexes, searches, and exports
// the RBI / CPAO Bank Payment Directory (bnk_pay_dir.txt / .txt.gz) without blocking UI.

const DB_NAME = 'bsr-directory-db';
const DB_VERSION = 1;
const STORE_NAME = 'datasets';
const CUSTOM_KEY = 'custom';

const STATE_ALIASES = {
  'TELENGANA': ' telangana',
  'ORISSA': ' odisha',
  'PONDICHERY': ' puducherry pondicherry',
  'CHATTISGARH': ' chhattisgarh',
  'DADRA & NAGER HAVELI': ' dadra nagar haveli'
};

const BANK_ALIASES = {
  'STATE BANK OF INDIA': ' sbi',
  'STATE BANK OF INDIA(002)': ' sbi',
  'STATE BANK OF INDIA(010)': ' sbi',
  'PUNJAB NATIONAL BANK': ' pnb',
  'BANK OF BARODA': ' bob',
  'BANK OF INDIA': ' boi',
  'INDIAN OVERSEAS BANK': ' iob',
  'UNION BANK OF INDIA': ' ubi',
  'CENTRAL BANK OF INDIA': ' cbi',
  'BANK OF MAHARASHTRA': ' bom',
  'PUNJAB & SINDH BANK': ' psb punjab sind',
  'CITY UNION BANK': ' cub',
  'KARUR VYSYA BANK': ' kvb',
  'JAMMU & KASHMIR BANK LTD': ' jk j&k',
  'KOTAK MAHINDRA BANK LTD': ' kotak',
  'IDFC FIRST BANK': ' idfc'
};

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

let data = null;
let cachedFilterKey = '';
let cachedMatches = new Int32Array(0);
let cachedSortKey = '';
let cachedSorted = new Int32Array(0);

function openDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGetCustom() {
  try {
    const db = await openDb();
    if (!db) return null;
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(CUSTOM_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

async function idbSaveCustom(record) {
  try {
    const db = await openDb();
    if (!db) return false;
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record, CUSTOM_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return true;
  } catch {
    return false;
  }
}

async function idbDeleteCustom() {
  try {
    const db = await openDb();
    if (!db) return false;
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(CUSTOM_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return true;
  } catch {
    return false;
  }
}

function isGzipBytes(bytes) {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

async function decodeBufferToText(buffer) {
  const bytes = new Uint8Array(buffer);
  if (isGzipBytes(bytes)) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('This browser does not support DecompressionStream("gzip"). Load an uncompressed bnk_pay_dir.txt file instead.');
    }
    const ds = new DecompressionStream('gzip');
    const stream = new Blob([bytes]).stream().pipeThrough(ds);
    return await new Response(stream).text();
  }
  return new TextDecoder('utf-8').decode(bytes);
}

async function compressBufferToGzip(buffer) {
  const bytes = new Uint8Array(buffer);
  if (isGzipBytes(bytes)) {
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  }
  if (typeof CompressionStream === 'undefined') {
    throw new Error('This browser does not support CompressionStream("gzip").');
  }
  const cs = new CompressionStream('gzip');
  const stream = new Blob([bytes]).stream().pipeThrough(cs);
  return await new Response(stream).arrayBuffer();
}

function cleanField(raw) {
  if (!raw) return '';
  let s = raw.trim();
  if (!s) return '';
  // Fast check: only run regex when newlines, tabs, or double spaces exist
  if (s.includes('\n') || s.includes('\r') || s.includes('\t') || s.includes('  ')) {
    s = s.replace(/\s+/g, ' ');
  }
  return s;
}

function parseBsrDirectory(text) {
  const t0 = performance.now();
  const parts = text.split('|');
  const totalCols = parts.length;
  const estRows = Math.floor((totalCols - 1) / 13);

  const bsr = new Array(estRows);
  const bsrL = new Array(estRows);
  const bankIds = new Uint16Array(estRows);
  const dist = new Array(estRows);
  const distL = new Array(estRows);
  const city = new Array(estRows);
  const cityL = new Array(estRows);
  const addr1 = new Array(estRows);
  const addr2 = new Array(estRows);
  const addrL = new Array(estRows);
  const pin = new Array(estRows);
  const pinL = new Array(estRows);
  const stateIds = new Uint16Array(estRows);
  const remarks = new Array(estRows);
  const remarksL = new Array(estRows);
  const cppcIds = new Uint16Array(estRows);
  const ifsc = new Array(estRows);
  const ifscL = new Array(estRows);
  const haystack = new Array(estRows);

  const bankIndex = new Map();
  const banks = [];
  const bankCounts = [];

  const stateIndex = new Map();
  const states = [];
  const stateCounts = [];

  const cppcIndex = new Map();
  const cppcs = [];
  const cppcCounts = [];
  const cppcBankName = [];

  const districtCounts = new Map();

  let count = 0;
  let i = 0;
  let cur = parts[0];

  while (i + 13 < totalCols) {
    const f0 = cleanField(cur);
    const f1 = cleanField(parts[i + 1]);
    const f2 = cleanField(parts[i + 2]);
    const f3 = cleanField(parts[i + 3]);
    const f4 = cleanField(parts[i + 4]);
    const f5Raw = cleanField(parts[i + 5]);
    const f5 = f5Raw === '0' ? '' : f5Raw;
    const f6 = cleanField(parts[i + 6]);
    const f7 = cleanField(parts[i + 7]);
    // parts[i + 8] and parts[i + 9] are unused columns in RBI bnk_pay_dir.txt
    const f10 = cleanField(parts[i + 10]);
    const f11 = cleanField(parts[i + 11]);
    const f12 = cleanField(parts[i + 12]);

    cur = parts[i + 13];
    i += 13;

    if (!f0 && !f1) continue;
    // Skip accidental header row if a refreshed file ever includes one
    if (count === 0 && f0.toUpperCase() === 'BSR' && f1.toUpperCase().includes('BANK')) {
      continue;
    }

    let bId = bankIndex.get(f1);
    if (bId === undefined) {
      bId = banks.length;
      bankIndex.set(f1, bId);
      banks.push(f1);
      bankCounts.push(0);
    }
    bankCounts[bId]++;

    let sId = stateIndex.get(f7);
    if (sId === undefined) {
      sId = states.length;
      stateIndex.set(f7, sId);
      states.push(f7);
      stateCounts.push(0);
    }
    stateCounts[sId]++;

    let cId = cppcIndex.get(f11);
    if (cId === undefined) {
      cId = cppcs.length;
      cppcIndex.set(f11, cId);
      cppcs.push(f11);
      cppcCounts.push(0);
      cppcBankName.push(f1);
    }
    cppcCounts[cId]++;

    if (f2) {
      const dKey = f2.toUpperCase();
      districtCounts.set(dKey, (districtCounts.get(dKey) || 0) + 1);
    }

    const f0L = f0.toLowerCase();
    const f1L = f1.toLowerCase();
    const f2L = f2.toLowerCase();
    const f3L = f3.toLowerCase();
    const f4L = f4.toLowerCase();
    const f5L = f5.toLowerCase();
    const f6L = f6.toLowerCase();
    const f7L = f7.toLowerCase();
    const f10L = f10.toLowerCase();
    const f11L = f11.toLowerCase();
    const f12L = f12.toLowerCase();

    // RBI files often hard-wrap Address Line 1 into Line 2 mid-word (e.g. "COMPLE |X").
    // Index both spaced and seamless join so searching "complex" finds it cleanly.
    let addrSearch = f4L;
    if (f5L) {
      addrSearch = f4L ? `${f4L} ${f5L}` : f5L;
      if (f4L) {
        const lastCh = f4L.charCodeAt(f4L.length - 1);
        const firstCh = f5L.charCodeAt(0);
        if (lastCh >= 97 && lastCh <= 122 && firstCh >= 97 && firstCh <= 122) {
          addrSearch += ` ${f4L}${f5L}`;
        }
      }
    }

    const bankAlias = BANK_ALIASES[f1] || '';
    const stateAlias = STATE_ALIASES[f7] || '';

    bsr[count] = f0;
    bsrL[count] = f0L;
    bankIds[count] = bId;
    dist[count] = f2;
    distL[count] = f2L;
    city[count] = f3;
    cityL[count] = f3L;
    addr1[count] = f4;
    addr2[count] = f5;
    addrL[count] = addrSearch;
    pin[count] = f6;
    pinL[count] = f6L;
    stateIds[count] = sId;
    remarks[count] = f10;
    remarksL[count] = f10L;
    cppcIds[count] = cId;
    ifsc[count] = f12;
    ifscL[count] = f12L;

    haystack[count] = `${f0L} ${f12L} ${f1L}${bankAlias} ${f3L} ${f2L} ${f7L}${stateAlias} ${f6L} ${addrSearch} ${f11L} ${f10L}`;
    count++;
  }

  // Trim arrays if fewer valid rows than estimated
  if (count !== estRows) {
    bsr.length = count;
    bsrL.length = count;
    dist.length = count;
    distL.length = count;
    city.length = count;
    cityL.length = count;
    addr1.length = count;
    addr2.length = count;
    addrL.length = count;
    pin.length = count;
    pinL.length = count;
    remarks.length = count;
    remarksL.length = count;
    ifsc.length = count;
    ifscL.length = count;
    haystack.length = count;
  }

  const banksL = banks.map((s) => s.toLowerCase());
  const statesL = states.map((s) => s.toLowerCase());
  const cppcsL = cppcs.map((s) => s.toLowerCase());

  const bankFacets = banks
    .map((name, id) => ({ id, name, count: bankCounts[id] }))
    .sort((a, b) => collator.compare(a.name, b.name));

  const stateFacets = states
    .map((name, id) => ({ id, name, count: stateCounts[id] }))
    .sort((a, b) => collator.compare(a.name, b.name));

  const cppcFacets = cppcs
    .map((code, id) => ({ id, code, bank: cppcBankName[id], count: cppcCounts[id] }))
    .sort((a, b) => collator.compare(a.code, b.code));

  const topDistricts = Array.from(districtCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 600)
    .map(([name]) => name)
    .sort((a, b) => collator.compare(a, b));

  const parseMs = performance.now() - t0;

  return {
    count,
    bsr,
    bsrL,
    bankIds,
    banks,
    banksL,
    dist,
    distL,
    city,
    cityL,
    addr1,
    addr2,
    addrL,
    pin,
    pinL,
    stateIds,
    states,
    statesL,
    remarks,
    remarksL,
    cppcIds,
    cppcs,
    cppcsL,
    ifsc,
    ifscL,
    haystack,
    bankIndex,
    stateIndex,
    cppcIndex,
    facets: {
      banks: bankFacets,
      states: stateFacets,
      cppcs: cppcFacets,
      districts: topDistricts
    },
    parseMs
  };
}

function formatRow(idx) {
  return {
    id: idx,
    bsr: data.bsr[idx],
    bank: data.banks[data.bankIds[idx]],
    district: data.dist[idx],
    city: data.city[idx],
    addr1: data.addr1[idx],
    addr2: data.addr2[idx],
    pin: data.pin[idx],
    state: data.states[data.stateIds[idx]],
    remarks: data.remarks[idx],
    cppc: data.cppcs[data.cppcIds[idx]],
    ifsc: data.ifsc[idx]
  };
}

function tokenize(str) {
  if (!str) return [];
  const trimmed = str.trim().toLowerCase();
  if (!trimmed) return [];
  const tokens = trimmed.split(/\s+/);
  // Check longest tokens first to fail fast on non-matching rows
  if (tokens.length > 1) {
    tokens.sort((a, b) => b.length - a.length);
  }
  return tokens;
}

function filterDataset(params) {
  const n = data.count;
  const qTokens = tokenize(params.q);
  const qRaw = (params.q || '').trim().toLowerCase();
  const bsrQ = (params.bsr || '').trim().toLowerCase();
  const ifscQ = (params.ifsc || '').trim().toLowerCase();
  const pinQ = (params.pin || '').trim().toLowerCase();
  const distTokens = tokenize(params.district);
  const cityTokens = tokenize(params.city);
  const addrTokens = tokenize(params.address);
  const remTokens = tokenize(params.remarks);
  const hasRemarks = Boolean(params.hasRemarks);

  let bankId = -1;
  if (params.bank) {
    const id = data.bankIndex.get(params.bank);
    if (id === undefined) return new Int32Array(0);
    bankId = id;
  }

  let stateId = -1;
  if (params.state) {
    const id = data.stateIndex.get(params.state);
    if (id === undefined) return new Int32Array(0);
    stateId = id;
  }

  let cppcId = -1;
  let cppcSub = '';
  if (params.cppc) {
    const trimmed = params.cppc.trim();
    const exactId = data.cppcIndex.get(trimmed.toUpperCase()) ?? data.cppcIndex.get(trimmed);
    if (exactId !== undefined) {
      cppcId = exactId;
    } else {
      cppcSub = trimmed.toLowerCase();
    }
  }

  const noFilters =
    qTokens.length === 0 &&
    !bsrQ &&
    !ifscQ &&
    !pinQ &&
    bankId === -1 &&
    stateId === -1 &&
    cppcId === -1 &&
    !cppcSub &&
    distTokens.length === 0 &&
    cityTokens.length === 0 &&
    addrTokens.length === 0 &&
    remTokens.length === 0 &&
    !hasRemarks;

  if (noFilters) {
    const all = new Int32Array(n);
    for (let i = 0; i < n; i++) all[i] = i;
    return all;
  }

  const {
    bankIds,
    stateIds,
    cppcIds,
    cppcsL,
    bsrL,
    ifscL,
    pinL,
    distL,
    cityL,
    addrL,
    remarksL,
    haystack
  } = data;

  const rankByQuery = qTokens.length > 0 || Boolean(bsrQ) || Boolean(ifscQ) || Boolean(pinQ);
  const b0 = []; // exact BSR / IFSC match
  const b1 = []; // exact PIN or BSR/IFSC prefix
  const b2 = []; // city / district startsWith
  const b3 = []; // all other matches

  const primaryToken = qRaw || bsrQ || ifscQ || pinQ;
  const firstWord = primaryToken.includes(' ') ? primaryToken.split(/\s+/)[0] : primaryToken;

  for (let i = 0; i < n; i++) {
    if (bankId !== -1 && bankIds[i] !== bankId) continue;
    if (stateId !== -1 && stateIds[i] !== stateId) continue;
    if (cppcId !== -1 && cppcIds[i] !== cppcId) continue;
    if (cppcSub && !cppcsL[cppcIds[i]].includes(cppcSub)) continue;
    if (hasRemarks && !remarksL[i]) continue;
    if (bsrQ && !bsrL[i].includes(bsrQ)) continue;
    if (ifscQ && !ifscL[i].includes(ifscQ)) continue;
    if (pinQ && !pinL[i].includes(pinQ)) continue;

    if (distTokens.length) {
      const d = distL[i];
      let ok = true;
      for (let t = 0; t < distTokens.length; t++) {
        if (!d.includes(distTokens[t])) { ok = false; break; }
      }
      if (!ok) continue;
    }

    if (cityTokens.length) {
      const c = cityL[i];
      let ok = true;
      for (let t = 0; t < cityTokens.length; t++) {
        if (!c.includes(cityTokens[t])) { ok = false; break; }
      }
      if (!ok) continue;
    }

    if (addrTokens.length) {
      const a = addrL[i];
      let ok = true;
      for (let t = 0; t < addrTokens.length; t++) {
        if (!a.includes(addrTokens[t])) { ok = false; break; }
      }
      if (!ok) continue;
    }

    if (remTokens.length) {
      const r = remarksL[i];
      let ok = true;
      for (let t = 0; t < remTokens.length; t++) {
        if (!r.includes(remTokens[t])) { ok = false; break; }
      }
      if (!ok) continue;
    }

    if (qTokens.length) {
      const h = haystack[i];
      let ok = true;
      for (let t = 0; t < qTokens.length; t++) {
        if (!h.includes(qTokens[t])) { ok = false; break; }
      }
      if (!ok) continue;
    }

    if (!rankByQuery) {
      b3.push(i);
    } else if (
      (qRaw && (bsrL[i] === qRaw || ifscL[i] === qRaw)) ||
      (bsrQ && bsrL[i] === bsrQ) ||
      (ifscQ && ifscL[i] === ifscQ)
    ) {
      b0.push(i);
    } else if (
      (qRaw && (pinL[i] === qRaw || bsrL[i].startsWith(qRaw) || ifscL[i].startsWith(qRaw))) ||
      (bsrQ && bsrL[i].startsWith(bsrQ)) ||
      (ifscQ && ifscL[i].startsWith(ifscQ)) ||
      (pinQ && pinL[i] === pinQ)
    ) {
      b1.push(i);
    } else if (firstWord && (cityL[i].startsWith(firstWord) || distL[i].startsWith(firstWord))) {
      b2.push(i);
    } else {
      b3.push(i);
    }
  }

  const total = b0.length + b1.length + b2.length + b3.length;
  const out = new Int32Array(total);
  let pos = 0;
  for (let i = 0; i < b0.length; i++) out[pos++] = b0[i];
  for (let i = 0; i < b1.length; i++) out[pos++] = b1[i];
  for (let i = 0; i < b2.length; i++) out[pos++] = b2[i];
  for (let i = 0; i < b3.length; i++) out[pos++] = b3[i];
  return out;
}

function sortIndices(indices, sortBy, sortDir) {
  if (!sortBy || sortBy === 'relevance' || indices.length <= 1) {
    return indices;
  }

  const arr = Array.from(indices);
  const factor = sortDir === 'descending' ? -1 : 1;
  const useCollator = arr.length <= 5000;

  let getVal;
  switch (sortBy) {
    case 'bsr':
      getVal = (i) => data.bsrL[i];
      break;
    case 'bank':
      getVal = (i) => data.banksL[data.bankIds[i]];
      break;
    case 'ifsc':
      getVal = (i) => data.ifscL[i];
      break;
    case 'city':
      getVal = (i) => data.cityL[i];
      break;
    case 'district':
      getVal = (i) => data.distL[i];
      break;
    case 'state':
      getVal = (i) => data.statesL[data.stateIds[i]];
      break;
    case 'pin':
      getVal = (i) => data.pinL[i];
      break;
    case 'cppc':
      getVal = (i) => data.cppcsL[data.cppcIds[i]];
      break;
    case 'remarks':
      getVal = (i) => data.remarksL[i];
      break;
    default:
      return indices;
  }

  if (useCollator) {
    arr.sort((a, b) => factor * collator.compare(getVal(a), getVal(b)));
  } else {
    arr.sort((a, b) => {
      const va = getVal(a);
      const vb = getVal(b);
      if (va === vb) return 0;
      return va < vb ? -factor : factor;
    });
  }

  return Int32Array.from(arr);
}

function queryData(params) {
  if (!data) {
    return { total: 0, page: 1, pageSize: 50, rows: [], elapsedMs: 0 };
  }
  const t0 = performance.now();

  const filterKey = JSON.stringify([
    params.q || '',
    params.bsr || '',
    params.ifsc || '',
    params.bank || '',
    params.state || '',
    params.district || '',
    params.city || '',
    params.pin || '',
    params.address || '',
    params.cppc || '',
    params.remarks || '',
    Boolean(params.hasRemarks)
  ]);

  if (filterKey !== cachedFilterKey) {
    cachedMatches = filterDataset(params);
    cachedFilterKey = filterKey;
    cachedSortKey = '';
  }

  const sortBy = params.sortBy || 'relevance';
  const sortDir = params.sortDir || 'ascending';
  const sortKey = `${sortBy}:${sortDir}`;

  if (sortKey !== cachedSortKey) {
    cachedSorted = sortIndices(cachedMatches, sortBy, sortDir);
    cachedSortKey = sortKey;
  }

  const total = cachedSorted.length;
  const pageSize = Math.max(10, Math.min(500, Number(params.pageSize) || 50));
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.max(1, Math.min(totalPages, Number(params.page) || 1));
  const start = (page - 1) * pageSize;
  const end = Math.min(total, start + pageSize);

  const rows = new Array(end - start);
  for (let i = start; i < end; i++) {
    rows[i - start] = formatRow(cachedSorted[i]);
  }

  return {
    total,
    page,
    totalPages,
    pageSize,
    start,
    end,
    rows,
    elapsedMs: performance.now() - t0
  };
}

function csvEscape(val) {
  if (!val) return '';
  if (val.includes(',') || val.includes('"') || val.includes('\n')) {
    return `"${val.replace(/"/g, '""')}"`;
  }
  return val;
}

function buildCsv(maxRows = 50000) {
  const header = 'BSR Code,Bank Name,IFSC Code,City,District,State,PIN Code,Address Line 1,Address Line 2,CPPC / Link BSR,Remarks';
  const limit = Math.min(cachedSorted.length, maxRows);
  const lines = new Array(limit + 1);
  lines[0] = header;
  for (let i = 0; i < limit; i++) {
    const idx = cachedSorted[i];
    lines[i + 1] = [
      csvEscape(data.bsr[idx]),
      csvEscape(data.banks[data.bankIds[idx]]),
      csvEscape(data.ifsc[idx]),
      csvEscape(data.city[idx]),
      csvEscape(data.dist[idx]),
      csvEscape(data.states[data.stateIds[idx]]),
      csvEscape(data.pin[idx]),
      csvEscape(data.addr1[idx]),
      csvEscape(data.addr2[idx]),
      csvEscape(data.cppcs[data.cppcIds[idx]]),
      csvEscape(data.remarks[idx])
    ].join(',');
  }
  return {
    csv: lines.join('\r\n'),
    exported: limit,
    truncated: cachedSorted.length > limit
  };
}

async function fetchHostedBuffer() {
  const urls = ['./data/bnk_pay_dir.txt.gz', './data/bnk_pay_dir.txt'];
  let lastErr = null;
  for (const url of urls) {
    try {
      const res = await fetch(url);
      if (!res.ok) {
        lastErr = new Error(`HTTP ${res.status} fetching ${url}`);
        continue;
      }
      const lastModified = res.headers.get('last-modified') || '';
      const buffer = await res.arrayBuffer();
      return {
        buffer,
        sourceName: url.split('/').pop(),
        lastModified,
        isCustom: false
      };
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Could not load hosted BSR data file.');
}

async function loadFromBuffer(buffer, meta) {
  const text = await decodeBufferToText(buffer);
  const parsed = parseBsrDirectory(text);
  if (parsed.count === 0) {
    throw new Error('No valid 13-column pipe-delimited BSR records were found in this file.');
  }
  data = parsed;
  cachedFilterKey = '';
  cachedSortKey = '';
  cachedMatches = new Int32Array(0);
  cachedSorted = new Int32Array(0);

  return {
    count: parsed.count,
    parseMs: parsed.parseMs,
    facets: parsed.facets,
    sourceName: meta.sourceName,
    sourceSize: buffer.byteLength,
    lastModified: meta.lastModified || '',
    isCustom: Boolean(meta.isCustom)
  };
}

self.addEventListener('message', async (event) => {
  const { id, type, payload } = event.data;
  try {
    if (type === 'init') {
      const custom = await idbGetCustom();
      if (custom && custom.buffer) {
        try {
          const info = await loadFromBuffer(custom.buffer, {
            sourceName: custom.name || 'Custom bnk_pay_dir.txt',
            lastModified: custom.savedAt || '',
            isCustom: true
          });
          self.postMessage({ id, ok: true, result: info });
          return;
        } catch {
          await idbDeleteCustom();
        }
      }
      const hosted = await fetchHostedBuffer();
      const info = await loadFromBuffer(hosted.buffer, hosted);
      self.postMessage({ id, ok: true, result: info });
      return;
    }

    if (type === 'loadCustom') {
      const { buffer, name, persist } = payload;
      const copyForSave = persist ? buffer.slice(0) : null;
      const savedAt = new Date().toISOString();
      const info = await loadFromBuffer(buffer, {
        sourceName: name || 'bnk_pay_dir.txt',
        lastModified: savedAt,
        isCustom: true
      });
      if (persist && copyForSave) {
        let storeBuffer = copyForSave;
        try {
          // Compress before saving to IndexedDB so it only uses ~3 MB of quota
          storeBuffer = await compressBufferToGzip(copyForSave);
        } catch {
          // Fall back to storing raw buffer
        }
        await idbSaveCustom({
          buffer: storeBuffer,
          name: info.sourceName,
          savedAt
        });
      }
      self.postMessage({ id, ok: true, result: info });
      return;
    }

    if (type === 'resetToHosted') {
      await idbDeleteCustom();
      const hosted = await fetchHostedBuffer();
      const info = await loadFromBuffer(hosted.buffer, hosted);
      self.postMessage({ id, ok: true, result: info });
      return;
    }

    if (type === 'compressFile') {
      const gzBuffer = await compressBufferToGzip(payload.buffer);
      self.postMessage({ id, ok: true, result: { buffer: gzBuffer } }, [gzBuffer]);
      return;
    }

    if (type === 'query') {
      const result = queryData(payload);
      self.postMessage({ id, ok: true, result });
      return;
    }

    if (type === 'getRow') {
      const row = data && payload.index >= 0 && payload.index < data.count
        ? formatRow(payload.index)
        : null;
      self.postMessage({ id, ok: true, result: row });
      return;
    }

    if (type === 'exportCsv') {
      const result = buildCsv(payload?.maxRows || 50000);
      self.postMessage({ id, ok: true, result });
      return;
    }

    throw new Error(`Unknown worker message type: ${type}`);
  } catch (err) {
    self.postMessage({
      id,
      ok: false,
      error: err instanceof Error ? err.message : String(err)
    });
  }
});
