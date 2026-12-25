"use strict";
const $ = (s, el=document) => el.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const ROLE_LABEL = {super_user:"Super User",admin_utama:"Admin Utama",admin:"Admin",member:"Member",pengunjung:"Pengunjung"};
const isAdmin = u => u && ["super_user","admin_utama","admin"].includes(u.role);
let DB = {me:null,users:[],materi:[],novels:[],events:[],notes:[],readings:[]};
let adminData = null;

async function api(path, opts={}) {
  const res = await fetch(path, {headers:{"Content-Type":"application/json"}, ...opts,
    body: opts.body ? JSON.stringify(opts.body) : undefined});
  const data = await res.json().catch(()=>({}));
  if (!res.ok) throw new Error(data.error || "Terjadi kesalahan");
  return data;
}
async function load() { DB = await api("/api/bootstrap"); }
const userName = id => (DB.users.find(u=>u.id===id)||{}).name || "Member";
const userById = id => DB.users.find(u=>u.id===id);
function toast(msg){ const t=$("#toast"); t.textContent=msg; t.classList.add("show"); setTimeout(()=>t.classList.remove("show"),2600); }

/* tema */
function applyTheme(){
  const t = localStorage.getItem("akspen-theme") || "light";
  document.documentElement.dataset.theme = t;
  $("#themeBtn").textContent = t === "dark" ? "Terang" : "Gelap";
}
$("#themeBtn").onclick = () => {
  localStorage.setItem("akspen-theme", document.documentElement.dataset.theme === "dark" ? "light" : "dark");
  applyTheme();
};
applyTheme();

/* anti-copas di semua halaman kecuali admin */
function applyAntiCopas(route){
  document.body.classList.toggle("anti-copas", !route.startsWith("/admin"));
}
document.addEventListener("contextmenu", e => { if (document.body.classList.contains("anti-copas")) e.preventDefault(); });
document.addEventListener("copy", e => {
  if (!document.body.classList.contains("anti-copas")) return;
  if (/INPUT|TEXTAREA/.test(document.activeElement?.tagName||"")) return;
  e.preventDefault(); toast("Konten AKSPEN RUSA dilindungi dari penyalinan langsung.");
});
document.addEventListener("dragstart", e => { if (document.body.classList.contains("anti-copas") && e.target.tagName==="IMG") e.preventDefault(); });

const NAV = [["#/","Beranda"],["#/materi","Materi"],["#/novel","Novel Member"],["#/event","Event"],["#/admin","Admin"]];
function renderChrome(route){
  const active = href => {
    const p = href.slice(1);
    return (p==="/" ? route==="/" : route.startsWith(p)) ? "active" : "";
  };
  $("#pillNav").innerHTML = NAV.map(([h,l])=>`<a class="${active(h)}" href="${h}">${l}</a>`).join("");
  $("#bottomPill").innerHTML = NAV.map(([h,l])=>`<a class="${active(h)}" href="${h}">${l.replace(" Member","")}</a>`).join("");
  $("#authArea").innerHTML = DB.me
    ? `<a class="soft-btn" href="#/profil/${esc(DB.me.username)}">${esc(DB.me.name.split(" ")[0])}</a>`
    : `<a class="primary-btn" href="#/masuk">Masuk</a>`;
  applyAntiCopas(route);
}

function materiCard(m){
  return `<a class="card" href="#/materi/${m.id}">
    <span class="chip">${esc(m.theme)}</span>${m.status==="hold"?'<span class="chip hold">Segera</span>':""}
    <h3>${esc(m.title)}</h3><p class="meta">${esc(m.summary)}</p>
    <p class="meta">oleh ${esc(userName(m.author_id))}</p></a>`;
}
function novelCard(n){
  const published = n.chapters.filter(c=>c.status==="terbit").length;
  return `<a class="card novel-card" href="#/novel/${n.id}">
    <span class="cover" style="--hue:${n.cover_hue||222}"><strong>${esc(n.title)}</strong><small>${esc(userName(n.author_id))}</small></span>
    <span><h3>${esc(n.title)}</h3>
    <span class="meta">${esc(userName(n.author_id))} · ${published} bab · ${n.status==="tamat"?"Tamat":"Berjalan"}</span>
    <p class="meta">${esc(n.synopsis.slice(0,130))}${n.synopsis.length>130?"…":""}</p>
    ${n.tags.map(t=>`<span class="chip">${esc(t)}</span>`).join("")}</span></a>`;
}
function eventCard(e){
  return `<a class="card" href="#/event/${e.id}">
    <span class="chip">${esc(e.kind)}</span><span class="chip">${e.status==="berjalan"?"Berjalan":"Selesai"}</span>
    <h3>${esc(e.title)}</h3><p class="meta">${esc(e.description)}</p>
    <p class="meta">Tenggat ${esc(e.deadline)} · ${e.participants.length} peserta</p></a>`;
}

