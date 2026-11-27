'use strict';

const worker = new Worker('./worker.js');
let rpcSeq = 0;
const pending = new Map();

worker.addEventListener('message', (event) => {
  const { id, ok, result, error } = event.data;
  const entry = pending.get(id);
  if (!entry) return;
  pending.delete(id);
  if (ok) entry.resolve(result);
  else entry.reject(new Error(error || 'Worker error'));
});

worker.addEventListener('error', (err) => {
  showLoadError(`Background worker failed: ${err.message || 'Unknown error'}`);
});

function callWorker(type, payload = {}, transfer = []) {
  return new Promise((resolve, reject) => {
    const id = ++rpcSeq;
    pending.set(id, { resolve, reject });
    worker.postMessage({ id, type, payload }, transfer);
  });
}

// DOM References
const el = {
  datasetBadge: document.getElementById('dataset-badge'),
  loadingPanel: document.getElementById('loading-panel'),
  loadingText: document.getElementById('loading-text'),
  loadError: document.getElementById('load-error'),
  loadErrorText: document.getElementById('load-error-text'),
  errorOpenUpdateBtn: document.getElementById('error-open-update-btn'),
  openUpdateBtn: document.getElementById('open-update-btn'),
  searchForm: document.getElementById('search-form'),
  q: document.getElementById('q'),
  bank: document.getElementById('f-bank'),
  state: document.getElementById('f-state'),
  bsr: document.getElementById('f-bsr'),
  ifsc: document.getElementById('f-ifsc'),
  pin: document.getElementById('f-pin'),
  city: document.getElementById('f-city'),
  district: document.getElementById('f-district'),
  districtList: document.getElementById('district-list'),
  address: document.getElementById('f-address'),
  cppc: document.getElementById('f-cppc'),
  cppcList: document.getElementById('cppc-list'),
  remarks: document.getElementById('f-remarks'),
  hasRemarks: document.getElementById('f-has-remarks'),
  toggleFiltersBtn: document.getElementById('toggle-filters-btn'),
  featureFilters: document.getElementById('feature-filters'),
  clearAllBtn: document.getElementById('clear-all-btn'),
  activeChips: document.getElementById('active-chips'),
  matchSummary: document.getElementById('match-summary'),
  latencyBadge: document.getElementById('latency-badge'),
  pageSize: document.getElementById('page-size'),
  exportCsvBtn: document.getElementById('export-csv-btn'),
  resultsTable: document.getElementById('results-table'),
  resultsBody: document.getElementById('results-body'),
  emptyState: document.getElementById('empty-state'),
  emptyResetBtn: document.getElementById('empty-reset-btn'),
  paginationBar: document.getElementById('pagination-bar'),
  paginationInfo: document.getElementById('pagination-info'),
  pageIndicator: document.getElementById('page-indicator'),
  pageFirst: document.getElementById('page-first'),
  pagePrev: document.getElementById('page-prev'),
  pageNext: document.getElementById('page-next'),
  pageLast: document.getElementById('page-last'),
  sourceFooter: document.getElementById('source-footer'),
  liveStatus: document.getElementById('live-status'),
  detailDialog: document.getElementById('detail-dialog'),
  detailTitle: document.getElementById('detail-title'),
  detailBody: document.getElementById('detail-body'),
  detailCopyAll: document.getElementById('detail-copy-all'),
  updateDialog: document.getElementById('update-dialog'),
  dropzone: document.getElementById('dropzone'),
  fileInput: document.getElementById('file-input'),
  persistLocal: document.getElementById('persist-local'),
  updateStatus: document.getElementById('update-status'),
  downloadGzBtn: document.getElementById('download-gz-btn'),
  revertHostedBtn: document.getElementById('revert-hosted-btn')
};

const numberFmt = new Intl.NumberFormat('en-IN');

const state = {
  ready: false,
  totalRecords: 0,
  isCustom: false,
  sourceName: '',
  q: '',
  bank: '',
  state: '',
  bsr: '',
  ifsc: '',
  pin: '',
  city: '',
  district: '',
  address: '',
  cppc: '',
  remarks: '',
  hasRemarks: false,
  sortBy: 'relevance',
  sortDir: 'ascending',
  page: 1,
  pageSize: 50,
  totalMatches: 0,
  totalPages: 1
};

