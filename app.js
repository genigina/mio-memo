import { putNote, deleteNote, getAllNotes, getNote } from "./db.js";

const els = {
  q: document.getElementById("q"),
  tagFilter: document.getElementById("tagFilter"),
  pinOnly: document.getElementById("pinOnly"),
  status: document.getElementById("status"),
  list: document.getElementById("list"),

  newBtn: document.getElementById("newBtn"),
  formTitle: document.getElementById("formTitle"),
  title: document.getElementById("title"),
  content: document.getElementById("content"),
  tags: document.getElementById("tags"),
  pinned: document.getElementById("pinned"),
  photos: document.getElementById("photos"),
  photoPreview: document.getElementById("photoPreview"),
  saveBtn: document.getElementById("saveBtn"),
  cancelBtn: document.getElementById("cancelBtn"),
  deleteBtn: document.getElementById("deleteBtn"),
};

let state = {
  notes: [],
  editingId: null,
  newPhotos: [], // [{blob, mime}]
};

function uid() {
  return (crypto?.randomUUID?.() || ("id-" + Date.now() + "-" + Math.random().toString(16).slice(2)));
}

function nowISO() {
  return new Date().toISOString();
}

function normTags(s) {
  return (s || "")
    .split(",")
    .map(t => t.trim())
    .filter(Boolean);
}

function fmtDate(iso) {
  try {
    const d = new Date(iso);
    return d.toLocaleString("ko-KR", { year:"2-digit", month:"2-digit", day:"2-digit", hour:"2-digit", minute:"2-digit" });
  } catch { return iso; }
}

// Resize & compress to keep storage sane
async function fileToCompressedBlob(file, maxW = 1400, quality = 0.8) {
  const img = await createImageBitmap(file);
  const scale = Math.min(1, maxW / img.width);
  const w = Math.round(img.width * scale);
  const h = Math.round(img.height * scale);

  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(img, 0, 0, w, h);

  const mime = "image/jpeg";
  const blob = await new Promise(resolve => canvas.toBlob(resolve, mime, quality));
  return { blob, mime };
}

function clearEditor() {
  state.editingId = null;
  state.newPhotos = [];
  els.formTitle.textContent = "새 메모";
  els.title.value = "";
  els.content.value = "";
  els.tags.value = "";
  els.pinned.checked = false;
  els.photos.value = "";
  els.photoPreview.innerHTML = "";
  els.deleteBtn.style.display = "none";
}

function renderPreview(blobs) {
  els.photoPreview.innerHTML = "";
  for (const p of blobs) {
    const url = URL.createObjectURL(p.blob);
    const img = document.createElement("img");
    img.src = url;
    img.onload = () => URL.revokeObjectURL(url);
    els.photoPreview.appendChild(img);
  }
}

function buildTagFilter(notes) {
  const tags = new Set();
  for (const n of notes) for (const t of (n.tags || [])) tags.add(t);
  const current = els.tagFilter.value;
  els.tagFilter.innerHTML = `<option value="">태그 전체</option>`;
  [...tags].sort((a,b)=>a.localeCompare(b,"ko")).forEach(t => {
    const opt = document.createElement("option");
    opt.value = t; opt.textContent = t;
    els.tagFilter.appendChild(opt);
  });
  // keep if exists
  if ([...tags].includes(current)) els.tagFilter.value = current;
}

function matches(note, q, tag, pinOnly) {
  if (pinOnly && !note.pinned) return false;
  if (tag && !(note.tags || []).includes(tag)) return false;
  if (!q) return true;
  const hay = (note.title + "\n" + note.content + "\n" + (note.tags || []).join(",")).toLowerCase();
  return hay.includes(q.toLowerCase());
}