function viewBeranda(){
  const materi = DB.materi.filter(m=>m.status==="terbit").slice(0,4);
  const events = DB.events.filter(e=>e.status==="berjalan");
  const pengumuman = DB.notes.filter(n=>n.kind==="pengumuman").slice(0,2);
  return `
  <section class="hero">
    <div>
      <span class="chip">Komunitas kepenulisan dan bahasa</span>
      <h1>Rumah belajar dan berkarya member AKSPEN RUSA</h1>
      <p class="lead">Materi kepenulisan, novel karya member, dan event menulis dalam satu tempat yang terjaga. Pendaftaran lewat grup AKSPEN RUSA dan persetujuan admin.</p>
      <div class="hero-actions">
        <a class="primary-btn" href="#/materi">Baca Materi</a>
        <a class="soft-btn" href="#/novel">Novel Member</a>
        ${DB.me ? `<a class="ghost-btn" href="#/editor">Tulis Novel</a>` : `<a class="ghost-btn" href="#/daftar">Cara Bergabung</a>`}
      </div>
    </div>
    <div class="hero-card"><h3>Di sini kamu bisa</h3>
      <ul><li>Belajar dari materi admin</li><li>Menulis dan menerbitkan novel</li>
      <li>Ikut lomba dan tantangan menulis</li><li>Punya portofolio otomatis dari karyamu</li></ul>
    </div>
  </section>
  ${pengumuman.length?`<section class="section"><div class="section-head"><h2>Pengumuman</h2></div>
    <div class="grid-2">${pengumuman.map(n=>`<div class="card"><h3>${esc(n.title)}</h3><p>${esc(n.body)}</p><p class="meta">${esc(n.created_at)}</p></div>`).join("")}</div></section>`:""}
  <section class="section"><div class="section-head"><h2>Materi Terbaru</h2><a href="#/materi">Lihat semua</a></div>
    <div class="grid">${materi.map(materiCard).join("")}</div></section>
  <section class="section"><div class="section-head"><h2>Event Berjalan</h2><a href="#/event">Lihat semua</a></div>
    <div class="grid">${events.length?events.map(eventCard).join(""):'<div class="empty">Belum ada event berjalan.</div>'}</div></section>
  <section class="section"><div class="section-head"><h2>Novel Pilihan Member</h2><a href="#/novel">Lihat semua</a></div>
    <div class="grid-2">${DB.novels.slice(0,4).map(novelCard).join("")}</div></section>`;
}

function viewMateri(){
  const themes = [...new Set(DB.materi.map(m=>m.theme))];
  return `<div class="section-head"><h2>Materi Kepenulisan dan Bahasa</h2></div>
  <div class="toolbar">
    <input id="materiSearch" type="search" placeholder="Cari materi…" aria-label="Cari materi">
    <select id="materiTheme" aria-label="Filter tema"><option value="">Semua tema</option>
    ${themes.map(t=>`<option>${esc(t)}</option>`).join("")}</select>
  </div><div class="grid" id="materiGrid"></div>`;
}
function bindMateri(){
  const draw = () => {
    const q = $("#materiSearch").value.toLowerCase(), th = $("#materiTheme").value;
    const list = DB.materi.filter(m => (!th || m.theme===th) &&
      (m.title+" "+m.summary+" "+m.theme).toLowerCase().includes(q));
    $("#materiGrid").innerHTML = list.length ? list.map(materiCard).join("")
      : '<div class="empty">Tidak ada materi yang cocok. Coba kata atau tema lain.</div>';
  };
  $("#materiSearch").oninput = draw; $("#materiTheme").onchange = draw; draw();
}

function viewMateriDetail(id){
  const m = DB.materi.find(x=>x.id===id);
  if (!m) return '<div class="empty">Materi tidak ditemukan.</div>';
  if (m.status==="hold") return `<div class="form-card"><span class="chip hold">Segera</span>
    <h2>${esc(m.title)}</h2><p>Materi ini masih ditahan dan akan dibuka menyusul. Pantau pengumuman admin ya.</p>
    <a class="soft-btn" href="#/materi">Kembali ke Materi</a></div>`;
  return `<article class="reader watermark-wrap"><div class="watermark">AKSPEN RUSA</div>
    <span class="chip">${esc(m.theme)}</span><h1>${esc(m.title)}</h1>
    <p class="meta">oleh <a href="#/profil/${esc((userById(m.author_id)||{}).username||"")}">${esc(userName(m.author_id))}</a> · ${esc(m.created_at)}</p>
    <div class="prose">${esc(m.body)}</div></article>`;
}

function viewNovelList(){
  return `<div class="section-head"><h2>Novel Member</h2>
    ${DB.me?'<a class="primary-btn" href="#/editor">Tulis Novel</a>':""}</div>
  <div class="toolbar"><input id="novelSearch" type="search" placeholder="Cari judul, penulis, atau tag…" aria-label="Cari novel"></div>
  <div class="grid-2" id="novelGrid"></div>`;
}
function bindNovelList(){
  const draw = () => {
    const q = $("#novelSearch").value.toLowerCase();
    const list = DB.novels.filter(n => (n.title+" "+userName(n.author_id)+" "+n.tags.join(" ")).toLowerCase().includes(q));
    $("#novelGrid").innerHTML = list.length ? list.map(novelCard).join("") : '<div class="empty">Tidak ada novel yang cocok.</div>';
  };
  $("#novelSearch").oninput = draw; draw();
}

