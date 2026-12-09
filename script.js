/* ============================================================
   PHẦN MỀM KIỂM PHIẾU ĐA NĂNG
   V9: Báo cáo, in ấn, nhật ký, phân quyền, khóa kết quả và tự lưu sau mỗi phiếu và thao tác nhập phiếu.
   JSON là bản sao lưu độc lập, vẫn cần xuất định kỳ.
   ============================================================ */

let state = {
  title: "",
  numberToElect: 1,
  mode: "general", eligible: "", issued: "", received: "",
  candidates: [], // { id, name }
  ballots: [], // { id, seq, marks: { candidateId: true } }

};

let sessionLoggedIn = false;

let draftMarks = {};
let draftReason = "";
let pendingSTT = "";
function resetDraft() { draftMarks = {}; draftReason = ""; pendingSTT = ""; }
let setupReady = false;
let idCounter = 1;
const nextId = () => idCounter++;

/* ---------------- Helpers ---------------- */
function el(sel, root = document) {
  return root.querySelector(sel);
}
function els(sel, root = document) {
  return Array.from(root.querySelectorAll(sel));
}
function escapeHtml(str) {
  return String(str).replace(
    /[&<>"']/g,
    (s) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[s],
  );
}
function dateStamp() {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}`;
}
function downloadBlob(content, filename, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/* ================= V7: LOCAL RECOVERY ================= */
const AUTO_KEY = "kiem-phieu-pro-v8:" + kpWebPath;
let knownSnapshot = null;
let autoOK = false;
let autoBlocked = false;
let recoveryCorrupt = false;
let recoveryMessage = "";
function dataPayload() {
  const { title, numberToElect, candidates, ballots, mode, eligible, issued, received } = state;
  return { title, numberToElect, candidates, ballots, mode, eligible, issued, received, ...(state.reportMeta ? {reportMeta:state.reportMeta} : {}) };
}
function autoStatus(message, ok) {
  autoOK = ok;
  for (const id of ["#autoSaveStatus", "#autoSaveDetail"]) {
    const node = el(id);
    if (node) { node.textContent = message; node.dataset.ok = String(ok); }
  }
}
function persistSession() {
  if (!setupReady && (state.candidates.length || state.ballots.length)) {
    autoStatus("Thiết lập chưa lưu – nhấn Lưu thiết lập trước khi đóng.", false); return false;
  }
  try {
    if (autoBlocked) throw new Error("blocked");
    if (kpStorage.getItem(AUTO_KEY) !== knownSnapshot) {
      autoBlocked = true;
      throw new Error("conflict");
    }
    auditChanges();
    const snap = { version: 2, savedAt: new Date().toISOString(), data: dataPayload(), setupReady,
      draft: { marks: draftMarks, reason: draftReason, pending: pendingSTT }, audit: auditLog, finalLock };
    snap.integrity = sha256(JSON.stringify(snap));
    const raw = JSON.stringify(snap);
    kpStorage.setItem(AUTO_KEY, raw);
    if (kpStorage.getItem(AUTO_KEY) !== raw) throw new Error("verify");
    knownSnapshot = raw;
    autoStatus(`Đã tự lưu ${state.ballots.length} phiếu · ${new Date(snap.savedAt).toLocaleTimeString("vi-VN")}`, true);
    return true;
  } catch (err) {
    autoStatus(autoBlocked ? "Cảnh báo: dữ liệu cục bộ xung đột hoặc không đọc được. Hãy xuất JSON; không mở nhiều cửa sổ." : "Tự lưu thất bại! Hãy xuất JSON ngay trước khi đóng.", false);
    return false;
  }
}
function checkedData(d, ready) {
  if (!d || !Array.isArray(d.candidates) || !Array.isArray(d.ballots) || !Number.isSafeInteger(d.numberToElect)) throw new Error("data");
  const candidates = d.candidates.map(c => {
    if (!c || !Number.isSafeInteger(c.id) || c.id < 1 || typeof c.name !== "string" || !c.name.trim()) throw new Error("candidate");
    return {id:c.id, name:c.name};
  });
  const ids = new Set(candidates.map(c=>String(c.id)));
  if (ids.size !== candidates.length || d.numberToElect<1 || (ready && d.numberToElect>candidates.length) || (!ready && (candidates.length || d.ballots.length))) throw new Error("setup");
  const mode = d.mode === "party" ? "party" : "general";
  const eligible=d.eligible ?? "", issued=d.issued ?? "", received=d.received ?? "";
  if (mode === "party" && ready && (! [eligible,issued,received].every(Number.isSafeInteger) || eligible<1 || issued<0 || issued>eligible || received<0 || received>issued || d.numberToElect>=candidates.length || d.ballots.length>received)) throw new Error("party");
  const used = new Set(ids);
  const ballots=d.ballots.map((b,i)=>{
    if (!b || !Number.isSafeInteger(b.id) || b.id<1 || used.has(String(b.id)) || b.seq!==i+1 || !b.marks || typeof b.marks!=="object" || Array.isArray(b.marks) || (b.reason!=null && typeof b.reason!=="string")) throw new Error("ballot");
    used.add(String(b.id));
    return {id:b.id,seq:i+1,marks:checkedMarks(b.marks,ids),reason:b.reason||""};
  });
  const reportMeta = d.reportMeta;
  if(reportMeta!==undefined && (!reportMeta || typeof reportMeta!=="object" || Array.isArray(reportMeta) || Object.keys(reportMeta).some(k=>!['parent','unit','place','date','start','end','chair','secretary','members'].includes(k)) || Object.values(reportMeta).some(v=>typeof v!=="string"||v.length>3000))) throw Error("reportMeta");
  return {title:typeof d.title==="string"?d.title:"", numberToElect:d.numberToElect, candidates, ballots, mode, eligible, issued, received,...(reportMeta?{reportMeta}: {})};
}
function checkedMarks(m, ids) {
  if (!m || typeof m!=="object" || Array.isArray(m)) throw new Error("marks");
  const marks={};
  for (const [id,v] of Object.entries(m)) {
    if (!ids.has(id) || typeof v!=="boolean") throw new Error("mark");
    if (v) marks[id]=true;
  }
  return marks;
}
function installData(d, ready, draft={marks:{},reason:"",pending:""}) {
  const marks = checkedMarks(draft.marks,new Set(d.candidates.map(c=>String(c.id))));
  if (typeof draft.reason!=="string" || typeof draft.pending!=="string") throw new Error("draft");
  state={...d};
  idCounter=1; for(const item of [...state.candidates,...state.ballots]) idCounter=Math.max(idCounter,item.id+1);
  setupReady=ready;
  draftMarks=marks; draftReason=draft.reason; pendingSTT=draft.pending;
}
function restoreSession() {
  try {
    knownSnapshot=kpStorage.getItem(AUTO_KEY);
    if (knownSnapshot===null) { autoStatus("Chưa có phiên tự lưu. Lưu thiết lập để bắt đầu.",true); return; }
    const snap=JSON.parse(knownSnapshot);
    if (snap.version!==2 || typeof snap.setupReady!=="boolean" || !Number.isFinite(Date.parse(snap.savedAt))) throw new Error("snapshot");
    validateEnvelope(snap);
    installData(checkedData(snap.data,snap.setupReady),snap.setupReady,snap.draft);
    auditLog=snap.audit; finalLock=snap.finalLock; baseline=committedSnapshot();
    if (setupReady) recoveryMessage=`Đã khôi phục ${state.ballots.length} phiếu từ ${new Date(snap.savedAt).toLocaleString("vi-VN")}. Phiếu đang nhập (nếu có) được giữ riêng, chưa tính kết quả.`;
    autoStatus(recoveryMessage || "Không có cuộc bầu cử đang lưu.",true);
  } catch(err) {
    autoBlocked=true; recoveryCorrupt=knownSnapshot!==null;
    autoStatus("Không khôi phục được dữ liệu tự lưu. Hãy mở bản JSON đã sao lưu; không ghi đè dữ liệu lỗi.",false);
  }
}
window.addEventListener("storage", e=>{
  if (e.key===AUTO_KEY || e.key===null) {
    autoBlocked=true;
    autoStatus("Phát hiện dữ liệu thay đổi từ cửa sổ khác. Hãy xuất JSON và chỉ dùng một cửa sổ kiểm phiếu.",false);
  }
});

/* ---------------- Tabs ---------------- */
els(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => switchTab(btn.dataset.tab));
});
function switchTab(tab) {
  els(".tab-btn").forEach((b) =>
    b.classList.toggle("active", b.dataset.tab === tab),
  );
  els(".panel").forEach((p) =>
    p.classList.toggle("active", p.id === "panel-" + tab),
  );
  if (tab === "ballot") { renderCurrentBallotCard(); focusSTT(); }
  if (tab === "results") renderResults();
  if (tab === "audit") renderAudit();
  if (tab === "reports" && typeof renderReportDashboard === "function") renderReportDashboard();
  applyPermissions();
}

/* ================= TAB 1: SETUP ================= */
function renderCandidateList() {
  syncCandidateCount();
  const wrap = el("#candidateList");
  wrap.innerHTML = "";
  state.candidates.forEach((c, i) => {
    const row = document.createElement("div");
    row.className = "candidate-row";
    row.innerHTML = `
      <span class="cand-index">${i + 1}</span>
      <input type="text" value="${escapeHtml(c.name)}" data-id="${c.id}" placeholder="Tên ứng cử viên">
      <button type="button" title="Xoá" data-id="${c.id}">&times;</button>
    `;
    wrap.appendChild(row);
  });
  els("#candidateList input").forEach((inp) => {
    inp.addEventListener("input", () => {
      const c = state.candidates.find((x) => x.id == inp.dataset.id);
      if (c) { c.name = inp.value; setupReady=false; syncCandidateCount(); }
    });
  });
  els("#candidateList button").forEach((btn) => {
    btn.addEventListener("click", () => {
      setupReady=false;
      state.candidates = state.candidates.filter((x) => x.id != btn.dataset.id);
      renderCandidateList();
    });
  });
}

el("#btnAddCandidate").addEventListener("click", () => {
  setupReady=false;
  state.candidates.push({ id: nextId(), name: "" });
  renderCandidateList();
  const inputs = els("#candidateList input");
  if (inputs.length) inputs[inputs.length - 1].focus();
});

el("#btnBulkImport").addEventListener("click", () => {
  const raw = el("#bulkCandidateInput").value;
  const names = raw
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!names.length) return;
  setupReady=false;
  names.forEach((n) => state.candidates.push({ id: nextId(), name: n }));
  el("#bulkCandidateInput").value = "";
  renderCandidateList();
});

function syncCandidateCount() {
  if (!setupReady && state.candidates.length) autoStatus("Thiết lập chưa lưu – nhấn Lưu thiết lập.",false);
  const n=state.candidates.filter(c=>c.name.trim()).length;
  const party=el("#electionMode").value==="party";
  const max=party ? Math.max(0,n-1):n;
  el("#candidateCountHint").textContent=`Số ứng viên có tên: ${n}. `+(max>0?`Số người cần bầu: từ 1 đến ${max}.` : "Hãy nhập danh sách ứng viên.")+(party?" Chế độ Đảng hiện chỉ hỗ trợ danh sách có số dư.":"");
  el("#inputNumberToElect").max=String(max);
  el("#btnElectAll").hidden=party;
  el("#btnElectAll").disabled=party||n===0||state.ballots.length>0;
}
function syncModeFields() { el("#partyFields").hidden = el("#electionMode").value !== "party"; syncCandidateCount(); }
el("#btnElectAll").addEventListener("click",()=>{
  if(state.ballots.length || el("#electionMode").value!=="general") return;
  const n=state.candidates.filter(c=>c.name.trim()).length;
  if(n>0){el("#inputNumberToElect").value=n;setupReady=false;}
});
el("#electionMode").addEventListener("change", syncModeFields);
["#electionMode","#inputElectionTitle","#inputNumberToElect","#eligibleCount","#issuedCount","#receivedCount"].forEach(id=>el(id).addEventListener("input",()=>{setupReady=false; autoStatus("Thiết lập chưa lưu – nhấn Lưu thiết lập.",false);}));
el("#presetParty").addEventListener("click", () => {
  if (state.ballots.length) return;
  setupReady=false;
  el("#electionMode").value = "party";
  syncModeFields();
  el("#inputNumberToElect").focus();
});
function lockSetup() {
  const locked = state.ballots.length > 0 || !!finalLock || !can("admin") || autoBlocked;
  els("#panel-setup input, #panel-setup select, #panel-setup textarea, #panel-setup button").forEach(x => x.disabled = locked);
  syncCandidateCount();
  if (locked) el("#setupSaveNote").textContent = "Đã khóa thiết lập vì đã nhập phiếu.";
}
el("#btnSaveSetup").addEventListener("click", () => {
  if (!can("admin") || finalLock || state.ballots.length) return;
  const note = el("#setupSaveNote");
  const mode = el("#electionMode").value;
  const k = Number(el("#inputNumberToElect").value);
  const candidates = state.candidates.filter(c => c.name.trim());
  const eligible = Number(el("#eligibleCount").value), issued = Number(el("#issuedCount").value), received = Number(el("#receivedCount").value);
  function fail(msg) { note.style.color = "var(--bad)"; note.textContent = msg; }
  if (!Number.isInteger(k) || k < 1 || k > candidates.length) return fail("Số người cần bầu phải từ 1 đến số ứng viên.");
  if (mode === "party") {
    if (candidates.length <= k) return fail("Chế độ này chỉ hỗ trợ danh sách có số dư. Danh sách không số dư cần mẫu phiếu đồng ý/không đồng ý riêng.");
    if (["#eligibleCount","#issuedCount","#receivedCount"].some(id=>el(id).value.trim()==="") || ![eligible, issued, received].every(Number.isInteger) || eligible < 1 || issued < 0 || issued > eligible || received < 0 || received > issued) return fail("Kiểm tra số liệu: 0 ≤ thu về ≤ phát ra ≤ số đảng viên tính kết quả.");
  }
  Object.assign(state, {title: el("#inputElectionTitle").value.trim(), numberToElect:k, candidates, mode, eligible, issued, received, reportMeta:readReportMeta()});
  resetDraft(); setupReady=true;
  note.style.color = "var(--ok)"; note.textContent = "Đã lưu thiết lập.";
  updateHeader(); renderCandidateList(); persistSession(); switchTab("ballot");
});

function updateHeader() {
  el("#electionTitleDisplay").textContent = state.title
    ? `${state.title} · Bầu ${state.numberToElect} người`
    : "Chưa thiết lập cuộc bầu cử";
}

/* ================= TAB 2: BALLOT ENTRY ================= */
function isQuickMode() { return state.candidates.length > 0 && state.candidates.length <= 9; }
function renderCurrentBallotCard() {
  const wrap = el("#currentBallotCard");
  const quick = isQuickMode();
  renderLastSaved();
  el("#ballotModeHint").innerHTML = !setupReady ? "Lưu thiết lập để tự động chọn chế độ nhập." : quick ? "<strong>Chế độ nhanh (1–9 ứng viên)</strong>: nhấn phím số để chọn/bỏ chọn, <kbd>Enter</kbd> để lưu phiếu." : "<strong>Chế độ STT (từ 10 ứng viên)</strong>: nhập một hoặc nhiều STT, <kbd>Enter</kbd> để đánh dấu, <kbd>F2</kbd> để lưu phiếu.";
  if (finalLock || (sessionLoggedIn && !can("write"))) { wrap.innerHTML = `<p class="hint">${finalLock ? "Kết quả đã khóa. Không thể nhập hoặc sửa phiếu." : "Chế độ giám sát: chỉ xem dữ liệu."}</p>`; return; }
  if (!setupReady || state.candidates.length === 0) {
    wrap.innerHTML = `<p class="empty-state">Vui lòng lưu thiết lập danh sách ứng cử viên ở bước 1 trước khi kiểm phiếu.</p>`;
    return;
  }
  if (state.mode === "party" && state.ballots.length >= state.received) {
    wrap.innerHTML = `<p class="hint">Đã nhập đủ ${state.received} phiếu thu về. Đối chiếu bảng kết quả trước khi công bố.</p>`; return;
  }
  const seq = state.ballots.length + 1;
  const count = Object.values(draftMarks).filter(Boolean).length;
  const valid = count >= 1 && count <= state.numberToElect && !draftReason;

  wrap.innerHTML = `
    <h3>Phiếu số ${seq}</h3>
    <div id="draftStatus" class="current-ballot-status ${valid ? "valid" : "invalid"}">
      Đã chọn ${count}/${state.numberToElect} &middot; ${draftReason ? "Không hợp lệ: " + escapeHtml(draftReason) : valid ? "Hợp lệ" : count === 0 ? "Chưa chọn ai" : "Không hợp lệ (chọn quá số người được bầu)"}
    </div>
    ${quick ? `<p class="hint">Nhấn trực tiếp phím 1–${state.candidates.length} để chọn hoặc bỏ chọn. Enter để lưu phiếu.</p>` : `<div class="stt-entry">
      <label class="field" for="sttInput"><span>Nhập số thứ tự ứng viên (1–${state.candidates.length})</span>
      <input id="sttInput" type="text" value="${escapeHtml(pendingSTT)}" autocomplete="off" spellcheck="false" inputmode="text" placeholder="VD: 2 5 8 12 36 67"></label>
      <div class="stt-actions">
        <button class="btn btn-primary" id="btnApplySTT" type="button">Thêm đánh dấu (Enter)</button>
        <button class="btn btn-secondary" id="btnReplaceSTT" type="button">Thay toàn bộ</button>
        <button class="btn btn-secondary" id="btnRemoveSTT" type="button">Bỏ đánh dấu STT</button>
        <button class="btn btn-primary" id="btnCommitTop" type="button">Lưu phiếu (F2)</button>
      </div>
      <p class="hint">Nhập một hoặc nhiều STT, cách nhau bằng dấu cách, dấu phẩy hoặc chấm phẩy. Enter để thêm; F2 để lưu phiếu. STT trùng chỉ tính một lần.</p>
      <p id="sttMessage" role="status" aria-live="polite"></p>
    </div>`}
    <p id="markedSTT" class="marked-stt"></p>
    <p id="markedNames" class="marked-names"></p>
    <div class="cand-check-grid">
      ${state.candidates
        .map(
          (c, i) => `
        <label class="cand-check">
          <input type="checkbox" data-id="${c.id}" ${draftMarks[c.id] ? "checked" : ""}>
          <span class="key-hint">${i + 1}</span>
          <span>${escapeHtml(c.name)}</span>
        </label>
      `,
        )
        .join("")}
    </div>
    <label class="field"><span>Lý do phiếu không hợp lệ khác (nếu có)</span><select id="invalidReason">${["", "Không do ban kiểm phiếu phát", "Bầu người ngoài danh sách", "Có đánh dấu riêng hoặc nhiều loại mực", "Ký tên hoặc viết thêm", "Lý do khác được ban kiểm phiếu xác nhận"].map(r=>`<option value="${escapeHtml(r)}" ${r===draftReason?"selected":""}>${escapeHtml(r||"Không có")}</option>`).join("")}</select></label>
    <div class="current-ballot-actions">
      <button class="btn btn-primary" id="btnCommitBallot" type="button">Lưu phiếu này (${quick ? "Enter" : "F2"})</button>
      <button class="btn btn-secondary" id="btnClearBallot" type="button">Xoá đánh dấu</button>
    </div>
  `;

  els(".cand-check input", wrap).forEach((cb) => {
    cb.addEventListener("change", () => {
      draftMarks[cb.dataset.id] = cb.checked;
      updateDraftView(); persistSession();
    });
  });
  const sttInput = el("#sttInput");
  if (sttInput) {
  sttInput.addEventListener("input", () => { pendingSTT = sttInput.value; showSTTMessage(""); persistSession(); });
  sttInput.addEventListener("keydown", e => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); if (!e.repeat) applySTT("add"); } });
  el("#btnApplySTT").addEventListener("click", () => applySTT("add"));
  el("#btnReplaceSTT").addEventListener("click", () => applySTT("replace"));
  el("#btnRemoveSTT").addEventListener("click", () => applySTT("remove"));
  el("#btnCommitTop").addEventListener("click", commitBallot);
  }
  el("#invalidReason").addEventListener("change", e=>{draftReason=e.target.value; updateDraftView(); persistSession();});
  el("#btnCommitBallot").addEventListener("click", commitBallot);
  el("#btnClearBallot").addEventListener("click", () => {
    resetDraft(); persistSession();
    renderCurrentBallotCard(); focusSTT();
  });
  updateDraftView();
}

function renderLastSaved() {
  const node = el("#lastSavedBallot");
  const b = state.ballots.at(-1);
  if (!b) { node.hidden = true; node.textContent = ""; return; }
  const selected = state.candidates.flatMap((c,i)=>b.marks[c.id] ? [`${i+1}. ${c.name}`] : []);
  const valid = isValid(b);
  node.hidden = false;
  node.className = "last-saved " + (valid ? "valid" : "invalid");
  node.textContent = `Đã lưu phiếu ${b.seq} · ${valid ? "Hợp lệ" : "Không hợp lệ – không cộng phiếu cho ứng viên"} · Bầu ${selected.length} người. STT và tên: ${selected.join("; ") || "Không chọn ai"}. Tổng đã lưu: ${state.ballots.length} phiếu.`;
}
function commitBallot() {
  if (!can("write") || finalLock || autoBlocked) return;
  if (!setupReady || state.candidates.length === 0 || (state.mode === "party" && state.ballots.length >= state.received)) return;
  if (pendingSTT.trim()) { showSTTMessage("Còn STT chưa áp dụng. Nhấn Enter để đánh dấu hoặc xóa ô nhập trước khi lưu.", true); focusSTT(); return; }
  const marks = {};
  Object.keys(draftMarks).forEach((id) => {
    if (draftMarks[id]) marks[id] = true;
  });
  state.ballots.push({ id: nextId(), seq: state.ballots.length + 1, marks, reason: draftReason });
  resetDraft(); persistSession(); lockSetup();
  renderCurrentBallotCard();
  renderBallotTable();
  updateHeaderStatus(); focusSTT();
}

el("#btnNewBallot").addEventListener("click", () => {
  if (pendingSTT.trim() || Object.values(draftMarks).some(Boolean) || draftReason) {
    if (!confirm("Bỏ toàn bộ nội dung phiếu đang nhập?")) return;
  }
  resetDraft(); persistSession(); renderCurrentBallotCard(); focusSTT();
});

function focusSTT() {
  const input = el("#sttInput");
  if (input) input.focus({preventScroll:true});
  else if (el("#btnCommitBallot") && isQuickMode()) el("#currentBallotCard").focus({preventScroll:true});
}
function showSTTMessage(message, error = false) {
  const node = el("#sttMessage");
  if (node) { node.textContent = message; node.style.color = error ? "var(--bad)" : "var(--ok)"; }
}
function updateDraftView() {
  const selected = state.candidates.flatMap((c,i) => draftMarks[c.id] ? [i+1] : []);
  const count = selected.length;
  const valid = count >= 1 && count <= state.numberToElect && !draftReason;
  const status = el("#draftStatus");
  status.className = "current-ballot-status " + (valid ? "valid" : "invalid");
  status.textContent = `Đã chọn ${count}/${state.numberToElect} · ${draftReason ? "Không hợp lệ: " + draftReason : valid ? (count === state.numberToElect ? "Hợp lệ – bầu đủ" : "Hợp lệ – bầu thiếu") : count === 0 ? "Chưa chọn ai" : "Không hợp lệ (chọn quá số người được bầu)"}`;
  el("#markedSTT").textContent = "STT đã chọn: " + (selected.length ? selected.join(", ") : "Chưa chọn");
  el("#markedNames").textContent = selected.map(n=>`${n}. ${state.candidates[n-1].name}`).join("; ");
  els("#currentBallotCard .cand-check input").forEach(cb => { cb.checked = !!draftMarks[cb.dataset.id]; });
}
function applySTT(mode) {
  if (!can("write") || finalLock || autoBlocked) return;
  const raw = pendingSTT.trim();
  if (!raw) { showSTTMessage("Hãy nhập số thứ tự ứng viên.", true); focusSTT(); return; }
  const tokens = raw.split(/[\s,;]+/).filter(Boolean);
  const bad = tokens.filter(t => !/^[0-9]+$/.test(t) || !Number.isSafeInteger(Number(t)) || Number(t)<1 || Number(t)>state.candidates.length);
  if (!tokens.length || bad.length) { showSTTMessage("STT không hợp lệ: " + (bad.join(", ") || raw) + ". Không thay đổi đánh dấu; chỉ nhập số từ 1 đến " + state.candidates.length + ".", true); focusSTT(); return; }
  const nums = [...new Set(tokens.map(Number))];
  if (mode === "replace") draftMarks = {};
  nums.forEach(n => { draftMarks[state.candidates[n-1].id] = mode !== "remove"; });
  pendingSTT = ""; el("#sttInput").value = "";
  updateDraftView(); persistSession();
  showSTTMessage((mode === "remove" ? "Đã bỏ đánh dấu " : mode === "replace" ? "Đã thay danh sách bằng " : "Đã áp dụng ") + nums.length + " STT." + (nums.length < tokens.length ? " STT trùng chỉ tính một lần." : ""));
  focusSTT();
}

document.addEventListener("keydown", e => {
  if (document.querySelector("dialog[open]")) return;
  if (!can("write") || finalLock || autoBlocked || !el("#panel-ballot").classList.contains("active") || !setupReady || !el("#btnCommitBallot") || e.isComposing || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
  if (isQuickMode()) {
    const target = e.target;
    // Do not intercept typing, native select interaction or Enter on other buttons.
    if (target instanceof Element && (target.matches("input:not([type=checkbox]), textarea, select") || target.isContentEditable)) return;
    if (/^[1-9]$/.test(e.key)) {
      e.preventDefault();
      const candidate = state.candidates[Number(e.key)-1];
      if (!e.repeat && candidate) { draftMarks[candidate.id] = !draftMarks[candidate.id]; updateDraftView(); persistSession(); }
    } else if (e.key === "Enter") {
      if (target instanceof Element && target.closest("button, a") && !target.closest("#btnCommitBallot")) return;
      e.preventDefault(); if (!e.repeat) commitBallot();
    }
  } else if (e.key === "F2" && el("#sttInput")) {
    e.preventDefault(); if (!e.repeat) commitBallot();
  }
});

function renderBallotTable() {
  const table = el("#ballotTable");
  const thead = table.querySelector("thead");
  const tbody = table.querySelector("tbody");
  thead.innerHTML = `<tr><th>STT</th><th>Ứng viên được đánh dấu</th><th>Số người được bầu</th><th>Trạng thái</th><th></th></tr>`;
  tbody.innerHTML = "";
  if (state.ballots.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="empty-state">Chưa có phiếu nào được nhập.</td></tr>`;
    return;
  }
  state.ballots.forEach((b) => {
    const names = state.candidates.flatMap((c,i) => b.marks[c.id] ? [`${i+1}. ${escapeHtml(c.name)}`] : []);
    const count = names.length;
    const valid = isValid(b);
    const tr = document.createElement("tr");
    tr.innerHTML = `
      <td>Phiếu ${b.seq}</td>
      <td>${names.length ? names.join(", ") : "<em>(không đánh dấu ai)</em>"}</td>
      <td><strong>Bầu ${count} người</strong></td>
      <td><span class="tag ${valid ? "tag-valid" : "tag-invalid"}">${valid ? "Hợp lệ" : "Không hợp lệ" + (b.reason ? ": " + escapeHtml(b.reason) : "")}</span></td>
      <td>${can("write") && !finalLock ? `<button class="btn btn-secondary row-edit" data-id="${b.id}" type="button">Sửa</button> <button class="row-del" data-id="${b.id}" title="Xoá phiếu">&times;</button>` : "—"}</td>
    `;
    tbody.appendChild(tr);
  });
  els(".row-edit", tbody).forEach(btn=>btn.addEventListener("click",()=>editBallot(Number(btn.dataset.id))));
  els(".row-del", tbody).forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!can("write") || finalLock || autoBlocked) return;
      const actor=activeUser;
      const reason = await kpAskText("Nhập lý do xóa phiếu (bắt buộc):");
      if (!reason || !reason.trim() || !can("write") || activeUser!==actor || finalLock || autoBlocked || !confirm("Xác nhận xóa phiếu này?")) return;
      operationReason=reason.trim();
      state.ballots = state.ballots.filter((b) => b.id != btn.dataset.id);
      state.ballots.forEach((b, i) => (b.seq = i + 1));
      persistSession();
      renderBallotTable();
      updateHeaderStatus(); lockSetup(); renderCurrentBallotCard(); focusSTT();
    });
  });
}

