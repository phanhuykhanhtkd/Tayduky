// =====================================================================
//  BỒI DƯỠNG SÂU (theo lối chơi bản gốc)
//   Tiên sủng: Tư chất % · Chia điểm · Thiên phú ngũ hành · Kỹ năng có cấp (Linh Châu) · Đổi kỹ năng
//   Thú cưỡi : Tư chất % · Lực · 3 dòng thuộc tính (mở ở luyện 1/4/7, tẩy được) · Ngự kỹ
//   Trận đấu : áp các hiệu ứng trên vào đơn vị (gọi từ game/battle.js)
// =====================================================================
const D = require('./data');
const X = require('./data2');

const own = (o, k) => (typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
const int = (v, min, max) => { const n = Math.floor(Number(v)); return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : null; };
const fmt = (n) => Number(n).toLocaleString('vi-VN');
const hash = (s) => { let h = 2166136261; for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; } return h; };
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

// ---------------------------------------------------------------------
//  Vật phẩm mới
// ---------------------------------------------------------------------
Object.assign(D.ITEMS, {
  linh_chau: { name: 'Linh Châu', icon: '🔮', type: 'material', price: 3000, sell: 300, desc: 'Ngọc tụ linh khí – nâng cấp kỹ năng của Tiên sủng (mỗi viên +100 điểm).' },
  linh_tuy: { name: 'Linh Tủy Dịch', icon: '💧', type: 'material', price: 0, priceVang: 20, sell: 500, desc: 'Tẩy kinh phạt tủy – tăng 1% Tư chất cho Tiên sủng (đến mức tối đa của loài).' },
  luyen_thach: { name: 'Luyện Mã Thạch', icon: '🪨', type: 'material', price: 8000, sell: 800, desc: 'Đá luyện của Bật Mã Ôn – dùng để tẩy lại một dòng thuộc tính của thú cưỡi.' },
});
const SHOP_EXTRA = [{ id: 'linh_chau', cur: 'bac' }, { id: 'luyen_thach', cur: 'bac' }, { id: 'linh_tuy', cur: 'vang' }];

// ---------------------------------------------------------------------
//  TIÊN SỦNG
// ---------------------------------------------------------------------
const PT_PER_LV = 2; // điểm tiềm năng mỗi cấp của Tiên sủng
const PT_KEYS = ['the', 'luc', 'phap', 'nhanh'];
const PT_NAME = { the: 'Thể', luc: 'Lực', phap: 'Pháp', nhanh: 'Nhanh' };
// mỗi điểm cộng thẳng vào chỉ số (sau tư chất)
const PT_EFF = { the: { maxHp: 5, def: 0.4 }, luc: { atk: 1 }, phap: { matk: 1, maxMp: 2 }, nhanh: { spd: 0.5 } };

// Thiên phú theo hệ của loài (hiệu ứng chạy trong trận – xem battleMods)
const TALENT = {
  kim: { name: 'Kim Hành', fx: 'Phá Giáp', desc: '+8% tỉ lệ bạo kích.' },
  moc: { name: 'Mộc Hành', fx: 'Trường Sinh', desc: '+10% khí huyết tối đa.' },
  thuy: { name: 'Thủy Hành', fx: 'Hồi Nguyên', desc: 'Mỗi hiệp hồi 3% khí huyết.' },
  hoa: { name: 'Hỏa Hành', fx: 'Huyền Kích', desc: 'Đánh quái tăng 20% sát thương chiêu công.' },
  tho: { name: 'Thổ Hành', fx: 'Hậu Thổ', desc: 'Giảm 10% sát thương phải nhận.' },
};

function grade(p) { const sp = D.getSpecies(p.sid); return sp ? sp.grade : 0; }
function element(p) { const sp = D.getSpecies(p.sid); return sp ? sp.element : null; }
function aptMax(p) { return 110 + grade(p) + (p.mut ? 2 : 0) + (D.getSpecies(p.sid)?.than ? 3 : 0); }
function rollApt(p) { const mx = aptMax(p); return Math.min(mx - 1, rnd(92, mx - 3)); }