function viewNovelDetail(id){
  const n = DB.novels.find(x=>x.id===id);
  if (!n) return '<div class="empty">Novel tidak ditemukan.</div>';
  const author = userById(n.author_id);
  const reading = DB.readings.find(r=>r.novel_id===id);
  const first = n.chapters.find(c=>c.status==="terbit");
  return `<section class="detail-head">
    <span class="cover" style="--hue:${n.cover_hue||222}"><strong>${esc(n.title)}</strong><small>${esc(userName(n.author_id))}</small></span>
    <div><h1>${esc(n.title)}</h1>
      <p class="meta">oleh <a href="#/profil/${esc(author?.username||"")}">${esc(userName(n.author_id))}</a> ·
      ${n.chapters.filter(c=>c.status==="terbit").length} bab terbit · ${n.status==="tamat"?"Tamat":"Berjalan"}</p>
      <p>${esc(n.synopsis)}</p>
      <p>${n.tags.map(t=>`<span class="chip">${esc(t)}</span>`).join("")}</p>
      ${reading?`<div class="progress-line"><i style="width:${reading.progress}%"></i></div><p class="meta">Progres bacamu ${reading.progress}%${reading.bookmark?" · ditandai":""}</p>`:""}
      <div class="hero-actions">
        ${first?`<a class="primary-btn" href="#/baca/${n.id}/${reading?.chapter_id||first.id}">${reading?"Lanjut Baca":"Baca"}</a>`:""}
        ${DB.me && DB.me.id===n.author_id?`<a class="soft-btn" href="#/editor/${n.id}">Kelola di Editor</a>`:""}
      </div>
    </div></section>
  <section class="section"><div class="section-head"><h2>Daftar Bab</h2></div>
    <div class="card">${n.chapters.length ? n.chapters.map(c=>`
      <a class="chapter-row" href="#/baca/${n.id}/${c.id}">
        <span>Bab ${c.number}: ${esc(c.title)} ${c.status==="draf"?'<span class="chip hold">Draf</span>':""}</span>
        <span class="meta">${esc(c.updated_at)}</span></a>`).join("")
      : '<p class="meta">Belum ada bab.</p>'}</div></section>`;
}

function viewReader(novelId, chapterId){
  const n = DB.novels.find(x=>x.id===novelId);
  const c = n?.chapters.find(x=>x.id===chapterId);
  if (!n || !c) return '<div class="empty">Bab tidak ditemukan.</div>';
  const published = n.chapters.filter(x=>x.status==="terbit");
  const idx = published.findIndex(x=>x.id===chapterId);
  const prev = published[idx-1], next = published[idx+1];
  const progress = published.length ? Math.round((idx+1)/published.length*100) : 0;
  const reading = DB.readings.find(r=>r.novel_id===novelId);
  return `<article class="reader">
    <p class="meta"><a href="#/novel/${n.id}">← ${esc(n.title)}</a></p>
    <div class="reader-controls">
      <select id="rTheme" aria-label="Tema baca"><option value="">Ikut tema web</option><option value="sepia">Sepia</option><option value="gelap">Gelap</option></select>
      <select id="rFont" aria-label="Font"><option value="serif">Serif</option><option value="sans">Sans</option></select>
      <select id="rSize" aria-label="Ukuran huruf"><option value="17">Kecil</option><option value="19" selected>Sedang</option><option value="22">Besar</option></select>
      <select id="rSpace" aria-label="Jarak baris"><option value="1.7">Rapat</option><option value="1.9" selected>Normal</option><option value="2.2">Longgar</option></select>
      ${DB.me?`<button class="soft-btn" id="bookmarkBtn" type="button">${reading?.bookmark?"★ Ditandai":"☆ Tandai"}</button>`:""}
    </div>
    <h1>Bab ${c.number}: ${esc(c.title)}</h1>
    <p class="meta">${esc(userName(n.author_id))}</p>
    <div class="progress-line"><i style="width:${progress}%"></i></div>
    <div class="reader-body" id="readerBody">${esc(c.body)}</div>
    <div class="hero-actions" style="justify-content:space-between">
      ${prev?`<a class="ghost-btn" href="#/baca/${n.id}/${prev.id}">← Bab Sebelumnya</a>`:"<span></span>"}
      ${next?`<a class="primary-btn" href="#/baca/${n.id}/${next.id}">Bab Berikutnya →</a>`:`<a class="primary-btn" href="#/novel/${n.id}">Selesai</a>`}
    </div></article>`;
}
function bindReader(novelId, chapterId){
  const body = $("#readerBody"), box = $(".reader");
  const prefs = JSON.parse(localStorage.getItem("akspen-reader")||"{}");
  for (const [id,key] of [["rTheme","theme"],["rFont","font"],["rSize","size"],["rSpace","space"]])
    if (prefs[key]) $("#"+id).value = prefs[key];
  const apply = () => {
    const p = {theme:$("#rTheme").value,font:$("#rFont").value,size:$("#rSize").value,space:$("#rSpace").value};
    localStorage.setItem("akspen-reader", JSON.stringify(p));
    body.style.fontFamily = p.font==="sans" ? "inherit" : "";
    body.style.fontSize = p.size+"px"; body.style.lineHeight = p.space;
    box.style.background = p.theme==="sepia" ? "#f7efdd" : p.theme==="gelap" ? "#141a29" : "";
    box.style.color = p.theme==="sepia" ? "#43351f" : p.theme==="gelap" ? "#e8eefb" : "";
  };
  ["rTheme","rFont","rSize","rSpace"].forEach(id=>$("#"+id).onchange=apply); apply();
  const n = DB.novels.find(x=>x.id===novelId);
  const published = n.chapters.filter(x=>x.status==="terbit");
  const progress = Math.round((published.findIndex(x=>x.id===chapterId)+1)/Math.max(published.length,1)*100);
  const save = async bookmark => {
    if (!DB.me) return;
    try { await api("/api/readings",{method:"POST",body:{novel_id:novelId,chapter_id:chapterId,progress,bookmark}});
      await load(); } catch(e){ toast(e.message); }
  };
  const cur = DB.readings.find(r=>r.novel_id===novelId);
  save(!!cur?.bookmark);
  const btn = $("#bookmarkBtn");
  if (btn) btn.onclick = async () => {
    const now = DB.readings.find(r=>r.novel_id===novelId);
    await save(!now?.bookmark);
    btn.textContent = DB.readings.find(r=>r.novel_id===novelId)?.bookmark ? "★ Ditandai" : "☆ Tandai";
    toast("Tanda bacaan tersimpan.");
  };
}