function noteCard(note) {
  const card = document.createElement("div");
  card.className = "card";
  card.style.cursor = "pointer";
  card.innerHTML = `
    <div class="row" style="justify-content:space-between;gap:12px;">
      <div style="min-width:0;">
        <div style="font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
          ${note.pinned ? "📌 " : ""}${escapeHtml(note.title || "(제목 없음)")}
        </div>
        <div class="meta">${fmtDate(note.updatedAt || note.createdAt)}</div>
      </div>
      <div class="small">${(note.photos?.length || 0) ? `🖼️ ${note.photos.length}` : ""}</div>
    </div>
    <div class="chips">${(note.tags||[]).map(t=>`<span class="chip">${escapeHtml(t)}</span>`).join("")}</div>
    <div class="meta" style="margin-top:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
      ${escapeHtml((note.content||"").replace(/\n/g," "))}
    </div>
  `;
  card.onclick = () => loadForEdit(note.id);
  return card;
}

function escapeHtml(s) {
  return (s ?? "").replace(/[&<>"']/g, m => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;" }[m]));
}

async function refresh() {
  state.notes = await getAllNotes();
  // pinned first, then updatedAt desc
  state.notes.sort((a,b) => (b.pinned - a.pinned) || (b.updatedAt||"").localeCompare(a.updatedAt||""));
  buildTagFilter(state.notes);

  const q = els.q.value.trim();
  const tag = els.tagFilter.value;
  const pinOnly = els.pinOnly.checked;

  const filtered = state.notes.filter(n => matches(n,q,tag,pinOnly));
  els.list.innerHTML = "";
  filtered.forEach(n => els.list.appendChild(noteCard(n)));

  els.status.textContent = `${filtered.length} / ${state.notes.length}`;
}

async function loadForEdit(id) {
  const note = await getNote(id);
  if (!note) return;

  state.editingId = id;
  state.newPhotos = []; // reset; existing photos kept unless delete feature added later

  els.formTitle.textContent = "메모 수정";
  els.title.value = note.title || "";
  els.content.value = note.content || "";
  els.tags.value = (note.tags || []).join(", ");
  els.pinned.checked = !!note.pinned;

  els.deleteBtn.style.display = "inline-block";
  els.photos.value = "";
  renderPreview(note.photos || []);
}

els.photos.addEventListener("change", async (e) => {
  const files = [...(e.target.files || [])];
  if (!files.length) return;

  // compress sequentially to avoid memory spikes
  const compressed = [];
  for (const f of files) {
    try {
      compressed.push(await fileToCompressedBlob(f, 1400, 0.82));
    } catch (err) {
      alert("사진 처리 실패: " + (err?.message || err));
    }
  }
  state.newPhotos = compressed;
  renderPreview(compressed);
});

els.newBtn.onclick = () => clearEditor();

els.cancelBtn.onclick = () => {
  clearEditor();
};

els.saveBtn.onclick = async () => {
  const title = els.title.value.trim();
  const content = els.content.value.trim();
  const tags = normTags(els.tags.value);
  const pinned = !!els.pinned.checked;

  const isEdit = !!state.editingId;
  const id = isEdit ? state.editingId : uid();
  const existing = isEdit ? await getNote(id) : null;

  const note = {
    id,
    title,
    content,
    tags,
    pinned,
    createdAt: existing?.createdAt || nowISO(),
    updatedAt: nowISO(),
    // if user selected new photos, replace; else keep existing
    photos: state.newPhotos.length ? state.newPhotos.map(p => ({ blob: p.blob, mime: p.mime })) : (existing?.photos || []),
  };

  await putNote(note);
  clearEditor();
  await refresh();
};

els.deleteBtn.onclick = async () => {
  if (!state.editingId) return;
  if (!confirm("이 메모를 삭제할까?")) return;
  await deleteNote(state.editingId);
  clearEditor();
  await refresh();
};

["input","change"].forEach(ev => {
  els.q.addEventListener(ev, refresh);
  els.tagFilter.addEventListener(ev, refresh);
  els.pinOnly.addEventListener(ev, refresh);
});

// PWA: register service worker
if ("serviceWorker" in navigator) {
  window.addEventListener("load", async () => {
    try { await navigator.serviceWorker.register("./sw.js"); } catch {}
  });
}

await refresh();