// bổ sung dữ liệu cho Tiên sủng cũ (tư chất cố định theo mã để không đổi mỗi lần nạp)
function ensurePet(p) {
  if (!Number.isInteger(p.apt)) { const mx = aptMax(p); p.apt = 92 + (hash(p.uid) % Math.max(1, mx - 94)); }
  p.apt = Math.max(85, Math.min(aptMax(p), p.apt));
  if (!p.pt || typeof p.pt !== 'object') p.pt = {};
  for (const k of PT_KEYS) p.pt[k] = Math.max(0, int(p.pt[k], 0, 99999) || 0);
  if (!p.sl || typeof p.sl !== 'object') p.sl = {};
  if (p.ovr && typeof p.ovr !== 'object') p.ovr = undefined;
  // điểm đã chia không vượt tổng điểm hiện có (phòng dữ liệu cũ)
  let over = ptSpent(p) - ptTotal(p);
  for (const k of [...PT_KEYS].reverse()) { if (over <= 0) break; const d = Math.min(over, p.pt[k]); p.pt[k] -= d; over -= d; }
  return p;
}
const ptTotal = (p) => Math.max(0, (p.lvl - 1) * PT_PER_LV);
const ptSpent = (p) => PT_KEYS.reduce((s, k) => s + ((p.pt && p.pt[k]) || 0), 0);
const ptFree = (p) => Math.max(0, ptTotal(p) - ptSpent(p));

// chỉ số Tiên sủng: tư chất nhân chỉ số gốc, rồi cộng điểm tiềm năng, rồi thiên phú dạng chỉ số
function petMods(p, st) {
  if (!p || !st) return st;
  ensurePet(p);
  const m = p.apt / 100;
  for (const k of ['maxHp', 'atk', 'matk', 'def', 'mdef']) if (st[k] != null) st[k] = Math.round(st[k] * m);
  if (st.spd != null) st.spd = Math.round(st.spd * Math.sqrt(m));
  for (const k of PT_KEYS) { const v = p.pt[k] || 0; if (!v) continue; for (const [s, e] of Object.entries(PT_EFF[k])) if (st[s] != null) st[s] = Math.round(st[s] + v * e); }
  const el = element(p);
  if (el === 'moc') st.maxHp = Math.round(st.maxHp * 1.1);
  if (el === 'kim') st.crit = (st.crit || 5) + 8;
  return st;
}

// ---------- kỹ năng Tiên sủng có cấp ----------
const SK_MAX = 5;
const skNeed = (lv) => 200 * lv;              // điểm cần để lên cấp kế
const skPetLv = (lv) => 10 * lv;             // cấp Tiên sủng tối thiểu để lên cấp kế
const skPower = (lv) => 1 + 0.08 * (Math.max(1, lv) - 1); // +8% uy lực mỗi cấp
function skInfo(p, k) { const r = (p.sl && p.sl[k]) || {}; return { lv: Math.max(1, Math.min(SK_MAX, r.lv || 1)), xp: Math.max(0, r.xp || 0) }; }

// danh sách kỹ năng Tiên sủng (có tính ô đã Đổi)
function applyOverrides(p, list) {
  const out = [...list];
  for (const [i, k] of Object.entries(p.ovr || {})) { const n = +i; if (n >= 0 && n < out.length && D.SKILLS[k] && !out.includes(k)) out[n] = k; }
  return out;
}
// kho kỹ năng có thể Đổi ra: kỹ năng thường của các loài (bỏ tuyệt kỹ Thần sủng)
let POOL = null;
function rerollPool() {
  if (POOL) return POOL;
  const set = new Set();
  for (const f of D.FORMS || []) for (const el of D.ELEMENT_KEYS) { const sp = D.getSpecies(D.speciesId(f.id, el, 0)); if (sp) sp.skills.forEach((k) => { if (!k.startsWith('ts_') && D.SKILLS[k]) set.add(k); }); }
  Object.values(D.ITEMS).forEach((it) => { if (it.type === 'book' && D.SKILLS[it.teach]) set.add(it.teach); });
  return (POOL = [...set]);
}

function petExtraView(p) {
  ensurePet(p);
  const el = element(p), T = TALENT[el];
  return {
    apt: p.apt, aptMax: aptMax(p), pt: { ...p.pt }, ptFree: ptFree(p), ptTotal: ptTotal(p),
    talent: T ? { el, name: T.name, fx: T.fx, desc: T.desc } : null,
    sl: Object.fromEntries(Object.keys(p.sl || {}).map((k) => [k, skInfo(p, k)])),
  };
}