function viewEventList(){
  return `<div class="section-head"><h2>Event dan Lomba Menulis</h2></div>
  <div class="grid">${DB.events.map(eventCard).join("")}</div>
  <section class="section"><div class="section-head"><h2>Hasil dan Pengumuman Pemenang</h2></div>
  <div class="grid-2">${DB.notes.filter(n=>n.kind==="hasil").map(n=>`<div class="card"><h3>${esc(n.title)}</h3><p>${esc(n.body)}</p><p class="meta">${esc(n.created_at)}</p></div>`).join("")||'<div class="empty">Belum ada hasil.</div>'}</div></section>`;
}
function viewEventDetail(id){
  const e = DB.events.find(x=>x.id===id);
  if (!e) return '<div class="empty">Event tidak ditemukan.</div>';
  const joined = DB.me && e.participants.includes(DB.me.id);
  return `<article class="reader"><span class="chip">${esc(e.kind)}</span><span class="chip">${e.status==="berjalan"?"Berjalan":"Selesai"}</span>
    <h1>${esc(e.title)}</h1>
    <p class="meta">Tenggat ${esc(e.deadline)} · dipegang ${esc(userName(e.handler_id))} · ${e.participants.length} peserta</p>
    <p>${esc(e.description)}</p><h3>Cara ikut</h3><p>${esc(e.how_to)}</p>
    ${e.winners.length?`<h3>Pemenang</h3><ul>${e.winners.map(w=>`<li>${esc(w)}</li>`).join("")}</ul>`:""}
    <h3>Peserta</h3><p>${e.participants.map(p=>esc(userName(p))).join(", ")||"Belum ada peserta."}</p>
    <div class="hero-actions">
      ${e.status!=="berjalan"?"": DB.me
        ? `<button class="primary-btn" id="joinBtn" ${joined?"disabled":""}>${joined?"Sudah Ikut":"Ikut Event"}</button>`
        : `<a class="primary-btn" href="#/daftar">Gabung Grup Dulu</a>`}
    </div></article>`;
}
function bindEventDetail(id){
  const b = $("#joinBtn");
  if (b) b.onclick = async () => {
    try { await api(`/api/events/${id}/join`,{method:"POST",body:{}}); await load(); toast("Kamu ikut event ini."); route(); }
    catch(e){ toast(e.message); }
  };
}

function viewProfil(username){
  const u = DB.users.find(x=>x.username===username);
  if (!u) return '<div class="empty">Profil tidak ditemukan.</div>';
  const novels = DB.novels.filter(n=>n.author_id===u.id);
  const materi = DB.materi.filter(m=>m.author_id===u.id && m.status==="terbit");
  const handled = DB.events.filter(e=>e.handler_id===u.id);
  const joined = DB.events.filter(e=>e.participants.includes(u.id));
  const isMe = DB.me && DB.me.id===u.id;
  return `<section class="profile-head">
    <span class="avatar">${esc(u.name.slice(0,1))}</span>
    <div><h1>${esc(u.name)}</h1>
      <p class="meta">@${esc(u.username)} · <span class="chip">${ROLE_LABEL[u.role]}</span> bergabung ${esc(u.joined_at)}</p>
      <p>${esc(u.bio||"")}</p>
      <div class="stats">
        <div><strong>${novels.length}</strong><span>Novel</span></div>
        <div><strong>${materi.length}</strong><span>Materi</span></div>
        <div><strong>${handled.length}</strong><span>Event dipegang</span></div>
        <div><strong>${joined.length}</strong><span>Event diikuti</span></div>
      </div>
      ${isMe?`<div class="hero-actions"><a class="soft-btn" href="#/editor">Editor Penulis</a>
        <button class="ghost-btn" id="logoutBtn">Keluar</button></div>`:""}
    </div></section>
  <section class="section"><div class="section-head"><h2>Portofolio Novel</h2></div>
    <div class="grid-2">${novels.length?novels.map(novelCard).join(""):'<div class="empty">Belum ada novel. Portofolio terisi otomatis dari karya yang diterbitkan.</div>'}</div></section>
  <section class="section"><div class="section-head"><h2>Materi yang Dibuat</h2></div>
    <div class="grid">${materi.length?materi.map(materiCard).join(""):'<div class="empty">Belum ada materi.</div>'}</div></section>
  <section class="section"><div class="section-head"><h2>Event</h2></div>
    <div class="grid">${[...handled,...joined.filter(e=>!handled.includes(e))].map(eventCard).join("")||'<div class="empty">Belum ada event.</div>'}</div></section>`;
}
function bindProfil(){
  const b = $("#logoutBtn");
  if (b) b.onclick = async () => { await api("/api/logout",{method:"POST",body:{}}); await load(); location.hash="#/"; route(); };
}