let latestQuerySeq = 0;
let debounceTimer = null;
let announceTimer = null;
let currentDetailRow = null;
let lastUploadedBuffer = null;

function announce(message, delay = 250) {
  clearTimeout(announceTimer);
  announceTimer = setTimeout(() => {
    el.liveStatus.textContent = '';
    requestAnimationFrame(() => {
      el.liveStatus.textContent = message;
    });
  }, delay);
}

function showLoadError(message) {
  el.loadingPanel.hidden = true;
  el.loadErrorText.textContent = message;
  el.loadError.hidden = false;
  el.datasetBadge.textContent = 'No dataset loaded';
}

function formatBytes(bytes) {
  if (!bytes) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function readStateFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const fields = ['q', 'bank', 'state', 'bsr', 'ifsc', 'pin', 'city', 'district', 'address', 'cppc', 'remarks'];
  for (const key of fields) {
    if (params.has(key)) state[key] = params.get(key) || '';
  }
  state.hasRemarks = params.get('hasRemarks') === '1';
  if (params.has('sort')) state.sortBy = params.get('sort') || 'relevance';
  if (params.get('dir') === 'descending') state.sortDir = 'descending';
  const page = Number(params.get('page'));
  if (page >= 1) state.page = Math.floor(page);
  const ps = Number(params.get('pageSize'));
  if ([50, 100, 250].includes(ps)) state.pageSize = ps;
}

function syncInputsFromState() {
  el.q.value = state.q;
  el.bank.value = state.bank;
  el.state.value = state.state;
  el.bsr.value = state.bsr;
  el.ifsc.value = state.ifsc;
  el.pin.value = state.pin;
  el.city.value = state.city;
  el.district.value = state.district;
  el.address.value = state.address;
  el.cppc.value = state.cppc;
  el.remarks.value = state.remarks;
  el.hasRemarks.checked = state.hasRemarks;
  el.pageSize.value = String(state.pageSize);
  syncSortHeaders();
}

function writeStateToUrl() {
  const params = new URLSearchParams();
  const fields = ['q', 'bank', 'state', 'bsr', 'ifsc', 'pin', 'city', 'district', 'address', 'cppc', 'remarks'];
  for (const key of fields) {
    if (state[key]) params.set(key, state[key]);
  }
  if (state.hasRemarks) params.set('hasRemarks', '1');
  if (state.sortBy !== 'relevance') {
    params.set('sort', state.sortBy);
    if (state.sortDir === 'descending') params.set('dir', 'descending');
  }
  if (state.page > 1) params.set('page', String(state.page));
  if (state.pageSize !== 50) params.set('pageSize', String(state.pageSize));

  const qs = params.toString();
  const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
  window.history.replaceState(null, '', nextUrl);
}

function populateFacets(facets) {
  const prevBank = state.bank;
  const prevState = state.state;

  // Banks
  el.bank.textContent = '';
  const allBanks = document.createElement('option');
  allBanks.value = '';
  allBanks.textContent = `All banks (${facets.banks.length})`;
  el.bank.appendChild(allBanks);
  for (const b of facets.banks) {
    const opt = document.createElement('option');
    opt.value = b.name;
    opt.textContent = `${b.name} (${numberFmt.format(b.count)})`;
    el.bank.appendChild(opt);
  }
  el.bank.value = prevBank;

  // States
  el.state.textContent = '';
  const allStates = document.createElement('option');
  allStates.value = '';
  allStates.textContent = `All states (${facets.states.length})`;
  el.state.appendChild(allStates);
  for (const s of facets.states) {
    const opt = document.createElement('option');
    opt.value = s.name;
    opt.textContent = `${s.name} (${numberFmt.format(s.count)})`;
    el.state.appendChild(opt);
  }
  el.state.value = prevState;

  // Districts datalist
  el.districtList.textContent = '';
  const distFrag = document.createDocumentFragment();
  for (const d of facets.districts) {
    const opt = document.createElement('option');
    opt.value = d;
    distFrag.appendChild(opt);
  }
  el.districtList.appendChild(distFrag);

  // CPPC datalist
  el.cppcList.textContent = '';
  const cppcFrag = document.createDocumentFragment();
  for (const c of facets.cppcs) {
    const opt = document.createElement('option');
    opt.value = c.code;
    opt.label = `${c.code} — ${c.bank} (${numberFmt.format(c.count)})`;
    cppcFrag.appendChild(opt);
  }
  el.cppcList.appendChild(cppcFrag);
}