// ---------------------------------------------------------------------
//  THÚ CƯỠI
// ---------------------------------------------------------------------
// dòng thuộc tính: [tên, đơn vị, khoảng giá trị]
const LINES = {
  hutphap: ['Hút pháp', ' MP', [1, 4]],
  huthuyet: ['Hút huyết', '%', [1, 3]],
  hothan: ['Hộ thân', '%', [1, 4]],
  bao: ['Bạo kích', '%', [1, 4]],
  ne: ['Né tránh', '%', [1, 4]],
  toc: ['Tốc độ', '%', [2, 6]],
};
const LINE_KEYS = Object.keys(LINES);
const LINE_OPEN = [1, 4, 7]; // luyện mở dòng 1, 2, 3
// Ngự kỹ: kỹ năng riêng của thú cưỡi khi vào trận (một nửa khi đấu với người chơi)
const NGU = {
  tienphong: { name: 'Tiên Phong', desc: (s) => `Hiệp đầu: tốc +${Math.round(s * 22)}%, sát thương +${Math.round(s * 15)}%.` },
  kienthu: { name: 'Kiên Thủ', desc: (s) => `Vào trận: khiên ${Math.round(s * 12)}% khí huyết trong 2 hiệp.` },
  hoinguyen: { name: 'Hồi Nguyên', desc: (s) => `3 hiệp đầu: mỗi hiệp hồi ${Math.round(s * 4)}% khí huyết.` },
  truyphong: { name: 'Truy Phong', desc: (s) => `Cả trận: né tránh +${Math.round(s * 6)}%.` },
  thanuy: { name: 'Thần Uy', desc: (s) => `Cả trận: bạo kích +${Math.round(s * 6)}%.` },
};
const NGU_OF = { bachma: 'tienphong', hoho: 'tienphong', kylan: 'thanuy', hac: 'truyphong', candau: 'truyphong', thanhmaosu: 'thanuy', thanhnguu: 'kienthu', hongman: 'tienphong', kimmaohong: 'thanuy',
  bachtuong: 'kienthu', bachloc: 'hoinguyen', cuulinh: 'thanuy', longquy: 'kienthu', tuyetlang: 'tienphong', aodieu: 'hoinguyen' };
const nguOf = (id) => NGU_OF[id] || ['tienphong', 'kienthu', 'hoinguyen', 'truyphong', 'thanuy'][hash(id) % 5];

function ensureMounts(c) {
  c.mountX = c.mountX && typeof c.mountX === 'object' ? c.mountX : {};
  for (const id of c.mounts || []) {
    if (!X.MOUNTS[id]) continue;
    const m = (c.mountX[id] = c.mountX[id] || {});
    if (!Number.isInteger(m.apt)) m.apt = 95 + (hash(c.id + id) % 14); // 95–108%
    if (!Array.isArray(m.lines)) m.lines = [];
    const lv = (c.mountLv || {})[id] || 1;
    LINE_OPEN.forEach((need, i) => { if (lv >= need && !m.lines[i]) m.lines[i] = rollLine(m.lines); });
  }
  return c;
}
function rollLine(existing = [], keep) {
  const used = new Set(existing.filter(Boolean).map((l) => l.k)); if (keep) used.delete(keep);
  const pool = LINE_KEYS.filter((k) => !used.has(k));
  const k = pool[Math.floor(Math.random() * pool.length)] || LINE_KEYS[0];
  const [lo, hi] = LINES[k][2];
  return { k, v: rnd(lo, hi) };
}
// lực thú cưỡi = tổng tỉ lệ cộng chỉ số × tư chất (hiển thị như bản gốc)
function mountPower(c, id) {
  const m = X.MOUNTS[id]; if (!m) return 0;
  const lv = (c.mountLv || {})[id] || 1, apt = ((c.mountX || {})[id] || {}).apt || 100;
  const sum = Object.values(m.bonus || {}).reduce((a, b) => a + b, 0);
  return Math.round(sum * (1 + 0.12 * (lv - 1)) * apt / 100 * 2.2);
}
const nguStrength = (c, id) => { const lv = (c.mountLv || {})[id] || 1, apt = ((c.mountX || {})[id] || {}).apt || 100; return (0.55 + 0.045 * (lv - 1)) * apt / 100; };
function mountView(c) {
  ensureMounts(c);
  const out = {};
  for (const id of c.mounts || []) {
    const mx = c.mountX[id]; if (!mx) continue;
    const lv = (c.mountLv || {})[id] || 1, ng = nguOf(id), s = nguStrength(c, id);
    out[id] = {
      apt: mx.apt, power: mountPower(c, id), lv,
      lines: LINE_OPEN.map((need, i) => (mx.lines[i] ? { ...mx.lines[i], name: LINES[mx.lines[i].k][0], unit: LINES[mx.lines[i].k][1], open: true } : { open: false, need })),
      ngu: { id: ng, name: NGU[ng].name, desc: NGU[ng].desc(s) + ' Đấu với người chơi: một nửa.' },
    };
  }
  return out;
}