function viewMasuk(){
  return `<div class="form-card"><h2>Masuk</h2>
    <p class="meta">Akun hanya untuk member yang sudah disetujui admin.</p>
    <form id="loginForm">
      <label>Username<input name="username" required autocomplete="username"></label>
      <label>Kata sandi<input name="password" type="password" required autocomplete="current-password"></label>
      <div id="loginError"></div>
      <p><button class="primary-btn" style="width:100%">Masuk</button></p>
    </form>
    <p class="meta">Belum punya akun? <a href="#/daftar"><strong>Cara bergabung</strong></a></p>
    <div class="notice"><strong>Akun contoh versi awal</strong> (kata sandi semua <code>akspen123</code>):<br>
    rizieq (Super User) · adminutama · admin · sinta · bimo (Member)</div></div>`;
}
function bindMasuk(){
  $("#loginForm").onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      await api("/api/login",{method:"POST",body:{username:f.get("username"),password:f.get("password")}});
      await load(); toast("Selamat datang, "+DB.me.name); location.hash = "#/profil/"+DB.me.username; route();
    } catch(err){ $("#loginError").innerHTML = `<div class="error">${esc(err.message)}</div>`; }
  };
}

function viewDaftar(){
  return `<div class="form-card"><h2>Bergabung ke AKSPEN RUSA</h2>
    <div class="notice">Pendaftaran tidak terbuka bebas. Bergabunglah ke grup AKSPEN RUSA terlebih dahulu,
    lalu ajukan akun di sini. Akun aktif setelah admin menyetujui.</div>
    <form id="daftarForm">
      <label>Nama<input name="name" required></label>
      <label>Username<input name="username" required pattern="[a-zA-Z0-9_]+" title="Huruf, angka, garis bawah"></label>
      <label>Email<input name="email" type="email"></label>
      <label>Kata sandi (minimal 8 karakter)<input name="password" type="password" required minlength="8" autocomplete="new-password"></label>
      <label>Alasan bergabung / perkenalan<textarea name="reason" placeholder="Sudah gabung grup? Suka menulis apa?"></textarea></label>
      <div id="daftarMsg"></div>
      <p><button class="primary-btn" style="width:100%">Ajukan Akun</button></p>
    </form></div>`;
}
function bindDaftar(){
  $("#daftarForm").onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      const r = await api("/api/register-request",{method:"POST",body:Object.fromEntries(f)});
      $("#daftarMsg").innerHTML = `<div class="notice">${esc(r.message)}</div>`;
      e.target.reset();
    } catch(err){ $("#daftarMsg").innerHTML = `<div class="error">${esc(err.message)}</div>`; }
  };
}

/* editor penulis */
let editorState = {novelId:null, chapterId:null};
function viewEditor(novelId){
  if (!DB.me) return `<div class="form-card"><h2>Editor Penulis</h2>
    <p>Editor hanya untuk member terdaftar.</p><a class="primary-btn" href="#/daftar">Cara Bergabung</a></div>`;
  const mine = DB.novels.filter(n=>n.author_id===DB.me.id || isAdmin(DB.me.role));
  editorState.novelId = novelId || editorState.novelId || mine[0]?.id || null;
  const n = mine.find(x=>x.id===editorState.novelId);
  return `<div class="section-head"><h2>Editor Penulis</h2>
    <button class="primary-btn" id="newNovelBtn">+ Novel Baru</button></div>
  <div class="editor-grid">
    <div>${mine.length?mine.map(x=>`<button class="list-btn ${x.id===editorState.novelId?"active":""}" data-novel="${x.id}">
      <strong>${esc(x.title)}</strong><br><span class="meta">${x.chapters.length} bab · ${x.status}</span></button>`).join("")
      :'<div class="empty">Belum ada novel. Buat novel pertamamu.</div>'}</div>
    <div id="editorPane">${n?editorNovelPane(n):""}</div>
  </div>`;
}
function editorNovelPane(n){
  const c = n.chapters.find(x=>x.id===editorState.chapterId);
  return `<div class="card">
    <label>Judul novel<input id="edTitle" value="${esc(n.title)}"></label>
    <label>Sinopsis<textarea id="edSynopsis">${esc(n.synopsis)}</textarea></label>
    <label>Tag (pisah koma)<input id="edTags" value="${esc(n.tags.join(", "))}"></label>
    <label>Status<select id="edStatus">
      <option value="berjalan" ${n.status==="berjalan"?"selected":""}>Berjalan</option>
      <option value="tamat" ${n.status==="tamat"?"selected":""}>Tamat</option></select></label>
    <p><button class="soft-btn" id="saveNovelBtn">Simpan Novel</button>
    <a class="ghost-btn" href="#/novel/${n.id}">Lihat Detail</a></p>
    <h3>Bab</h3>
    ${n.chapters.map(x=>`<button class="list-btn ${x.id===editorState.chapterId?"active":""}" data-chapter="${x.id}">
      Bab ${x.number}: ${esc(x.title)} <span class="chip ${x.status==="draf"?"hold":""}">${x.status}</span></button>`).join("")}
    <p><button class="ghost-btn" id="newChapterBtn">+ Bab Baru</button></p>
    ${c?`<hr style="border-color:var(--line)">
    <label>Nomor bab<input id="chNumber" type="number" min="1" value="${c.number}"></label>
    <label>Judul bab<input id="chTitle" value="${esc(c.title)}"></label>
    <label>Isi bab<textarea id="chBody" style="min-height:260px">${esc(c.body)}</textarea></label>
    <p class="meta"><span id="wordCount"></span></p>
    <div class="hero-actions">
      <button class="ghost-btn" id="previewBtn">Pratinjau</button>
      <button class="soft-btn" id="draftBtn">Simpan Draf</button>
      <button class="primary-btn" id="publishBtn">Terbitkan Bab</button>
    </div>
    <div id="chapterPreview"></div>`:'<p class="meta">Pilih bab untuk mengedit, atau buat bab baru.</p>'}
  </div>`;
}
function bindEditor(){
  const refresh = async () => { await load(); route(); };
  $("#newNovelBtn")?.addEventListener("click", async () => {
    try {
      const n = await api("/api/novels",{method:"POST",body:{title:"Novel Tanpa Judul",synopsis:"",tags:[]}});
      editorState = {novelId:n.id, chapterId:null}; await refresh();
    } catch(e){ toast(e.message); }
  });
  document.querySelectorAll("[data-novel]").forEach(b=>b.onclick=()=>{
    editorState = {novelId:b.dataset.novel, chapterId:null}; route();
  });
  document.querySelectorAll("[data-chapter]").forEach(b=>b.onclick=()=>{
    editorState.chapterId = b.dataset.chapter; route();
  });
  const n = DB.novels.find(x=>x.id===editorState.novelId);
  if (!n) return;
  $("#saveNovelBtn")?.addEventListener("click", async () => {
    try {
      await api(`/api/novels/${n.id}`,{method:"PUT",body:{title:$("#edTitle").value,
        synopsis:$("#edSynopsis").value, status:$("#edStatus").value,
        tags:$("#edTags").value.split(",").map(s=>s.trim()).filter(Boolean)}});
      toast("Novel tersimpan."); await refresh();
    } catch(e){ toast(e.message); }
  });
  $("#newChapterBtn")?.addEventListener("click", async () => {
    try {
      const c = await api(`/api/novels/${n.id}/chapters`,{method:"POST",
        body:{title:"Bab Baru",body:"",status:"draf",number:n.chapters.length+1}});
      editorState.chapterId = c.id; await refresh();
    } catch(e){ toast(e.message); }
  });
  const body = $("#chBody");
  if (body) {
    const count = () => $("#wordCount").textContent =
      body.value.trim() ? body.value.trim().split(/\s+/).length+" kata" : "0 kata";
    body.oninput = count; count();
    const saveChapter = async status => {
      try {
        await api(`/api/novels/${n.id}/chapters/${editorState.chapterId}`,{method:"PUT",body:{
          title:$("#chTitle").value, body:body.value, status, number:+$("#chNumber").value}});
        toast(status==="terbit" ? "Bab diterbitkan." : "Draf tersimpan."); await refresh();
      } catch(e){ toast(e.message); }
    };
    $("#draftBtn").onclick = () => saveChapter("draf");
    $("#publishBtn").onclick = () => saveChapter("terbit");
    $("#previewBtn").onclick = () => {
      $("#chapterPreview").innerHTML = `<div class="reader" style="margin-top:18px">
        <p class="meta">Pratinjau</p><h2>Bab ${esc($("#chNumber").value)}: ${esc($("#chTitle").value)}</h2>
        <div class="reader-body">${esc(body.value)}</div></div>`;
    };
  }
}

