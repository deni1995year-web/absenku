
// ===================== DATA =====================
let DB = {
  settings: {
    schoolLat: -4.5217,
    schoolLng: 103.4915,
    radius: 50,
    jamMasuk: "07:00",
    jamPulang: "15:00"
  },
  users: [
    { id: 1, nama: "Administrator", username: "admin", password: "admin123", jabatan: "Administrator", role: "admin" },
    { id: 2, nama: "Budi Santoso, S.Pd", username: "guru01", password: "guru123", jabatan: "Guru Matematika", role: "guru" },
    { id: 3, nama: "Siti Rahayu, S.Pd", username: "guru02", password: "guru123", jabatan: "Guru Bahasa Indonesia", role: "guru" },
    { id: 4, nama: "Ahmad Fauzi", username: "tendik01", password: "guru123", jabatan: "Staf TU", role: "tendik" }
  ],
  absensi: []
};

function loadDB() {
  try {
    const s = localStorage.getItem('smpn10_db');
    if (s) DB = JSON.parse(s);
  } catch(e) {
    localStorage.removeItem('smpn10_db');
    console.warn('DB reset karena data korup');
  }
}
function saveDB() {
  localStorage.setItem('smpn10_db', JSON.stringify(DB));
}
loadDB();

// ===================== STATE =====================
let currentUser = null;
let currentView = '';
let absenMap = null, settingsMap = null;
let absenMarker = null, schoolMarker = null, radiusCircle = null;
let userLat = null, userLng = null;
let cameraStream = null;
let capturedPhoto = null;
let pendingAbsenType = null;

// ===================== UTILS =====================
function today() { return new Date().toISOString().slice(0,10); }
function nowTime() { return new Date().toTimeString().slice(0,5); }
function fmtDate(d) {
  return new Date(d).toLocaleDateString('id-ID',{weekday:'short',day:'2-digit',month:'short',year:'numeric'});
}
function haversine(lat1,lng1,lat2,lng2) {
  const R=6371000, dLat=(lat2-lat1)*Math.PI/180, dLng=(lng2-lng1)*Math.PI/180;
  const a=Math.sin(dLat/2)**2+Math.cos(lat1*Math.PI/180)*Math.cos(lat2*Math.PI/180)*Math.sin(dLng/2)**2;
  return R*2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a));
}
function toast(msg, type='info') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  const icons = {success:'✅',error:'❌',info:'ℹ️'};
  el.innerHTML = `<span>${icons[type]||'ℹ️'}</span><span>${msg}</span>`;
  document.getElementById('toast-container').appendChild(el);
  setTimeout(()=>{ el.classList.add('hide'); setTimeout(()=>el.remove(),400); },3500);
}
function show(id) { document.getElementById(id).classList.remove('hidden'); }
function hide(id) { document.getElementById(id).classList.add('hidden'); }
function $(id) { return document.getElementById(id); }

// ===================== AUTH =====================
function login(username, password) {
  return DB.users.find(u => u.username===username && u.password===password) || null;
}
function setUser(u) {
  currentUser = u;
  $('sidebar-user').innerHTML = `
    <div class="user-info">
      <div class="user-avatar">${u.nama.charAt(0)}</div>
      <div><div class="user-name">${u.nama}</div><div class="user-role">${u.jabatan}</div></div>
    </div>`;
  buildNav();
}

// ===================== NAVIGATION =====================
function buildNav() {
  const isAdmin = currentUser.role === 'admin';
  const items = [
    { view:'absen', icon:'📋', label:'Absen Harian', roles:['guru','tendik','admin'] },
    { view:'dashboard', icon:'📊', label:'Dashboard', roles:['admin'] },
    { view:'laporan', icon:'📄', label:'Laporan', roles:['admin'] },
    { view:'pegawai', icon:'👥', label:'Data Pegawai', roles:['admin'] },
    { view:'pengaturan', icon:'⚙️', label:'Pengaturan', roles:['admin'] },
  ];
  const nav = $('sidebar-nav');
  nav.innerHTML = '';
  items.filter(i=>i.roles.includes(currentUser.role)).forEach(item=>{
    const div = document.createElement('div');
    div.className = 'nav-item';
    div.dataset.view = item.view;
    div.innerHTML = `<span class="nav-icon">${item.icon}</span><span>${item.label}</span>`;
    div.onclick = () => switchView(item.view);
    nav.appendChild(div);
  });
  const first = isAdmin ? 'dashboard' : 'absen';
  switchView(first);
}