// ---------------------------------------------------------------------
//  TRẬN ĐẤU
// ---------------------------------------------------------------------
const SK_KEY = new Map();
function skKey(sk) { if (!SK_KEY.size) for (const [k, v] of Object.entries(D.SKILLS)) SK_KEY.set(v, k); return SK_KEY.get(sk); }
// gắn hiệu ứng vào đơn vị Tiên sủng
function petUnitMods(u, pet) {
  ensurePet(pet);
  u.talent = element(pet) || null;
  u.skLv = Object.fromEntries(Object.keys(pet.sl || {}).map((k) => [k, skInfo(pet, k).lv]));
  return u;
}
// gắn dòng thuộc tính + ngự kỹ thú cưỡi vào người chơi
function playerUnitMods(u, c, kind) {
  if (!c.mount || !(c.mounts || []).includes(c.mount)) return u;
  ensureMounts(c);
  const mx = c.mountX[c.mount]; if (!mx) return u;
  const pvp = kind === 'arena' || kind === 'pvp';
  for (const l of mx.lines || []) {
    if (!l) continue;
    if (l.k === 'hutphap') u.mpSteal = (u.mpSteal || 0) + l.v;
    if (l.k === 'huthuyet') u.lifeSteal = (u.lifeSteal || 0) + l.v / 100;
    if (l.k === 'hothan') u.dmgRed = (u.dmgRed || 0) + l.v / 100;
    if (l.k === 'bao') u.crit = (u.crit || 5) + l.v;
    if (l.k === 'ne') u.dodge = (u.dodge || 0) + l.v;
    if (l.k === 'toc') u.spd = Math.round(u.spd * (1 + l.v / 100));
  }
  const s = nguStrength(c, c.mount) * (pvp ? 0.5 : 1), ng = nguOf(c.mount);
  u.ngu = { k: ng, s };
  if (ng === 'kienthu') { u.shield = (u.shield || 0) + Math.round(u.maxHp * 0.12 * s); u.shieldT = Math.max(u.shieldT || 0, 2); }
  if (ng === 'truyphong') u.dodge = (u.dodge || 0) + Math.round(6 * s);
  if (ng === 'thanuy') u.crit = (u.crit || 5) + Math.round(6 * s);
  return u;
}
// hệ số sát thương (gọi trong calcHit): người đánh, người nhận, kỹ năng, hiệp
function dmgMul(att, def, sk, round) {
  let m = 1;
  if (sk && att.skLv) { const k = skKey(sk); if (k && att.skLv[k]) m *= skPower(att.skLv[k]); }
  if (att.talent === 'hoa' && sk && def.side === 1 && !def.hero && (sk.type === 'phys' || sk.type === 'magic')) m *= 1.2;
  if (def.talent === 'tho') m *= 0.9;
  if (def.dmgRed) m *= 1 - Math.min(0.3, def.dmgRed);
  if (att.ngu && att.ngu.k === 'tienphong' && round === 1) m *= 1 + 0.15 * att.ngu.s;
  return m;
}
// sau khi đánh trúng: hút huyết / hút pháp
function afterHit(att, def, dmg, ev) {
  if (att.lifeSteal && dmg > 0) { const h = Math.max(1, Math.round(dmg * att.lifeSteal)); att.hp = Math.min(att.maxHp, att.hp + h); ev.drain = (ev.drain || 0) + h; }
  if (att.mpSteal && !def.dead) { const m = Math.min(def.mp || 0, att.mpSteal); def.mp -= m; att.mp = Math.min(att.maxMp, att.mp + att.mpSteal); }
}
// hệ số tốc khi xếp lượt (Tiên Phong hiệp đầu)
const spdMul = (u, round) => (u.ngu && u.ngu.k === 'tienphong' && round === 1 ? 1 + 0.22 * u.ngu.s : 1);
// đầu hiệp: hồi máu theo thiên phú Thủy / ngự kỹ Hồi Nguyên
function roundStart(units, round, events) {
  for (const u of units) {
    if (u.dead) continue;
    let pct = 0;
    if (u.talent === 'thuy') pct += 0.03;
    if (u.ngu && u.ngu.k === 'hoinguyen' && round <= 3) pct += 0.04 * u.ngu.s;
    if (pct > 0 && u.hp < u.maxHp) { const h = Math.min(u.maxHp - u.hp, Math.max(1, Math.round(u.maxHp * pct))); u.hp += h; events.push({ k: 'regen', t: u.id, h }); }
  }
}