/* admin bank data */
let adminTab = "ringkasan";
function viewAdmin(){
  if (!DB.me) return `<div class="form-card"><h2>Admin</h2><p>Bank data hanya untuk admin. Masuk dulu.</p>
    <a class="primary-btn" href="#/masuk">Masuk</a></div>`;
  if (!isAdmin(DB.me.role)) return `<div class="form-card"><h2>Admin</h2>
    <p>Role kamu ${ROLE_LABEL[DB.me.role]}. Bank data hanya bisa diakses Super User, Admin Utama, dan Admin.</p></div>`;
  if (!adminData) return '<div class="empty">Memuat bank data…</div>';
  const tabs = [["ringkasan","Ringkasan"],["materi","Materi"],["member","Member"],["pengajuan","Pengajuan Akun"],
    ["event","Event"],["hasil","Hasil Lomba"],["pengumuman","Pengumuman"],["arsip","Arsip"]];
  return `<div class="section-head"><h2>Bank Data Admin</h2>
    <span class="chip">${ROLE_LABEL[DB.me.role]}</span></div>
  <p class="meta">Halaman admin bebas salin-tempel untuk mengelola dan membagikan materi ke grup.</p>
  <div class="tabs">${tabs.map(([k,l])=>`<button data-tab="${k}" class="${adminTab===k?"active":""}">${l}</button>`).join("")}</div>
  <div id="adminPane">${adminPane()}</div>`;
}
function adminPane(){
  const d = adminData;
  if (adminTab==="ringkasan") return `<div class="grid">
    ${[["Materi",d.materi.length],["Pengguna",d.users.length],["Event",d.events.length],
       ["Pengajuan menunggu",d.applications.filter(a=>a.status==="menunggu").length],
       ["Pengumuman",d.notes.filter(n=>n.kind==="pengumuman").length],
       ["Arsip",d.notes.filter(n=>n.kind==="arsip").length]]
      .map(([l,v])=>`<div class="card"><div class="stats"><div><strong>${v}</strong><span>${l}</span></div></div></div>`).join("")}
    </div><section class="section"><div class="section-head"><h2>Izin Role</h2></div>
    <div class="table-wrap"><table><tr><th>Role</th><th>Kewenangan</th></tr>
    <tr><td>Super User</td><td>Pengawasan, keamanan, dan mengelola semua akun termasuk Admin Utama</td></tr>
    <tr><td>Admin Utama</td><td>Mengelola Admin Utama, Admin, dan pengguna</td></tr>
    <tr><td>Admin</td><td>Mengelola pengguna (Member dan Pengunjung)</td></tr>
    <tr><td>Member</td><td>Menulis novel, ikut event, menyimpan bacaan</td></tr>
    <tr><td>Pengunjung</td><td>Melihat halaman publik</td></tr></table></div></section>`;
  if (adminTab==="materi") return `<div class="grid-2">
    <div class="card"><h3>Materi Tersimpan</h3>
      ${d.materi.map(m=>`<div class="chapter-row"><span>${esc(m.title)}
        <span class="chip ${m.status==="hold"?"hold":""}">${m.status}</span><br>
        <span class="meta">${esc(m.theme)} · ${esc(userName(m.author_id))}</span></span>
        <span><button class="ghost-btn" data-edit-materi="${m.id}">Edit</button>
        <button class="ghost-btn danger" data-del-materi="${m.id}">Hapus</button></span></div>`).join("")}
    </div>
    <form class="card" id="materiForm"><h3 id="materiFormTitle">Tambah Materi</h3>
      <input type="hidden" name="id">
      <label>Judul<input name="title" required></label>
      <label>Tema<input name="theme" required></label>
      <label>Ringkasan<input name="summary"></label>
      <label>Isi materi<textarea name="body" style="min-height:200px"></textarea></label>
      <label>Status<select name="status"><option value="terbit">Terbit</option><option value="hold">Hold</option></select></label>
      <p><button class="primary-btn">Simpan Materi</button></p></form></div>`;
  if (adminTab==="member") return `<div class="table-wrap"><table>
    <tr><th>Nama</th><th>Username</th><th>Role</th><th>Bergabung</th><th>Aksi</th></tr>
    ${d.users.map(u=>`<tr><td>${esc(u.name)}</td><td>@${esc(u.username)}</td>
      <td><select data-role-user="${u.id}">${Object.keys(ROLE_LABEL).map(r=>
        `<option value="${r}" ${u.role===r?"selected":""}>${ROLE_LABEL[r]}</option>`).join("")}</select></td>
      <td>${esc(u.joined_at)}</td>
      <td><button class="ghost-btn danger" data-del-user="${u.id}">Hapus</button></td></tr>`).join("")}
    </table></div>
    <p class="meta">Server menegakkan izin: Admin hanya mengelola Member/Pengunjung, Admin Utama tidak bisa mengelola Super User.</p>`;
  if (adminTab==="pengajuan") return d.applications.length ? `<div class="grid-2">
    ${d.applications.map(a=>`<div class="card"><h3>${esc(a.name)}</h3>
      <p class="meta">@${esc(a.username)} · ${esc(a.email||"-")} · ${esc(a.created_at)}</p>
      <p>${esc(a.reason||"")}</p><span class="chip">${a.status}</span>
      ${a.status==="menunggu"?`<p><button class="primary-btn" data-approve="${a.id}">Setujui</button>
      <button class="ghost-btn danger" data-reject="${a.id}">Tolak</button></p>`:""}</div>`).join("")}</div>`
    : '<div class="empty">Belum ada pengajuan akun.</div>';
  if (adminTab==="event") return `<div class="grid-2">
    <div class="card"><h3>Event Tersimpan</h3>
      ${d.events.map(e=>`<div class="chapter-row"><span>${esc(e.title)}<br>
        <span class="meta">${e.status} · tenggat ${esc(e.deadline)} · ${e.participants.length} peserta</span></span>
        <button class="ghost-btn" data-edit-event="${e.id}">Edit</button></div>`).join("")}</div>
    <form class="card" id="eventForm"><h3 id="eventFormTitle">Tambah Event</h3>
      <input type="hidden" name="id">
      <label>Judul<input name="title" required></label>
      <label>Jenis<input name="kind" value="Lomba menulis"></label>
      <label>Deskripsi<textarea name="description"></textarea></label>
      <label>Tenggat<input name="deadline" type="date"></label>
      <label>Cara ikut<textarea name="how_to"></textarea></label>
      <label>Status<select name="status"><option value="berjalan">Berjalan</option><option value="selesai">Selesai</option></select></label>
      <label>Pemenang (satu per baris)<textarea name="winners"></textarea></label>
      <p><button class="primary-btn">Simpan Event</button></p></form></div>`;
  const kind = {hasil:"hasil",pengumuman:"pengumuman",arsip:"arsip"}[adminTab];
  const label = {hasil:"Hasil Lomba",pengumuman:"Pengumuman",arsip:"Arsip"}[adminTab];
  return `<div class="grid-2">
    <div>${d.notes.filter(n=>n.kind===kind).map(n=>`<div class="card" style="margin-bottom:12px">
      <h3>${esc(n.title)}</h3><p>${esc(n.body)}</p><p class="meta">${esc(n.created_at)}</p></div>`).join("")
      ||'<div class="empty">Belum ada data.</div>'}</div>
    <form class="card" id="noteForm"><h3>Tambah ${label}</h3>
      <input type="hidden" name="kind" value="${kind}">
      <label>Judul<input name="title" required></label>
      <label>Isi<textarea name="body"></textarea></label>
      <p><button class="primary-btn">Simpan</button></p></form></div>`;
}
async function reloadAdmin(){ adminData = await api("/api/admin"); await load(); route(); }
function bindAdmin(){
  document.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>{adminTab=b.dataset.tab; route();});
  const mf = $("#materiForm");
  if (mf) mf.onsubmit = async e => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(mf));
    try {
      if (f.id) await api(`/api/admin/materi/${f.id}`,{method:"PUT",body:f});
      else await api("/api/admin/materi",{method:"POST",body:f});
      toast("Materi tersimpan."); await reloadAdmin();
    } catch(err){ toast(err.message); }
  };
  document.querySelectorAll("[data-edit-materi]").forEach(b=>b.onclick=()=>{
    const m = adminData.materi.find(x=>x.id===b.dataset.editMateri), f = $("#materiForm");
    $("#materiFormTitle").textContent = "Edit Materi";
    for (const k of ["id","title","theme","summary","body","status"]) f.elements[k].value = m[k]||"";
    f.scrollIntoView({behavior:"smooth"});
  });
  document.querySelectorAll("[data-del-materi]").forEach(b=>b.onclick=async()=>{
    if (!confirm("Hapus materi ini?")) return;
    try { await api(`/api/admin/materi/${b.dataset.delMateri}`,{method:"DELETE"}); await reloadAdmin(); }
    catch(e){ toast(e.message); }
  });
  document.querySelectorAll("[data-role-user]").forEach(sel=>sel.onchange=async()=>{
    const u = adminData.users.find(x=>x.id===sel.dataset.roleUser);
    try {
      await api(`/api/admin/users/${u.id}`,{method:"PUT",body:{name:u.name,bio:u.bio,role:sel.value}});
      toast("Role diperbarui."); await reloadAdmin();
    } catch(e){ toast(e.message); await reloadAdmin(); }
  });
  document.querySelectorAll("[data-del-user]").forEach(b=>b.onclick=async()=>{
    if (!confirm("Hapus pengguna ini?")) return;
    try { await api(`/api/admin/users/${b.dataset.delUser}`,{method:"DELETE"}); await reloadAdmin(); }
    catch(e){ toast(e.message); }
  });
  document.querySelectorAll("[data-approve]").forEach(b=>b.onclick=async()=>{
    try { await api(`/api/admin/applications/${b.dataset.approve}/approve`,{method:"POST",body:{}});
      toast("Akun disetujui dan aktif sebagai Member."); await reloadAdmin(); } catch(e){ toast(e.message); }
  });
  document.querySelectorAll("[data-reject]").forEach(b=>b.onclick=async()=>{
    try { await api(`/api/admin/applications/${b.dataset.reject}/reject`,{method:"POST",body:{}});
      await reloadAdmin(); } catch(e){ toast(e.message); }
  });
  const ef = $("#eventForm");
  if (ef) ef.onsubmit = async e => {
    e.preventDefault(); const f = Object.fromEntries(new FormData(ef));
    f.winners = f.winners.split("\n").map(s=>s.trim()).filter(Boolean);
    try {
      if (f.id) await api(`/api/admin/events/${f.id}`,{method:"PUT",body:f});
      else await api("/api/admin/events",{method:"POST",body:f});
      toast("Event tersimpan."); await reloadAdmin();
    } catch(err){ toast(err.message); }
  };
  document.querySelectorAll("[data-edit-event]").forEach(b=>b.onclick=()=>{
    const ev = adminData.events.find(x=>x.id===b.dataset.editEvent), f = $("#eventForm");
    $("#eventFormTitle").textContent = "Edit Event";
    for (const k of ["id","title","kind","description","deadline","how_to","status"]) f.elements[k].value = ev[k]||"";
    f.elements.winners.value = (ev.winners||[]).join("\n");
    f.scrollIntoView({behavior:"smooth"});
  });
  const nf = $("#noteForm");
  if (nf) nf.onsubmit = async e => {
    e.preventDefault();
    try { await api("/api/admin/notes",{method:"POST",body:Object.fromEntries(new FormData(nf))});
      toast("Tersimpan di bank data."); await reloadAdmin(); } catch(err){ toast(err.message); }
  };
}