function updateHeaderStatus() {
  const total = state.ballots.length;
  const validCount = state.ballots.filter(isValid).length;
  el("#statusValid").textContent = `${validCount} hợp lệ`;
  el("#statusInvalid").textContent = `${total - validCount} không hợp lệ`;
  el("#statusTotal").textContent = `${total} phiếu`;
}

/* ================= TAB 3: RESULTS ================= */
function isValid(b) {
  const ids = Object.keys(b.marks).filter(id=>b.marks[id]);
  return !b.reason && ids.length >= 1 && ids.length <= state.numberToElect && ids.every(id=>state.candidates.some(c=>String(c.id)===id));
}
function outcome(rows) {
  const threshold = state.mode === "party" ? Math.floor(state.eligible/2)+1 : 1;
  const qualifying = rows.filter(r=>r.votes>=threshold);
  const k=state.numberToElect;
  const cutoff=qualifying[k-1]?.votes;
  const tie=qualifying.length>k && qualifying[k].votes===cutoff;
  const elected=qualifying.filter((r,i)=>tie ? r.votes>cutoff : i<k);
  const pending=tie ? qualifying.filter(r=>r.votes===cutoff) : [];
  return {threshold,elected,pending,missing:k-elected.length,complete:state.mode!=="party" || state.ballots.length===state.received};
}
function resultLabel(r, o) {
  if (!o.complete) return "Đang kiểm phiếu";
  if (o.elected.some(e=>e.id===r.id)) return "Trúng cử (dự kiến)";
  if (o.pending.some(e=>e.id===r.id)) return "Bằng phiếu – chờ bầu lại";
  return r.votes<o.threshold ? "Chưa đạt ngưỡng" : "Không trúng cử";
}
function denominator(total) { return state.mode === "party" ? state.eligible : total; }
function computeResults() {
  const validBallots = state.ballots.filter(isValid);
  const invalidCount = state.ballots.length - validBallots.length;

  const rows = state.candidates.map((c, i) => {
    const votes = validBallots.filter((b) => b.marks[c.id]).length;
    return { id: c.id, name: c.name, votes, stt: i+1 };
  });
  rows.sort((a, b) => b.votes - a.votes);

  const dist = {};
  validBallots.forEach((b) => {
    const c = Object.values(b.marks).filter(Boolean).length;
    dist[c] = (dist[c] || 0) + 1;
  });

  return {
    rows,
    totalBallots: state.ballots.length,
    validCount: validBallots.length,
    invalidCount,
    dist,
  };
}