function updateDatasetMetadata(info) {
  state.ready = true;
  state.totalRecords = info.count;
  state.isCustom = info.isCustom;
  state.sourceName = info.sourceName;

  el.loadingPanel.hidden = true;
  el.loadError.hidden = true;

  const badgeText = `${numberFmt.format(info.count)} branches · ${info.facets.banks.length} banks` +
    (info.isCustom ? ' · Local file' : '');
  el.datasetBadge.textContent = badgeText;
  el.datasetBadge.classList.toggle('is-custom', info.isCustom);

  el.revertHostedBtn.hidden = !info.isCustom;

  const sizeInfo = info.sourceSize ? ` (${formatBytes(info.sourceSize)})` : '';
  const parseInfo = info.parseMs ? ` indexed in ${Math.round(info.parseMs)} ms` : '';
  el.sourceFooter.textContent = '';
  el.sourceFooter.append(
    `Loaded ${numberFmt.format(info.count)} records from `,
    Object.assign(document.createElement('code'), { textContent: info.sourceName }),
    `${sizeInfo} —${parseInfo}. Runs 100% locally in your browser.`
  );
}

const CHIP_LABELS = {
  q: 'Search',
  bank: 'Bank',
  state: 'State',
  bsr: 'BSR',
  ifsc: 'IFSC',
  pin: 'PIN',
  city: 'City',
  district: 'District',
  address: 'Address',
  cppc: 'CPPC',
  remarks: 'Remarks',
  hasRemarks: 'Has remarks'
};

function renderActiveChips() {
  el.activeChips.textContent = '';
  const frag = document.createDocumentFragment();
  for (const [key, label] of Object.entries(CHIP_LABELS)) {
    const val = state[key];
    if (!val) continue;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'filter-chip';
    btn.dataset.clearKey = key;
    const textVal = key === 'hasRemarks' ? 'Yes' : val;
    btn.textContent = `${label}: ${textVal} ×`;
    btn.setAttribute('aria-label', `Remove ${label} filter ${textVal}`);
    frag.appendChild(btn);
  }
  el.activeChips.appendChild(frag);
}

function syncSortHeaders() {
  const headers = el.resultsTable.tHead.rows[0].cells;
  for (const th of headers) {
    if (th.dataset.sort && th.dataset.sort === state.sortBy) {
      th.setAttribute('aria-sort', state.sortDir);
    } else {
      th.removeAttribute('aria-sort');
    }
  }
}

async function copyText(text, triggerEl, label) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Fallback for restricted contexts
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  if (triggerEl) {
    const orig = triggerEl.textContent;
    triggerEl.classList.add('copied');
    triggerEl.textContent = 'Copied!';
    setTimeout(() => {
      triggerEl.classList.remove('copied');
      triggerEl.textContent = orig;
    }, 1100);
  }
  announce(`Copied ${label} ${text} to clipboard`, 50);
}

function combineAddress(addr1, addr2) {
  if (!addr1) return addr2 || '';
  if (!addr2) return addr1;
  return `${addr1} ${addr2}`;
}