// ---------------------------------------------------------------------
//  LỆNH MÁY CHỦ
// ---------------------------------------------------------------------
function register(on, ctx) {
  const findPet = (c, uid) => (c.pets || []).find((p) => p.uid === uid);
  // chia điểm: { uid, add: { the, luc, phap, nhanh } } hoặc { uid, auto: true } hoặc { uid, reset: true }
  on('pet:points', true, (c, { uid, add, auto, reset }) => {
    const p = findPet(c, uid); if (!p) return { ok: false, msg: 'Không tìm thấy Tiên sủng.' };
    ensurePet(p);
    if (reset) {
      if (c.bac < 20000) return { ok: false, msg: 'Tẩy điểm cần 20.000 bạc.' };
      c.bac -= 20000; for (const k of PT_KEYS) p.pt[k] = 0;
      return { ok: true, msg: `${p.name}: đã hoàn lại ${ptTotal(p)} điểm tiềm năng.` };
    }
    let free = ptFree(p); if (!free) return { ok: false, msg: 'Không còn điểm để chia.' };
    if (auto) { // chia theo thiên hướng của loài
      const f = D.getSpecies(p.sid).f; const w = { the: f.hp + f.def, luc: f.atk * 1.2, phap: f.matk * 1.2, nhanh: f.spd * 0.6 }; const tot = Object.values(w).reduce((a, b) => a + b, 0);
      let left = free; PT_KEYS.forEach((k, i) => { const n = i === PT_KEYS.length - 1 ? left : Math.floor(free * w[k] / tot); p.pt[k] += n; left -= n; });
      return { ok: true, msg: `${p.name}: đã tự chia ${free} điểm theo thiên hướng của loài.` };
    }
    if (!add || typeof add !== 'object') return { ok: false, msg: 'Thiếu số điểm.' };
    let sum = 0; const v = {};
    for (const k of PT_KEYS) { v[k] = int(add[k] || 0, 0, 9999) || 0; sum += v[k]; }
    if (!sum) return { ok: false, msg: 'Chưa chọn điểm.' };
    if (sum > free) return { ok: false, msg: `Chỉ còn ${free} điểm.` };
    for (const k of PT_KEYS) p.pt[k] += v[k];
    return { ok: true, msg: `${p.name}: +${sum} điểm tiềm năng.` };
  });
  // tăng tư chất bằng Linh Tủy Dịch
  on('pet:apt', true, (c, { uid }) => {
    const p = findPet(c, uid); if (!p) return { ok: false, msg: 'Không tìm thấy Tiên sủng.' };
    ensurePet(p);
    if (p.apt >= aptMax(p)) return { ok: false, msg: `Tư chất đã đạt tối đa ${aptMax(p)}%.` };
    if (!ctx.L.removeItem(c, 'linh_tuy', 1)) return { ok: false, msg: 'Cần 1 Linh Tủy Dịch (bán ở Thương Nhân, giá vàng).' };
    p.apt++;
    return { ok: true, msg: `${p.name}: Tư chất ${p.apt}% (tối đa ${aptMax(p)}%).` };
  });
  // nâng kỹ năng bằng Linh Châu: { uid, skill, n: 1|10 }
  on('pet:skup', true, (c, { uid, skill, n }) => {
    const p = findPet(c, uid); if (!p) return { ok: false, msg: 'Không tìm thấy Tiên sủng.' };
    ensurePet(p);
    const list = require('./features2').petSkills(p);
    if (typeof skill !== 'string' || !list.includes(skill)) return { ok: false, msg: 'Tiên sủng không có kỹ năng này.' };
    const r = skInfo(p, skill); if (r.lv >= SK_MAX) return { ok: false, msg: 'Kỹ năng đã đạt cấp tối đa.' };
    if (p.lvl < skPetLv(r.lv)) return { ok: false, msg: `Thăng cấp ${r.lv + 1} cần Tiên sủng đạt cấp ${skPetLv(r.lv)}.` };
    const want = n === 10 ? 10 : 1, have = ctx.L.countItem(c, 'linh_chau');
    if (!have) return { ok: false, msg: 'Không có Linh Châu (bán ở Thương Nhân).' };
    let use = Math.min(want, have), lv = r.lv, xp = r.xp, used = 0;
    while (use > 0 && lv < SK_MAX && p.lvl >= skPetLv(lv)) { xp += 100; use--; used++; if (xp >= skNeed(lv)) { xp -= skNeed(lv); lv++; } }
    if (lv >= SK_MAX) xp = 0;
    ctx.L.removeItem(c, 'linh_chau', used);
    p.sl[skill] = { lv, xp };
    const sk = D.SKILLS[skill];
    return { ok: true, msg: `${sk.name} cấp ${lv}${lv < SK_MAX ? ` · ${xp}/${skNeed(lv)} điểm` : ' (tối đa)'} – dùng ${used} Linh Châu.` };
  });
  // đổi kỹ năng ở ô idx sang kỹ năng ngẫu nhiên khác (về cấp 1) – 100 vàng
  on('pet:skreroll', true, (c, { uid, idx }) => {
    const p = findPet(c, uid); if (!p) return { ok: false, msg: 'Không tìm thấy Tiên sủng.' };
    ensurePet(p);
    const list = require('./features2').petSkills(p), i = int(idx, 0, 9);
    if (i == null || i >= list.length) return { ok: false, msg: 'Ô kỹ năng không hợp lệ.' };
    if (list[i].startsWith('ts_')) return { ok: false, msg: 'Tuyệt kỹ Thần sủng không thể đổi.' };
    if ((c.vang || 0) < 100) return { ok: false, msg: 'Cần 100 vàng.' };
    const pool = rerollPool().filter((k) => !list.includes(k));
    if (!pool.length) return { ok: false, msg: 'Không còn kỹ năng nào để đổi.' };
    const nk = pool[Math.floor(Math.random() * pool.length)], old = list[i];
    c.vang -= 100;
    p.ovr = { ...(p.ovr || {}), [i]: nk };
    if (p.learned && p.learned.includes(old)) p.learned = p.learned.map((k) => (k === old ? nk : k));
    delete p.sl[old]; p.sl[nk] = { lv: 1, xp: 0 };
    return { ok: true, msg: `${D.SKILLS[old].name} → ${D.SKILLS[nk].name} (cấp 1).` };
  });
  // tẩy một dòng thuộc tính thú cưỡi: { id, line }
  on('mount:wash', true, (c, { id, line }) => {
    if (!own(X.MOUNTS, id) || !(c.mounts || []).includes(id)) return { ok: false, msg: 'Chưa có thú cưỡi này.' };
    ensureMounts(c);
    const mx = c.mountX[id], i = int(line, 0, 2);
    if (i == null || !mx.lines[i]) return { ok: false, msg: 'Dòng này chưa mở.' };
    if (!ctx.L.removeItem(c, 'luyen_thach', 1)) return { ok: false, msg: 'Cần 1 Luyện Mã Thạch (bán ở Thương Nhân).' };
    const old = mx.lines[i]; mx.lines[i] = rollLine(mx.lines, old.k);
    const L0 = LINES[old.k], L1 = LINES[mx.lines[i].k];
    return { ok: true, msg: `Dòng ${i + 1}: ${L0[0]} +${old.v}${L0[1]} → ${L1[0]} +${mx.lines[i].v}${L1[1]}` };
  });
}

module.exports = {
  TALENT, LINES, NGU, PT_KEYS, PT_NAME, PT_EFF, SK_MAX, SHOP_EXTRA,
  ensurePet, ensureMounts, petMods, petExtraView, mountView, applyOverrides, rerollPool, rollApt, aptMax, skInfo, skNeed, skPetLv,
  petUnitMods, playerUnitMods, dmgMul, afterHit, spdMul, roundStart, register,
};