function renderResults() {
  const { rows, totalBallots, validCount, invalidCount } = computeResults();

  el("#summaryCards").innerHTML = `
    <div class="summary-card"><div class="num">${totalBallots}</div><div class="lbl">Tổng số phiếu đã nhập</div></div>
    <div class="summary-card"><div class="num">${validCount}</div><div class="lbl">Số phiếu hợp lệ</div></div>
    <div class="summary-card"><div class="num">${invalidCount}</div><div class="lbl">Số phiếu không hợp lệ</div></div>
    <div class="summary-card"><div class="num">${state.numberToElect}</div><div class="lbl">Số người được bầu</div></div>
  `;

  const o=outcome(rows);
  if (state.mode === "party") el("#summaryCards").insertAdjacentHTML("beforeend", `<div class="summary-card"><div class="num">${state.eligible}</div><div class="lbl">Mẫu số xét kết quả</div></div><div class="summary-card"><div class="num">${o.threshold}</div><div class="lbl">Ngưỡng quá bán</div></div><div class="summary-card"><div class="num">${totalBallots}/${state.received}</div><div class="lbl">Tiến độ nhập phiếu thu về</div></div>`);
  if (state.mode === "party") el("#summaryCards").insertAdjacentHTML("beforeend", `<div class="summary-card"><div class="num">${rows.reduce((a,r)=>a+r.votes,0)}/${validCount*state.numberToElect}</div><div class="lbl">Lượt bầu hợp lệ / tối đa</div></div>`);
  const maxVotes = rows.length ? rows[0].votes : 0;
  const tbody = el("#resultsTable tbody");
  tbody.innerHTML = "";
  if (rows.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" class="empty-state">Chưa có ứng cử viên. Vui lòng thiết lập ở bước 1.</td></tr>`;
  } else {
    const cutoffVotes =
      rows.length >= state.numberToElect
        ? rows[state.numberToElect - 1].votes
        : null;
    rows.forEach((r, i) => {
      const pctValid = validCount ? (r.votes / validCount) * 100 : 0;
      const pctTotal = denominator(totalBallots) ? (r.votes / denominator(totalBallots)) * 100 : 0;
      const barWidth = maxVotes ? (r.votes / maxVotes) * 100 : 0;
      const elected = o.complete && o.elected.some(e=>e.id===r.id);
      const tr = document.createElement("tr");
      if (elected) tr.classList.add("elected-row");
      tr.innerHTML = `
        <td>${i + 1}</td>
        <td>${r.stt}</td>
        <td>${escapeHtml(r.name)}</td>
        <td>${r.votes}</td>
        <td>${pctValid.toFixed(1)}%</td>
        <td>${pctTotal.toFixed(1)}%</td>
        <td class="bar-cell"><div class="bar-track"><div class="bar-fill" style="width:${barWidth}%"></div></div></td>
        <td>${resultLabel(r,o)}</td>
      `;
      tbody.appendChild(tr);
    });
  }

  const cutoffNote = el("#cutoffNote");
  if (cutoffNote) cutoffNote.remove();
  if (rows.length) {
    const p=document.createElement("p"); p.id="cutoffNote"; p.className="hint";
    p.textContent=!o.complete ? "Chưa nhập đủ phiếu thu về, chưa xác định người trúng cử." : o.pending.length ? `Có ${o.pending.length} người bằng phiếu tại ranh giới, còn ${o.missing} suất. Báo đại hội xử lý${state.mode==="party" ? " và bầu lại theo Điều 30" : " theo quy chế"}.` : `Dự kiến ${o.elected.length}/${state.numberToElect} người trúng cử; ${o.missing ? "còn thiếu "+o.missing+" người, đại hội quyết định có bầu tiếp hay không." : "chờ ban kiểm phiếu xác nhận."}`;
    el("#resultsTable").insertAdjacentElement("afterend",p);
  }

  renderDistribution();
}