function renderTableRows(rows) {
  el.resultsBody.textContent = '';
  const frag = document.createDocumentFragment();

  for (const row of rows) {
    const tr = document.createElement('tr');

    // Col 1: BSR Code (sticky row header)
    const th = document.createElement('th');
    th.scope = 'row';
    const bsrWrap = document.createElement('span');
    bsrWrap.className = 'code-cell';

    const bsrBtn = document.createElement('button');
    bsrBtn.type = 'button';
    bsrBtn.className = 'code-copy';
    bsrBtn.textContent = row.bsr;
    bsrBtn.dataset.copy = row.bsr;
    bsrBtn.dataset.copyLabel = 'BSR code';
    bsrBtn.setAttribute('aria-label', `Copy BSR code ${row.bsr}`);
    bsrWrap.appendChild(bsrBtn);

    const detailBtn = document.createElement('button');
    detailBtn.type = 'button';
    detailBtn.className = 'detail-btn';
    detailBtn.textContent = 'Details';
    detailBtn.dataset.rowId = String(row.id);
    detailBtn.setAttribute('aria-label', `View full details for BSR ${row.bsr}`);
    bsrWrap.appendChild(detailBtn);

    th.appendChild(bsrWrap);
    tr.appendChild(th);

    // Col 2: Bank
    const tdBank = document.createElement('td');
    tdBank.className = 'bank-cell';
    tdBank.textContent = row.bank;
    tr.appendChild(tdBank);

    // Col 3: IFSC
    const tdIfsc = document.createElement('td');
    if (row.ifsc) {
      const ifscBtn = document.createElement('button');
      ifscBtn.type = 'button';
      ifscBtn.className = 'code-copy';
      ifscBtn.textContent = row.ifsc;
      ifscBtn.dataset.copy = row.ifsc;
      ifscBtn.dataset.copyLabel = 'IFSC code';
      ifscBtn.setAttribute('aria-label', `Copy IFSC code ${row.ifsc}`);
      tdIfsc.appendChild(ifscBtn);
    } else {
      tdIfsc.className = 'empty-cell';
      tdIfsc.textContent = '—';
    }
    tr.appendChild(tdIfsc);

    // Col 4: City
    const tdCity = document.createElement('td');
    tdCity.className = 'city-cell';
    tdCity.textContent = row.city || '—';
    tr.appendChild(tdCity);

    // Col 5: District
    const tdDist = document.createElement('td');
    tdDist.className = 'district-cell';
    tdDist.textContent = row.district || '—';
    tr.appendChild(tdDist);

    // Col 6: State
    const tdState = document.createElement('td');
    tdState.className = 'state-cell';
    tdState.textContent = row.state || '—';
    tr.appendChild(tdState);

    // Col 7: PIN
    const tdPin = document.createElement('td');
    tdPin.className = 'mono';
    tdPin.textContent = row.pin || '—';
    tr.appendChild(tdPin);

    // Col 8: Address
    const tdAddr = document.createElement('td');
    tdAddr.className = 'address-cell';
    const fullAddr = combineAddress(row.addr1, row.addr2);
    tdAddr.textContent = fullAddr || '—';
    if (fullAddr) tdAddr.title = fullAddr;
    tr.appendChild(tdAddr);

    // Col 9: CPPC
    const tdCppc = document.createElement('td');
    tdCppc.className = 'mono';
    tdCppc.textContent = row.cppc || '—';
    tr.appendChild(tdCppc);

    // Col 10: Remarks
    const tdRem = document.createElement('td');
    tdRem.className = 'remarks-cell';
    tdRem.textContent = row.remarks || '—';
    if (row.remarks) tdRem.title = row.remarks;
    tr.appendChild(tdRem);

    frag.appendChild(tr);
  }

  el.resultsBody.appendChild(frag);
}