function switchView(view) {
  currentView = view;
  document.querySelectorAll('.view').forEach(v=>v.classList.add('hidden'));
  document.querySelectorAll('.nav-item').forEach(n=>{
    n.classList.toggle('active', n.dataset.view===view);
  });
  const titles = {dashboard:'Dashboard',absen:'Absen Harian',laporan:'Laporan Absensi',pegawai:'Data Pegawai',pengaturan:'Pengaturan'};
  $('topbar-title').textContent = titles[view]||view;
  show(`view-${view}`);
  if (view==='dashboard') renderDashboard();
  else if (view==='absen') initAbsen();
  else if (view==='laporan') initLaporan();
  else if (view==='pegawai') renderPegawai();
  else if (view==='pengaturan') initPengaturan();
}

// ===================== CLOCK =====================
function startClock() {
  function tick() {
    const now = new Date();
    $('live-clock').textContent = now.toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
  }
  tick(); setInterval(tick,1000);
}

// ===================== DASHBOARD =====================
function renderDashboard() {
  $('dash-date').textContent = fmtDate(today());
  const todayRec = DB.absensi.filter(a=>a.tanggal===today());
  const hadir = todayRec.filter(a=>a.masuk).length;
  const terlambat = todayRec.filter(a=>a.status==='Terlambat').length;
  const total = DB.users.filter(u=>u.role!=='admin').length;
  const alpha = total - hadir;
  $('stats-grid').innerHTML = `
    <div class="stat-card"><div class="stat-icon blue">👥</div><div><div class="stat-value">${total}</div><div class="stat-label">Total Pegawai</div></div></div>
    <div class="stat-card"><div class="stat-icon green">✅</div><div><div class="stat-value">${hadir}</div><div class="stat-label">Hadir Hari Ini</div></div></div>
    <div class="stat-card"><div class="stat-icon yellow">⏰</div><div><div class="stat-value">${terlambat}</div><div class="stat-label">Terlambat</div></div></div>
    <div class="stat-card"><div class="stat-icon red">❌</div><div><div class="stat-value">${alpha}</div><div class="stat-label">Tidak Hadir</div></div></div>`;
  const tbody = $('today-tbody');
  tbody.innerHTML = '';
  DB.users.filter(u=>u.role!=='admin').forEach(u=>{
    const rec = todayRec.find(a=>a.userId===u.id);
    const status = rec ? rec.status : 'Alpha';
    const cls = status==='Hadir'?'hadir':status==='Terlambat'?'terlambat':'alpha';
    tbody.innerHTML += `<tr>
      <td>${u.nama}</td><td>${u.jabatan}</td>
      <td>${rec?.masuk||'–'}</td><td>${rec?.pulang||'–'}</td>
      <td><span class="badge ${cls}">${status}</span></td>
    </tr>`;
  });
  const activity = $('recent-activity');
  const recent = [...DB.absensi].sort((a,b)=>b.createdAt-a.createdAt).slice(0,8);
  activity.innerHTML = recent.map(r=>{
    const u = DB.users.find(u=>u.id===r.userId);
    const dot = r.status==='Hadir'?'green':r.status==='Terlambat'?'yellow':'blue';
    return `<div class="activity-item">
      <div class="activity-dot ${dot}"></div>
      <div><div class="activity-text"><strong>${u?.nama}</strong> – ${r.status}</div>
      <div class="activity-time">${fmtDate(r.tanggal)} | Masuk: ${r.masuk||'–'}</div></div>
    </div>`;
  }).join('') || '<p style="color:var(--text-muted);padding:12px">Belum ada aktivitas.</p>';
}