function countAtOrAbove(rows, cutoffVotes) {
  return rows.filter((r) => r.votes >= cutoffVotes).length;
}

function renderDistribution() {
  const { dist, totalBallots, invalidCount } = computeResults();
  const thead = el("#distTable thead");
  const tbody = el("#distTable tbody");

  const cols = [];
  for (let n = 1; n <= state.numberToElect; n++) cols.push(n);

  thead.innerHTML = `<tr><th>Loại phiếu</th>${cols.map((n) => `<th>Phiếu bầu ${n}</th>`).join("")}<th>Phiếu không hợp lệ</th><th>Tổng cộng</th></tr>`;

  const rowCounts = cols.map((n) => dist[n] || 0);
  const countRow = `<tr><td>Số phiếu</td>${rowCounts.map((v) => `<td>${v}</td>`).join("")}<td>${invalidCount}</td><td><strong>${totalBallots}</strong></td></tr>`;
  const pctRow = `<tr><td>Tỷ lệ / tổng phiếu</td>${rowCounts.map((v) => `<td>${totalBallots ? ((v / totalBallots) * 100).toFixed(1) : "0.0"}%</td>`).join("")}<td>${totalBallots ? ((invalidCount / totalBallots) * 100).toFixed(1) : "0.0"}%</td><td>100%</td></tr>`;

  tbody.innerHTML = countRow + pctRow;
}