function renderPagination(res) {
  state.totalMatches = res.total;
  state.totalPages = res.totalPages;
  state.page = res.page;

  const isFiltered = res.total !== state.totalRecords;
  el.matchSummary.textContent = isFiltered
    ? `${numberFmt.format(res.total)} of ${numberFmt.format(state.totalRecords)} branches`
    : `${numberFmt.format(res.total)} branches`;

  const ms = res.elapsedMs < 1 ? res.elapsedMs.toFixed(2) : res.elapsedMs.toFixed(1);
  el.latencyBadge.textContent = `(${ms} ms)`;

  el.exportCsvBtn.disabled = res.total === 0;
  el.emptyState.hidden = res.total > 0;
  el.resultsTable.parentElement.hidden = res.total === 0;

  if (res.total > 0) {
    el.paginationBar.hidden = false;
    el.paginationInfo.textContent = `Showing ${numberFmt.format(res.start + 1)}–${numberFmt.format(res.end)} of ${numberFmt.format(res.total)}`;
    el.pageIndicator.textContent = `Page ${numberFmt.format(res.page)} of ${numberFmt.format(res.totalPages)}`;
    el.pageFirst.disabled = res.page <= 1;
    el.pagePrev.disabled = res.page <= 1;
    el.pageNext.disabled = res.page >= res.totalPages;
    el.pageLast.disabled = res.page >= res.totalPages;
  } else {
    el.paginationBar.hidden = true;
  }
}

async function runQuery({ announceResult = false, announceMessage = '' } = {}) {
  if (!state.ready) return;
  const seq = ++latestQuerySeq;
  renderActiveChips();
  writeStateToUrl();

  const res = await callWorker('query', {
    q: state.q,
    bank: state.bank,
    state: state.state,
    bsr: state.bsr,
    ifsc: state.ifsc,
    pin: state.pin,
    city: state.city,
    district: state.district,
    address: state.address,
    cppc: state.cppc,
    remarks: state.remarks,
    hasRemarks: state.hasRemarks,
    sortBy: state.sortBy,
    sortDir: state.sortDir,
    page: state.page,
    pageSize: state.pageSize
  });

  if (seq !== latestQuerySeq) return;

  renderTableRows(res.rows);
  renderPagination(res);

  if (announceMessage) {
    announce(announceMessage, 50);
  } else if (announceResult) {
    announce(`${numberFmt.format(res.total)} matching branches`, 350);
  }
}

function scheduleQuery() {
  state.page = 1;
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    runQuery({ announceResult: true });
  }, 60);
}

function resetAllFilters() {
  state.q = '';
  state.bank = '';
  state.state = '';
  state.bsr = '';
  state.ifsc = '';
  state.pin = '';
  state.city = '';
  state.district = '';
  state.address = '';
  state.cppc = '';
  state.remarks = '';
  state.hasRemarks = false;
  state.sortBy = 'relevance';
  state.sortDir = 'ascending';
  state.page = 1;
  syncInputsFromState();
  runQuery({ announceMessage: 'All filters cleared' });
  el.q.focus();
}

function sortByColumn(button) {
  const th = button.closest('th');
  if (!th || !th.dataset.sort) return;
  const col = th.dataset.sort;
  const nextDir = th.getAttribute('aria-sort') === 'ascending' ? 'descending' : 'ascending';

  state.sortBy = col;
  state.sortDir = nextDir;
  state.page = 1;
  syncSortHeaders();

  const label = button.textContent.trim();
  runQuery({
    announceMessage: `Sorted by ${label}, ${nextDir}, ${numberFmt.format(state.totalMatches)} branches`
  });
}

async function openDetailDialog(rowIndex) {
  const row = await callWorker('getRow', { index: rowIndex });
  if (!row) return;
  currentDetailRow = row;

  el.detailTitle.textContent = `${row.bank} — BSR ${row.bsr}`;
  el.detailBody.textContent = '';

  const dl = document.createElement('dl');
  dl.className = 'detail-list';

  const items = [
    ['BSR Code', row.bsr, true, 'BSR code'],
    ['Bank', row.bank, false],
    ['IFSC Code', row.ifsc || '—', Boolean(row.ifsc), 'IFSC code'],
    ['CPPC / Link BSR', row.cppc || '—', Boolean(row.cppc), 'CPPC code'],
    ['City / Town', row.city || '—', false],
    ['District', row.district || '—', false],
    ['State / UT', row.state || '—', false],
    ['PIN Code', row.pin || '—', Boolean(row.pin), 'PIN code'],
    ['Address Line 1', row.addr1 || '—', false],
    ['Address Line 2', row.addr2 || '—', false],
    ['Remarks', row.remarks || '—', false]
  ];

  for (const [label, value, copyable, copyLabel] of items) {
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');

    const span = document.createElement('span');
    span.textContent = value;
    if (copyable) span.className = 'mono';
    dd.appendChild(span);

    if (copyable) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'detail-btn';
      btn.textContent = 'Copy';
      btn.setAttribute('aria-label', `Copy ${copyLabel} ${value}`);
      btn.addEventListener('click', () => copyText(value, btn, copyLabel));
      dd.appendChild(btn);
    }

    dl.appendChild(dt);
    dl.appendChild(dd);
  }

  el.detailBody.appendChild(dl);
  el.detailDialog.showModal();
}