// ===================== ABSEN =====================
function initAbsen() {
  $('absen-radius-display').textContent = DB.settings.radius + ' m';
  const rec = getTodayRecord();
  $('disp-masuk').textContent = rec?.masuk || '–';
  $('disp-pulang').textContent = rec?.pulang || '–';
  $('btn-absen-masuk').disabled = !!rec?.masuk;
  $('btn-absen-pulang').disabled = !rec?.masuk || !!rec?.pulang;
  renderMyHistory();
  setTimeout(()=>{
    if (!absenMap) {
      absenMap = L.map('absen-map').setView([DB.settings.schoolLat, DB.settings.schoolLng], 16);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© OpenStreetMap'}).addTo(absenMap);
    }
    absenMap.setView([DB.settings.schoolLat, DB.settings.schoolLng], 16);
    if (schoolMarker) absenMap.removeLayer(schoolMarker);
    schoolMarker = L.marker([DB.settings.schoolLat, DB.settings.schoolLng])
      .bindPopup('🏫 SMPN 10 Kaur').addTo(absenMap).openPopup();
    if (radiusCircle) absenMap.removeLayer(radiusCircle);
    radiusCircle = L.circle([DB.settings.schoolLat, DB.settings.schoolLng],{radius:DB.settings.radius,color:'#4f46e5',fillOpacity:0.1}).addTo(absenMap);
    getLocation();
  },200);
}

function getLocation() {
  $('absen-status-text').textContent = 'Mendapatkan lokasi GPS...';
  if (!navigator.geolocation) { toast('Geolokasi tidak didukung','error'); return; }
  navigator.geolocation.getCurrentPosition(pos=>{
    userLat = pos.coords.latitude;
    userLng = pos.coords.longitude;
    const dist = Math.round(haversine(userLat,userLng,DB.settings.schoolLat,DB.settings.schoolLng));
    $('absen-distance').textContent = dist + ' m';
    if (absenMarker) absenMap.removeLayer(absenMarker);
    absenMarker = L.marker([userLat,userLng],{icon:L.divIcon({className:'',html:'<div style="background:#10b981;border:3px solid #fff;border-radius:50%;width:20px;height:20px;box-shadow:0 2px 8px rgba(0,0,0,0.3)"></div>',iconSize:[20,20],iconAnchor:[10,10]})}).bindPopup('📍 Lokasi Anda').addTo(absenMap);
    absenMap.fitBounds([[userLat,userLng],[DB.settings.schoolLat,DB.settings.schoolLng]],{padding:[30,30]});
    const inRadius = dist <= DB.settings.radius;
    const banner = $('absen-status-banner');
    banner.className = 'absen-status-banner ' + (inRadius?'success':'danger');
    $('absen-status-icon').textContent = inRadius?'✅':'❌';
    $('absen-status-text').textContent = inRadius ? `Anda dalam radius sekolah (${dist}m)` : `Di luar radius! Jarak: ${dist}m (maks: ${DB.settings.radius}m)`;
    $('absen-loc-status').textContent = inRadius ? '✅ Dalam Radius' : '❌ Luar Radius';
    $('btn-absen-masuk').disabled = !inRadius || !!getTodayRecord()?.masuk;
    $('btn-absen-pulang').disabled = !inRadius || !getTodayRecord()?.masuk || !!getTodayRecord()?.pulang;
  }, ()=>{ toast('Gagal mendapatkan lokasi. Izinkan akses GPS.','error'); });
}

function getTodayRecord() {
  return DB.absensi.find(a=>a.userId===currentUser.id && a.tanggal===today());
}

function startCamera(type) {
  pendingAbsenType = type;
  show('camera-section');
  hide('preview-photo');
  hide('btn-confirm-absen');
  capturedPhoto = null;
  navigator.mediaDevices.getUserMedia({video:{facingMode:'user'},audio:false})
    .then(s=>{ cameraStream=s; $('camera-video').srcObject=s; })
    .catch(()=>toast('Tidak bisa akses kamera','error'));
}