async function route(){
  const hash = location.hash.replace(/^#/,"") || "/";
  const parts = hash.split("/").filter(Boolean);
  renderChrome(hash);
  const app = $("#app");
  window.scrollTo(0,0);
  if (parts.length===0) app.innerHTML = viewBeranda();
  else if (parts[0]==="materi" && parts[1]) app.innerHTML = viewMateriDetail(parts[1]);
  else if (parts[0]==="materi") { app.innerHTML = viewMateri(); bindMateri(); }
  else if (parts[0]==="novel" && parts[1]) app.innerHTML = viewNovelDetail(parts[1]);
  else if (parts[0]==="novel") { app.innerHTML = viewNovelList(); bindNovelList(); }
  else if (parts[0]==="baca") { app.innerHTML = viewReader(parts[1],parts[2]); bindReader(parts[1],parts[2]); }
  else if (parts[0]==="event" && parts[1]) { app.innerHTML = viewEventDetail(parts[1]); bindEventDetail(parts[1]); }
  else if (parts[0]==="event") app.innerHTML = viewEventList();
  else if (parts[0]==="profil") { app.innerHTML = viewProfil(parts[1]); bindProfil(); }
  else if (parts[0]==="masuk") { app.innerHTML = viewMasuk(); bindMasuk(); }
  else if (parts[0]==="daftar") { app.innerHTML = viewDaftar(); bindDaftar(); }
  else if (parts[0]==="editor") { app.innerHTML = viewEditor(parts[1]); bindEditor(); }
  else if (parts[0]==="admin") {
    if (isAdmin(DB.me) && !adminData) {
      app.innerHTML = viewAdmin();
      try { adminData = await api("/api/admin"); } catch(e){ toast(e.message); }
    }
    app.innerHTML = viewAdmin(); bindAdmin();
  }
  else app.innerHTML = '<div class="empty">Halaman tidak ditemukan. <a href="#/">Ke Beranda</a></div>';
  renderChrome(hash);
}
window.addEventListener("hashchange", route);
load().then(route).catch(e => { $("#app").innerHTML = `<div class="error">Gagal memuat: ${esc(e.message)}</div>`; });