/* ================= XUẤT CSV ĐẦY ĐỦ ================= */
el("#btnExportCsv").addEventListener("click", () => {
  const { rows, totalBallots, validCount, invalidCount, dist } =
    computeResults();
  let csv = ""; const o=outcome(rows);

  // Tiêu đề cuộc bầu cử
  csv += `"Tên cuộc bầu cử","${state.title || ""}"\n`;
  csv += `"Số người được bầu",${state.numberToElect}\n`;
  csv += `"Tổng số phiếu đã nhập",${totalBallots}\n`;
  csv += `"Số phiếu hợp lệ",${validCount}\n`;
  csv += `"Số phiếu không hợp lệ",${invalidCount}\n\n`;

  if(state.mode==="party") csv += `Mẫu số xét kết quả,${state.eligible}\nPhiếu phát ra,${state.issued}\nPhiếu thu về,${state.received}\nNgưỡng quá bán,${o.threshold}\n`;
  csv += "Hạng,STT gốc,Ứng cử viên,Số phiếu,Tỷ lệ / phiếu hợp lệ,Tỷ lệ / mẫu số xét kết quả,Kết quả\n";
  rows.forEach((r, i) => {
    const pctValid = validCount
      ? ((r.votes / validCount) * 100).toFixed(1)
      : "0.0";
    const pctTotal = denominator(totalBallots)
      ? ((r.votes / denominator(totalBallots)) * 100).toFixed(1)
      : "0.0";
    csv += `${i + 1},${r.stt},"${r.name.replace(/"/g, '""')}",${r.votes},${pctValid},${pctTotal},"${resultLabel(r,o)}"\n`;
  });

  csv += "\n";

  // Bảng phân bố số người được bầu
  const cols = [];
  for (let n = 1; n <= state.numberToElect; n++) cols.push(n);
  csv +=
    "Loại phiếu," +
    cols.map((n) => `Phiếu bầu ${n}`).join(",") +
    ",Phiếu không hợp lệ,Tổng cộng\n";
  const rowCounts = cols.map((n) => dist[n] || 0);
  csv +=
    "Số phiếu," + rowCounts.join(",") + `,${invalidCount},${totalBallots}\n`;
  const pcts = cols.map((n) =>
    totalBallots ? (((dist[n] || 0) / totalBallots) * 100).toFixed(1) : "0.0",
  );
  csv +=
    "Tỷ lệ / tổng phiếu," +
    pcts.join(",") +
    `,${totalBallots ? ((invalidCount / totalBallots) * 100).toFixed(1) : "0.0"},100%\n`;

  // Thêm BOM và tải xuống
  const csvWithBom = "\uFEFF" + csv;
  downloadBlob(
    csvWithBom,
    `ket-qua-kiem-phieu-${dateStamp()}.csv`,
    "text/csv;charset=utf-8",
  );
});