function capturePhoto() {
  const video = $('camera-video');
  const canvas = $('camera-canvas');
  canvas.width = video.videoWidth; canvas.height = video.videoHeight;
  canvas.getContext('2d').drawImage(video,0,0);
  capturedPhoto = canvas.toDataURL('image/jpeg',0.7);
  const prev = $('preview-photo');
  prev.src = capturedPhoto; show('preview-photo');
  stopCamera(); show('btn-confirm-absen');
}

function stopCamera() {
  if (cameraStream) { cameraStream.getTracks().forEach(t=>t.stop()); cameraStream=null; }
  $('camera-video').srcObject=null;
}

function confirmAbsen() {
  const now = nowTime();
  const [hm, hpulang] = [DB.settings.jamMasuk, DB.settings.jamPulang];
  let rec = getTodayRecord();
  if (pendingAbsenType==='masuk') {
    const status = now <= hm ? 'Hadir' : 'Terlambat';
    if (rec) { rec.masuk=now; rec.status=status; rec.foto=capturedPhoto; }
    else {
      DB.absensi.push({id:Date.now(),userId:currentUser.id,tanggal:today(),masuk:now,pulang:null,status,foto:capturedPhoto,createdAt:Date.now()});
    }
    toast(`Absen masuk berhasil! Status: ${status}`,'success');
  } else {
    if (rec) { rec.pulang=now; }
    toast('Absen pulang berhasil!','success');
  }
  saveDB();
  hide('camera-section');
  capturedPhoto=null; pendingAbsenType=null;
  const updated = getTodayRecord();
  $('disp-masuk').textContent = updated?.masuk||'–';
  $('disp-pulang').textContent = updated?.pulang||'–';
  $('btn-absen-masuk').disabled = true;
  $('btn-absen-pulang').disabled = !!updated?.pulang;
  renderMyHistory();
}

function renderMyHistory() {
  const mine = DB.absensi.filter(a=>a.userId===currentUser.id).sort((a,b)=>b.tanggal.localeCompare(a.tanggal)).slice(0,15);
  $('my-history-tbody').innerHTML = mine.map(r=>{
    const cls = r.status==='Hadir'?'hadir':r.status==='Terlambat'?'terlambat':'alpha';
    return `<tr><td>${fmtDate(r.tanggal)}</td><td>${r.masuk||'–'}</td><td>${r.pulang||'–'}</td><td><span class="badge ${cls}">${r.status}</span></td></tr>`;
  }).join('') || '<tr><td colspan="4" style="text-align:center;color:var(--text-muted)">Belum ada data</td></tr>';
}

// ===================== LAPORAN =====================
function initLaporan() {
  const bulanEl = $('filter-bulan');
  const tahunEl = $('filter-tahun');
  const bulanNames = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
  bulanEl.innerHTML = bulanNames.map((b,i)=>`<option value="${i+1}" ${new Date().getMonth()===i?'selected':''}>${b}</option>`).join('');
  const yr = new Date().getFullYear();
  tahunEl.innerHTML = [yr-1,yr,yr+1].map(y=>`<option value="${y}" ${y===yr?'selected':''}>${y}</option>`).join('');
  const userSel = $('filter-user');
  if (currentUser.role==='admin') {
    show('filter-user-wrap');
    userSel.innerHTML = '<option value="">Semua</option>' + DB.users.filter(u=>u.role!=='admin').map(u=>`<option value="${u.id}">${u.nama}</option>`).join('');
  } else {
    hide('filter-user-wrap');
  }
  renderLaporan();
}

function renderLaporan() {
  const bulan = parseInt($('filter-bulan').value);
  const tahun = parseInt($('filter-tahun').value);
  const userId = currentUser.role==='admin' ? ($('filter-user').value||null) : currentUser.id;
  let data = DB.absensi.filter(a=>{
    const d = new Date(a.tanggal);
    return d.getMonth()+1===bulan && d.getFullYear()===tahun && (userId ? a.userId==userId : true);
  }).sort((a,b)=>b.tanggal.localeCompare(a.tanggal));
  $('laporan-tbody').innerHTML = data.map(r=>{
    const u = DB.users.find(u=>u.id===r.userId);
    const cls = r.status==='Hadir'?'hadir':r.status==='Terlambat'?'terlambat':'alpha';
    const fotoBtn = r.foto ? `<button class="btn-icon" onclick="showFoto('${r.id}')">🖼️</button>` : '–';
    return `<tr><td>${fmtDate(r.tanggal)}</td><td>${u?.nama||'?'}</td><td>${u?.jabatan||'?'}</td><td>${r.masuk||'–'}</td><td>${r.pulang||'–'}</td><td><span class="badge ${cls}">${r.status}</span></td><td>${fotoBtn}</td></tr>`;
  }).join('') || '<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:20px">Tidak ada data</td></tr>';
}