function setUpdateStatus(message, kind = '') {
  el.updateStatus.hidden = !message;
  el.updateStatus.textContent = message;
  el.updateStatus.className = `update-status${kind ? ` is-${kind}` : ''}`;
}

async function handleUploadedFile(file) {
  if (!file) return;
  setUpdateStatus(`Reading and indexing ${file.name} (${formatBytes(file.size)})…`);
  try {
    const buffer = await file.arrayBuffer();
    lastUploadedBuffer = buffer.slice(0);
    const info = await callWorker(
      'loadCustom',
      {
        buffer,
        name: file.name,
        persist: el.persistLocal.checked
      },
      [buffer]
    );
    populateFacets(info.facets);
    updateDatasetMetadata(info);
    state.page = 1;
    await runQuery({ announceMessage: `Loaded ${numberFmt.format(info.count)} branches from ${file.name}` });

    setUpdateStatus(
      `Loaded ${numberFmt.format(info.count)} branches from ${file.name} in ${Math.round(info.parseMs)} ms.`,
      'success'
    );
    el.downloadGzBtn.hidden = false;
  } catch (err) {
    lastUploadedBuffer = null;
    el.downloadGzBtn.hidden = true;
    setUpdateStatus(`Failed to load file: ${err.message}`, 'error');
  }
}