/* ================= XUẤT BIÊN BẢN WORD ================= */
el("#btnExportWord").addEventListener("click", exportWordReport);

function exportWordReport() {
  const { rows, totalBallots, validCount, invalidCount } = computeResults();
  const electionTitle = state.title || "Cuộc bầu cử";
  const dateNow = new Date().toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
  });

  const o=outcome(rows);
  const elected=o.complete ? o.elected : [];
  let html = `
  <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
  <head>
    <meta charset="UTF-8">
    <title>Biên bản bầu cử</title>
    <!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View></w:WordDocument></xml><![endif]-->
    <style>
      body { font-family: 'Times New Roman', serif; font-size: 13pt; margin: 1.5cm; }
      h1 { text-align: center; font-size: 18pt; text-transform: uppercase; }
      h2 { text-align: center; font-size: 15pt; margin-top: 6px; }
      .info { text-align: center; margin-bottom: 20px; }
      table { width: 100%; border-collapse: collapse; margin: 16px 0; }
      th, td { border: 1px solid #000; padding: 4px 8px; text-align: center; }
      th { background: #eee; font-weight: bold; }
      .left { text-align: left; }
      .signature { margin-top: 30px; display: flex; justify-content: space-between; }
      .signature div { width: 45%; }
      .signature p { margin: 4px 0; }
      .footnote { font-style: italic; font-size: 12pt; margin-top: 20px; }
      .elected { font-weight: bold; color: #006400; }
    </style>
  </head>
  <body>
    <h1>BIÊN BẢN KẾT QUẢ KIỂM PHIẾU</h1>
    <h2>${escapeHtml(electionTitle)}</h2>
    <div class="info">
      <p>Ngày kiểm phiếu: ${dateNow}</p>
      <p>Số người cần bầu: ${state.numberToElect}</p>
      ${state.mode==="party"?`<p>Mẫu số xét kết quả: ${state.eligible}; Phát ra: ${state.issued}; Thu về: ${state.received}; Ngưỡng quá bán: ${o.threshold}</p>`:""}
    </div>

    <table>
      <thead>
        <tr>
          <th>Hạng</th>
          <th>STT gốc</th>
          <th>Ứng cử viên</th>
          <th>Số phiếu bầu</th>
          <th>Tỷ lệ / phiếu hợp lệ</th>
          <th>Tỷ lệ / mẫu số xét kết quả</th>
          <th>Kết quả</th>
        </tr>
      </thead>
      <tbody>
  `;

  rows.forEach((r, i) => {
    const pctValid = validCount
      ? ((r.votes / validCount) * 100).toFixed(1)
      : "0.0";
    const pctTotal = denominator(totalBallots)
      ? ((r.votes / denominator(totalBallots)) * 100).toFixed(1)
      : "0.0";
    const isElected = elected.some((e) => e.id === r.id);
    html += `
      <tr>
        <td>${i + 1}</td>
        <td>${r.stt}</td>
        <td class="left">${escapeHtml(r.name)}</td>
        <td>${r.votes}</td>
        <td>${pctValid}%</td>
        <td>${pctTotal}%</td>
        <td>${resultLabel(r,o)}</td>
      </tr>
    `;
  });

  html += `
      </tbody>
    </table>

    <p><strong>Tổng số phiếu đã nhập:</strong> ${totalBallots}</p>
    <p><strong>Số phiếu hợp lệ:</strong> ${validCount}</p>
    <p><strong>Số phiếu không hợp lệ:</strong> ${invalidCount}</p>

    <div style="margin: 20px 0;">
      <p><strong>Danh sách dự kiến trúng cử (${elected.length} người):</strong></p>
      <ul>
        ${elected.map((e) => `<li>${escapeHtml(e.name)} (${e.votes} phiếu)</li>`).join("")}
      </ul>
      <p>${!o.complete ? "Chưa nhập đủ phiếu thu về – chưa xác định kết quả." : o.pending.length ? `Bằng phiếu tại ranh giới: ${o.pending.map(e=>escapeHtml(e.name)).join(", ")}. Còn ${o.missing} suất, chờ đại hội xử lý.` : `Còn thiếu ${o.missing} người. Kết quả chờ ban kiểm phiếu xác nhận.`}</p>
    </div>

    <div class="signature">
      <div>
        <p><strong>CHỦ TỊCH HỘI ĐỒNG KIỂM PHIẾU</strong></p>
        <p>(Ký, ghi rõ họ tên)</p>
        <br><br><br>
        <p>..............................</p>
      </div>
      <div>
        <p><strong>THƯ KÝ</strong></p>
        <p>(Ký, ghi rõ họ tên)</p>
        <br><br><br>
        <p>..............................</p>
      </div>
    </div>

    <p class="footnote">Biên bản này được lập tự động từ phần mềm kiểm phiếu.</p>
  </body>
  </html>
  `;

  const blob = new Blob([html], { type: "application/msword;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `Bien-ban-bau-cu-${dateStamp()}.doc`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/* ================= IN BIÊN BẢN KẾT QUẢ ================= */
el("#btnPrintResults").addEventListener("click", () => {
  openReportPreview("minutes",el("#reportOrientation").value);
});

/* ================= TAB 4: BLANK BALLOT PRINTING ================= */
el("#btnGenerateBlank").addEventListener("click", renderBlankBallots);
el("#btnPrintBlank").addEventListener("click", () => {
  openReportPreview("ballot",el("#blankOrientation").value);
});

function renderBlankBallots() {
  const wrap = el("#blankBallotSheet");
  wrap.innerHTML = "";
  if (!setupReady || state.candidates.length === 0) {
    wrap.innerHTML = `<p class="empty-state">Vui lòng thiết lập danh sách ứng cử viên ở bước 1 trước.</p>`;
    return;
  }
  const count = Number(el("#inputPrintCount").value);
  if(!Number.isSafeInteger(count)||count<1||count>500||count*state.candidates.length>50000){wrap.textContent="Số phiếu in mỗi lượt: 1–500, tối đa 50.000 dòng ứng viên. Hãy chia nhỏ lượt in.";return;}
  for (let i = 0; i < count; i++) {
    const paper = document.createElement("div");
    paper.className = "ballot-paper";
    paper.innerHTML = `
      <h3>PHIẾU BẦU CỬ</h3>
      <p class="subtitle">${escapeHtml(state.title || "")}</p>
      <ul>
        ${state.candidates.map((c,i) => `<li>${state.mode==="party"? `${i+1}.` : `<span class="box"></span>`} ${escapeHtml(c.name)}</li>`).join("")}
      </ul>
      <p class="instructions">${state.mode==="party" ? "Gạch giữa cả họ và tên người không bầu." : "Đánh dấu (X) vào ô trước tên ứng viên được bầu."} Bầu không quá ${state.numberToElect} người trong danh sách trên.</p>
    `;
    wrap.appendChild(paper);
  }
}

/* ================= TAB 5: DATA (SAVE / LOAD / RESET) ================= */
el("#btnDownloadData").addEventListener("click", exportBackup);
el("#inputLoadData").addEventListener("change", e => {
  const file=e.target.files[0]; e.target.value="";
  if (!file || !can("admin") || finalLock || (autoBlocked && !recoveryCorrupt)) return;
  const reader=new FileReader(); reader.onload=()=>{
    try {
      if (!can("admin") || finalLock || (autoBlocked && !recoveryCorrupt)) return;
      const loaded=JSON.parse(reader.result);
      const modern=["kiem-phieu-v8","kiem-phieu-v9"].includes(loaded.format);
      if (modern) { validateEnvelope(loaded); if(typeof loaded.setupReady!=="boolean") throw Error("setup"); }
      else if ("format" in loaded || "integrity" in loaded || "audit" in loaded) throw Error("format");
      const ready=modern?loaded.setupReady:Array.isArray(loaded.candidates)&&loaded.candidates.length>0;
      const checked=checkedData(loaded,ready);
      const draft=modern?loaded.draft:{marks:{},reason:"",pending:""};
      checkedMarks(draft.marks,new Set(checked.candidates.map(c=>String(c.id))));
      if(typeof draft.reason!=="string"||typeof draft.pending!=="string") throw Error("draft");
      if ((state.candidates.length || state.ballots.length) && !confirm("Mở JSON sẽ thay phiên hiện tại. Chỉ tiếp tục nếu đã sao lưu phiên cũ. Tiếp tục?")) return;
      if(state.candidates.length || state.ballots.length) exportBackup();
      if(recoveryCorrupt){
        if(kpStorage.getItem(AUTO_KEY)!==knownSnapshot) throw Error("conflict");
        if(!confirm("Bản tự lưu bị lỗi. Tải bản gốc lỗi để đối chiếu và thay bằng JSON đã chọn?"))return;
        downloadBlob(knownSnapshot,`ban-tu-luu-loi-${dateStamp()}.txt`,"text/plain");
        if(!confirm("Chỉ tiếp tục khi đã lưu bản gốc lỗi. Xác nhận khôi phục từ JSON?"))return;
        autoBlocked=false; recoveryCorrupt=false;
      }
      const prior=committedSnapshot();
      installData(checked,ready,draft);
      if(modern) auditLog=loaded.audit; finalLock=modern?loaded.finalLock:null;
      appendAudit("Mở dữ liệu",{phiên_trước:prior, nguồn:modern?"V8/V9 đã kiểm tra mã băm":"V7/cũ – không có nhật ký toàn vẹn", tên_tệp:file.name},committedSnapshot());
      baseline=committedSnapshot(); recoveryMessage=""; el("#recoveryNotice").hidden=true;
      fullRender(); const ok=persistSession(); alert(ok?"Đã tải dữ liệu thành công.":"Đã đọc dữ liệu nhưng tự lưu thất bại. Hãy xuất JSON.");
    } catch(err){ alert("Không mở được JSON: dữ liệu sai định dạng hoặc không qua kiểm tra toàn vẹn."); }
  }; reader.readAsText(file);
});

function resetState() {
  if (!can("admin") || finalLock || autoBlocked) return;
  state = {
    title: "",
    numberToElect: 1,
    mode:"general", eligible:"", issued:"", received:"",
    candidates: [],
    ballots: [],

  };
  resetDraft(); setupReady=false;
  idCounter = 1;
  el("#inputElectionTitle").value = "";
  el("#inputNumberToElect").value = 1;
  el("#setupSaveNote").textContent = "";
  recoveryMessage=""; el("#recoveryNotice").hidden=true;
  fullRender(); persistSession();
}

el("#btnResetAll").addEventListener("click", () => {
  if (!can("admin") || finalLock || autoBlocked) return;
  if (
    !confirm(
      "Xoá toàn bộ ứng viên và phiếu đã nhập? Hành động này không thể hoàn tác.",
    )
  )
    return;
  operationReason="Quản trị xác nhận xóa toàn bộ"; resetState();
});

el("#btnNewElection").addEventListener("click", () => {
  if (!can("admin") || finalLock || autoBlocked) return;
  const hasData = state.candidates.length > 0 || state.ballots.length > 0;
  if (hasData) {
    const wantSave = confirm(
      "Bắt đầu cuộc bầu cử mới sẽ thay dữ liệu hiện tại. Bấm OK để tải JSON sao lưu, hoặc Cancel để giữ nguyên phiên hiện tại.",
    );
    if (!wantSave) return;
    if (wantSave) {
      exportBackup();
      if (!confirm("Đã yêu cầu tải JSON. Chỉ bấm OK khi đã kiểm tra tệp sao lưu; Cancel để giữ phiên hiện tại.")) return;
    }
  }
  operationReason="Tạo cuộc bầu cử mới"; resetState();
  switchTab("setup");
  el("#inputElectionTitle").focus();
});

/* V8 authentication and audit loaded from security.js before this script. */
/* ================= INIT ================= */
const reportMetaFields={parent:"reportParent",unit:"reportUnit",place:"reportPlace",date:"reportDate",start:"reportStart",end:"reportEnd",chair:"reportChair",secretary:"reportSecretary",members:"reportMembers"};
function readReportMeta(){return Object.fromEntries(Object.entries(reportMetaFields).map(([k,id])=>[k,el("#"+id).value.trim()]));}
function fullRender() {
  for(const [k,id] of Object.entries(reportMetaFields)) el("#"+id).value=state.reportMeta?.[k]||"";
  el("#inputElectionTitle").value = state.title;
  el("#inputNumberToElect").value = state.candidates.length || setupReady ? state.numberToElect : "";
  el("#electionMode").value=state.mode; el("#eligibleCount").value=state.eligible; el("#issuedCount").value=state.issued; el("#receivedCount").value=state.received; syncModeFields();
  updateHeader();
  renderCandidateList();
  renderCurrentBallotCard();
  renderBallotTable();
  updateHeaderStatus();
  renderResults(); lockSetup(); applyPermissions();
}

window.addEventListener("beforeunload", (e) => {
  if ((state.ballots.length > 0 || state.candidates.length > 0 || el("#inputElectionTitle").value.trim()) && (!autoOK || !setupReady)) {
    e.preventDefault();
    e.returnValue = "";
  }
});

for (const id of ["inputElectionTitle","inputNumberToElect","eligibleCount","issuedCount","receivedCount",...Object.values(reportMetaFields)]) el("#"+id).addEventListener("input",()=>{if(can("admin")&&!state.ballots.length&&!finalLock){setupReady=false;syncCandidateCount();}});
initSecurity();
restoreSession();
baseline=committedSnapshot();
fullRender();
showAuthScreen();