function showFoto(id) {
  const rec = DB.absensi.find(a=>a.id==id);
  if (rec?.foto) { $('modal-foto-img').src=rec.foto; show('modal-foto'); }
}

function exportCSV() {
  const bulan = parseInt($('filter-bulan').value);
  const tahun = parseInt($('filter-tahun').value);
  let data = DB.absensi.filter(a=>{ const d=new Date(a.tanggal); return d.getMonth()+1===bulan && d.getFullYear()===tahun; });
  let csv = 'Tanggal,Nama,Jabatan,Masuk,Pulang,Status\n';
  data.forEach(r=>{ const u=DB.users.find(u=>u.id===r.userId); csv+=`${r.tanggal},${u?.nama},${u?.jabatan},${r.masuk||''},${r.pulang||''},${r.status}\n`; });
  const a=document.createElement('a'); a.href='data:text/csv;charset=utf-8,\uFEFF'+encodeURIComponent(csv);
  a.download=`Absensi_SMPN10_${bulan}_${tahun}.csv`; a.click();
}

// ===================== PEGAWAI =====================
function renderPegawai() {
  $('pegawai-tbody').innerHTML = DB.users.map(u=>`
    <tr>
      <td>${u.nama}</td><td>${u.username}</td><td>${u.jabatan}</td>
      <td><span class="badge hadir">${u.role}</span></td>
      <td>
        <button class="btn-icon edit" onclick="editPegawai(${u.id})">✏️</button>
        ${u.id!==1?`<button class="btn-icon delete" onclick="deletePegawai(${u.id})">🗑️</button>`:''}
      </td>
    </tr>`).join('');
}

function openModalPegawai(u=null) {
  $('modal-pegawai-title').textContent = u ? 'Edit Pegawai' : 'Tambah Pegawai';
  $('peg-id').value = u?.id||'';
  $('peg-nama').value = u?.nama||'';
  $('peg-username').value = u?.username||'';
  $('peg-password').value = '';
  $('peg-jabatan').value = u?.jabatan||'';
  $('peg-role').value = u?.role||'guru';
  show('modal-pegawai');
}

function editPegawai(id) { openModalPegawai(DB.users.find(u=>u.id===id)); }

function deletePegawai(id) {
  if (!confirm('Hapus pegawai ini?')) return;
  DB.users = DB.users.filter(u=>u.id!==id);
  saveDB(); renderPegawai(); toast('Pegawai dihapus','success');
}

function savePegawai(e) {
  e.preventDefault();
  const id = $('peg-id').value;
  const data = { nama:$('peg-nama').value, username:$('peg-username').value, jabatan:$('peg-jabatan').value, role:$('peg-role').value };
  const pwd = $('peg-password').value;
  if (id) {
    const u = DB.users.find(u=>u.id==id);
    Object.assign(u, data); if (pwd) u.password=pwd;
  } else {
    if (!pwd) { toast('Password wajib diisi','error'); return; }
    DB.users.push({id:Date.now(),...data,password:pwd});
  }
  saveDB(); hide('modal-pegawai'); renderPegawai(); toast('Data tersimpan','success');
}