async function downloadCompressedGz() {
  if (!lastUploadedBuffer) return;
  el.downloadGzBtn.disabled = true;
  const orig = el.downloadGzBtn.textContent;
  el.downloadGzBtn.textContent = 'Compressing…';
  try {
    const copy = lastUploadedBuffer.slice(0);
    const { buffer } = await callWorker('compressFile', { buffer: copy }, [copy]);
    const blob = new Blob([buffer], { type: 'application/gzip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'bnk_pay_dir.txt.gz';
    a.click();
    URL.revokeObjectURL(url);
    setUpdateStatus(`Downloaded bnk_pay_dir.txt.gz (${formatBytes(buffer.byteLength)}).`, 'success');
  } catch (err) {
    setUpdateStatus(`Compression failed: ${err.message}`, 'error');
  } finally {
    el.downloadGzBtn.disabled = false;
    el.downloadGzBtn.textContent = orig;
  }
}

async function exportFilteredCsv() {
  el.exportCsvBtn.disabled = true;
  const orig = el.exportCsvBtn.textContent;
  el.exportCsvBtn.textContent = 'Exporting…';
  try {
    const { csv, exported, truncated } = await callWorker('exportCsv', { maxRows: 50000 });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'bsr-codes.csv';
    a.click();
    URL.revokeObjectURL(url);
    const note = truncated
      ? `Exported first ${numberFmt.format(exported)} matching rows to CSV`
      : `Exported ${numberFmt.format(exported)} matching rows to CSV`;
    announce(note, 50);
  } finally {
    el.exportCsvBtn.disabled = state.totalMatches === 0;
    el.exportCsvBtn.textContent = orig;
  }
}

function wireEvents() {
  // Prevent page reload on form submit; run immediately
  el.searchForm.addEventListener('submit', (e) => {
    e.preventDefault();
    state.page = 1;
    runQuery({ announceResult: true });
  });

  // IME-safe Enter handling on search inputs
  el.searchForm.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.isComposing) {
      e.preventDefault();
    }
  });

  // Text inputs (debounced)
  const textBindings = [
    ['q', el.q],
    ['bsr', el.bsr],
    ['ifsc', el.ifsc],
    ['pin', el.pin],
    ['city', el.city],
    ['district', el.district],
    ['address', el.address],
    ['cppc', el.cppc],
    ['remarks', el.remarks]
  ];

  for (const [key, input] of textBindings) {
    input.addEventListener('input', () => {
      state[key] = input.value;
      scheduleQuery();
    });
  }

  // Immediate select & checkbox filters
  el.bank.addEventListener('change', () => {
    state.bank = el.bank.value;
    state.page = 1;
    runQuery({ announceResult: true });
  });

  el.state.addEventListener('change', () => {
    state.state = el.state.value;
    state.page = 1;
    runQuery({ announceResult: true });
  });

  el.hasRemarks.addEventListener('change', () => {
    state.hasRemarks = el.hasRemarks.checked;
    state.page = 1;
    runQuery({ announceResult: true });
  });

  // Quick example chips
  for (const chip of document.querySelectorAll('.example-chip')) {
    chip.addEventListener('click', () => {
      state.q = chip.dataset.example || '';
      el.q.value = state.q;
      state.page = 1;
      runQuery({ announceResult: true });
      el.q.focus();
    });
  }

  // Toggle field filters drawer
  el.toggleFiltersBtn.addEventListener('click', () => {
    const expanded = el.toggleFiltersBtn.getAttribute('aria-expanded') === 'true';
    el.toggleFiltersBtn.setAttribute('aria-expanded', String(!expanded));
    el.featureFilters.hidden = expanded;
  });

  // Clear buttons
  el.clearAllBtn.addEventListener('click', resetAllFilters);
  el.emptyResetBtn.addEventListener('click', resetAllFilters);

  // Active filter chip removal
  el.activeChips.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-clear-key]');
    if (!btn) return;
    const key = btn.dataset.clearKey;
    state[key] = key === 'hasRemarks' ? false : '';
    state.page = 1;
    syncInputsFromState();
    runQuery({ announceResult: true });
  });

  // Sortable table via Invoker Commands API + feature-detected click fallback
  el.resultsTable.addEventListener('command', (event) => {
    if (event.command === '--sort' && event.source) {
      sortByColumn(event.source);
    }
  });

  if (!('commandForElement' in HTMLButtonElement.prototype)) {
    for (const btn of el.resultsTable.tHead.querySelectorAll('button[command="--sort"]')) {
      btn.addEventListener('click', () => sortByColumn(btn));
    }
  }

  // Delegated Copy and Details buttons in tbody
  el.resultsBody.addEventListener('click', (e) => {
    const copyBtn = e.target.closest('button[data-copy]');
    if (copyBtn) {
      copyText(copyBtn.dataset.copy, copyBtn, copyBtn.dataset.copyLabel || 'value');
      return;
    }
    const detailBtn = e.target.closest('button[data-row-id]');
    if (detailBtn) {
      openDetailDialog(Number(detailBtn.dataset.rowId));
    }
  });

  // Pagination
  el.pageSize.addEventListener('change', () => {
    state.pageSize = Number(el.pageSize.value) || 50;
    state.page = 1;
    runQuery({ announceResult: true });
  });

  el.pageFirst.addEventListener('click', () => { state.page = 1; runQuery(); });
  el.pagePrev.addEventListener('click', () => { state.page = Math.max(1, state.page - 1); runQuery(); });
  el.pageNext.addEventListener('click', () => { state.page = Math.min(state.totalPages, state.page + 1); runQuery(); });
  el.pageLast.addEventListener('click', () => { state.page = state.totalPages; runQuery(); });

  // Export CSV
  el.exportCsvBtn.addEventListener('click', exportFilteredCsv);

  // Global keyboard shortcuts
  document.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (el.detailDialog.open || el.updateDialog.open) return;

    if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      const tag = document.activeElement?.tagName;
      if (tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
        e.preventDefault();
        el.q.focus();
        el.q.select();
      }
    } else if (e.key === 'Escape' && document.activeElement === el.q && el.q.value) {
      state.q = '';
      el.q.value = '';
      state.page = 1;
      runQuery({ announceMessage: 'Search cleared' });
    }
  });

  // Dialog close buttons & backdrop click
  for (const btn of document.querySelectorAll('[data-close]')) {
    btn.addEventListener('click', () => {
      const dlg = document.getElementById(btn.dataset.close);
      if (dlg && dlg.open) dlg.close();
    });
  }

  for (const dlg of [el.detailDialog, el.updateDialog]) {
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg) dlg.close();
    });
  }

  // Detail modal copy summary
  el.detailCopyAll.addEventListener('click', () => {
    if (!currentDetailRow) return;
    const r = currentDetailRow;
    const lines = [
      `BSR Code: ${r.bsr}`,
      `Bank: ${r.bank}`,
      `IFSC: ${r.ifsc || 'N/A'}`,
      `City: ${r.city}`,
      `District: ${r.district}`,
      `State: ${r.state}`,
      `PIN: ${r.pin}`,
      `Address: ${combineAddress(r.addr1, r.addr2)}`,
      `CPPC / Link BSR: ${r.cppc}`
    ];
    if (r.remarks) lines.push(`Remarks: ${r.remarks}`);
    copyText(lines.join('\n'), el.detailCopyAll, 'branch summary');
  });

  // Update Data modal
  const openUpdate = () => {
    setUpdateStatus('');
    el.updateDialog.showModal();
  };
  el.openUpdateBtn.addEventListener('click', openUpdate);
  el.errorOpenUpdateBtn.addEventListener('click', openUpdate);

  el.fileInput.addEventListener('change', () => {
    const file = el.fileInput.files?.[0];
    if (file) handleUploadedFile(file);
  });

  el.dropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    el.dropzone.classList.add('is-dragover');
  });

  el.dropzone.addEventListener('dragleave', () => {
    el.dropzone.classList.remove('is-dragover');
  });

  el.dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    el.dropzone.classList.remove('is-dragover');
    const file = e.dataTransfer?.files?.[0];
    if (file) handleUploadedFile(file);
  });

  el.downloadGzBtn.addEventListener('click', downloadCompressedGz);

  el.revertHostedBtn.addEventListener('click', async () => {
    setUpdateStatus('Reloading hosted dataset…');
    try {
      const info = await callWorker('resetToHosted');
      lastUploadedBuffer = null;
      el.downloadGzBtn.hidden = true;
      populateFacets(info.facets);
      updateDatasetMetadata(info);
      state.page = 1;
      await runQuery({ announceMessage: 'Reverted to hosted dataset' });
      setUpdateStatus(`Reverted to hosted ${info.sourceName} (${numberFmt.format(info.count)} branches).`, 'success');
    } catch (err) {
      setUpdateStatus(`Could not reload hosted dataset: ${err.message}`, 'error');
    }
  });
}

async function init() {
  readStateFromUrl();
  // Collapse field filters by default on small viewports unless a field filter is active in URL
  const hasFieldFilter = Boolean(
    state.bank || state.state || state.bsr || state.ifsc || state.pin ||
    state.city || state.district || state.address || state.cppc || state.remarks || state.hasRemarks
  );
  if (window.matchMedia('(max-width: 720px)').matches && !hasFieldFilter) {
    el.featureFilters.hidden = true;
    el.toggleFiltersBtn.setAttribute('aria-expanded', 'false');
  }

  wireEvents();

  try {
    const info = await callWorker('init');
    populateFacets(info.facets);
    syncInputsFromState();
    updateDatasetMetadata(info);
    await runQuery();
  } catch (err) {
    const isFileProtocol = window.location.protocol === 'file:';
    const hint = isFileProtocol
      ? 'Browsers block automatic fetch() over file://. Serve this folder with a static server (e.g. python3 -m http.server) or click "Load local bnk_pay_dir.txt" to open the file directly.'
      : `Could not load hosted BSR file (${err.message}). You can still load a local bnk_pay_dir.txt file directly.`;
    showLoadError(hint);
  }
}

init();