// ===================== PENGATURAN =====================
function initPengaturan() {
  $('set-lat').value = DB.settings.schoolLat;
  $('set-lng').value = DB.settings.schoolLng;
  $('set-radius').value = DB.settings.radius;
  $('set-jam-masuk').value = DB.settings.jamMasuk;
  $('set-jam-pulang').value = DB.settings.jamPulang;
  setTimeout(()=>{
    if (!settingsMap) {
      settingsMap = L.map('settings-map').setView([DB.settings.schoolLat, DB.settings.schoolLng],16);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© OpenStreetMap'}).addTo(settingsMap);
    }
    let setMarker = L.marker([DB.settings.schoolLat,DB.settings.schoolLng],{draggable:true}).addTo(settingsMap).bindPopup('🏫 SMPN 10 Kaur').openPopup();
    let setCircle = L.circle([DB.settings.schoolLat,DB.settings.schoolLng],{radius:DB.settings.radius,color:'#4f46e5',fillOpacity:0.1}).addTo(settingsMap);
    settingsMap.on('click',e=>{
      setMarker.setLatLng(e.latlng); setCircle.setLatLng(e.latlng);
      $('set-lat').value=e.latlng.lat.toFixed(6); $('set-lng').value=e.latlng.lng.toFixed(6);
    });
    setMarker.on('dragend',e=>{
      const ll=e.target.getLatLng(); setCircle.setLatLng(ll);
      $('set-lat').value=ll.lat.toFixed(6); $('set-lng').value=ll.lng.toFixed(6);
    });
  },200);
}

// ===================== EVENTS =====================
document.addEventListener('DOMContentLoaded',()=>{
  startClock();

  // Login
  $('login-form').onsubmit = e=>{
    e.preventDefault();
    const u = login($('login-username').value.trim(), $('login-password').value);
    if (!u) { show('login-error'); return; }
    hide('login-error');
    currentUser = u;
    hide('page-login');
    const appEl = document.getElementById('page-app');
    appEl.classList.remove('hidden');
    appEl.style.display = 'flex';
    setUser(u);
  };

  // Logout
  $('btn-logout').onclick = ()=>{
    if (!confirm('Yakin ingin keluar?')) return;
    currentUser=null; stopCamera();
    hide('page-app'); show('page-login');
    $('login-username').value=''; $('login-password').value='';
  };

  // Sidebar toggle
  $('menu-toggle').onclick = ()=>document.getElementById('sidebar').classList.toggle('open');

  // Absen buttons
  $('btn-absen-masuk').onclick = ()=>startCamera('masuk');
  $('btn-absen-pulang').onclick = ()=>{ pendingAbsenType='pulang'; confirmAbsen(); };
  $('btn-capture').onclick = capturePhoto;
  $('btn-cancel-cam').onclick = ()=>{ stopCamera(); hide('camera-section'); };
  $('btn-confirm-absen').onclick = confirmAbsen;

  // Laporan
  $('btn-filter-laporan').onclick = renderLaporan;
  $('btn-export-laporan').onclick = exportCSV;

  // Pegawai modal
  $('btn-add-pegawai').onclick = ()=>openModalPegawai();
  $('modal-pegawai-close').onclick = ()=>hide('modal-pegawai');
  $('modal-pegawai-cancel').onclick = ()=>hide('modal-pegawai');
  $('form-pegawai').onsubmit = savePegawai;
  $('modal-foto-close').onclick = ()=>hide('modal-foto');

  // Pengaturan save
  $('btn-save-lokasi').onclick = ()=>{
    DB.settings.schoolLat = parseFloat($('set-lat').value);
    DB.settings.schoolLng = parseFloat($('set-lng').value);
    saveDB(); toast('Lokasi sekolah disimpan','success');
    if (settingsMap) { settingsMap.setView([DB.settings.schoolLat,DB.settings.schoolLng],16); }
  };
  $('btn-save-config').onclick = ()=>{
    DB.settings.radius = parseInt($('set-radius').value);
    DB.settings.jamMasuk = $('set-jam-masuk').value;
    DB.settings.jamPulang = $('set-jam-pulang').value;
    saveDB(); toast('Konfigurasi tersimpan','success');
  };

  // Close modals on overlay click
  $('modal-pegawai').onclick = e=>{ if(e.target===$('modal-pegawai')) hide('modal-pegawai'); };
  $('modal-foto').onclick = e=>{ if(e.target===$('modal-foto')) hide('modal-foto'); };
});
