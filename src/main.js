import * as THREE from 'three';
import { buildStadium, FIELD_X, FIELD_Z, GOAL_HALF_W, GOAL_H } from './scene/stadium.js';
import { createCharacterRig, preloadCustomHeadFromURL, hasCustomHead } from './scene/character.js';
import { AudioEngine } from './audio/bgm.js';
import { ALL_HEROES, HOME_SLOTS, STAGES } from './game/roster.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

// =========================================================================
// 1. THREE.JS WEBGL SCENE & 2D FX OVERLAY SETUP
// =========================================================================
const container = document.getElementById('canvasContainer');
const fxCanvas = document.getElementById('fxOverlay');
const fxCtx = fxCanvas.getContext('2d');

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x050814);
scene.fog = new THREE.FogExp2(0x050814, 0.0085);

const camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.4, 220);
camera.position.set(0, 21, 32);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.BasicShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
container.appendChild(renderer.domElement);

const stadium = buildStadium(scene);

// 3D Soccer Ball with glowing super aura
function createBallMesh() {
  const g = new THREE.Group();
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = '#18181b';
  for (let x = 24; x < 256; x += 56) {
    for (let y = 24; y < 128; y += 52) {
      ctx.beginPath(); ctx.arc(x, y, 14, 0, Math.PI * 2); ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sphere = new THREE.Mesh(
    new THREE.SphereGeometry(0.56, 20, 20),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35, metalness: 0.1 })
  );
  sphere.castShadow = true;
  const aura = new THREE.Mesh(
    new THREE.SphereGeometry(0.95, 16, 16),
    new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending })
  );
  aura.visible = false;
  const light = new THREE.PointLight(0xf97316, 0, 12);
  g.add(sphere, aura, light);
  scene.add(g);
  return { group: g, sphere, aura, light };
}
const ballVisual = createBallMesh();

// 3D Particle & Shockwave Pools
const particleGroup = new THREE.Group();
scene.add(particleGroup);
const sharedParticleGeo = new THREE.SphereGeometry(0.18, 6, 6);
const sharedRingGeo = new THREE.RingGeometry(0.85, 1.0, 28);

let viewW = window.innerWidth, viewH = window.innerHeight;
function onResize() {
  viewW = window.innerWidth;
  viewH = window.innerHeight;
  const aspect = viewW / Math.max(1, viewH);
  // Adaptive FOV for portrait mobile / narrow side-pane
  camera.fov = aspect < 0.85 ? 62 : (aspect < 1.2 ? 52 : 46);
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
  renderer.setSize(viewW, viewH);

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  fxCanvas.width = Math.floor(viewW * dpr);
  fxCanvas.height = Math.floor(viewH * dpr);
  fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', onResize);
onResize();

// =========================================================================
// 2. GAME STATE & AUDIO
// =========================================================================
const audio = new AudioEngine();
const state = {
  running: false,
  selectedHeroIds: ['sing', 'wheel', 'thunder'],
  stageId: 6,
  matchRule: '5goal', // '5goal' (3m / 5 goals) | 'endless' (5m / unlimited goals)
  goalLimit: 5,
  inspectMode: 0, // 0: PBR, 1: Normal, 2: Wireframe
  timeLeft: 180,
  scoreShaolin: 0,
  scoreEnemy: 0,
  superGauge: 55,
  activeIdx: 0,
  players: [],
  ball: null,
  particles: [],
  rings: [],
  popups: [],
  hitStop: 0,
  goalFreeze: 0,
  crowdExcite: 0,
  superCutscene: null,
  activeSuperEffect: null,
  bannerTimer: 0,
  shake: 0,
  keys: {},
  justPressed: {},
  joy: { active: false, pointerId: null, x: 0, z: 0 },
  time: 0,
};
audio.isRunningFn = () => state.running;

const playerGroup = new THREE.Group();
scene.add(playerGroup);

function clearPlayers() {
  while (playerGroup.children.length > 0) playerGroup.remove(playerGroup.children[0]);
  state.players = [];
}

function createPlayer(def, team, slotIdx, isEvilStage) {
  const home = def.homePos || HOME_SLOTS[slotIdx % HOME_SLOTS.length];
  const rig = createCharacterRig(def, team, isEvilStage);
  playerGroup.add(rig.root);
  return {
    ...def,
    homePos: { x: home.x, z: home.z },
    team,
    rig,
    x: home.x, y: 0, z: home.z,
    vx: 0, vy: 0, vz: 0,
    facing: team === 'shaolin' ? 0 : Math.PI,
    hp: def.maxHp,
    ko: false, koTimer: 0,
    stunTimer: 0, attackTimer: 0, attackType: null, attackHitDone: false,
    comboStep: 0, animPhase: Math.random() * 6,
    charging: false, aiCooldown: 0.4 + Math.random() * 0.5, flashTimer: 0,
  };
}

function resetBall(kickoffX = 0) {
  state.ball = {
    x: kickoffX, y: 0.65, z: 0,
    vx: 0, vy: 0, vz: 0,
    owner: null, superFire: 0, superColor: '#f59e0b', superOwnerTeam: null,
  };
}

function resetPositions() {
  for (const p of state.players) {
    if (p.ko) continue;
    p.x = p.homePos.x; p.y = 0; p.z = p.homePos.z;
    p.vx = p.vy = p.vz = 0;
    p.stunTimer = 0; p.attackTimer = 0; p.attackType = null; p.attackHitDone = false; p.charging = false;
    p.facing = p.team === 'shaolin' ? 0 : Math.PI;
  }
  resetBall(0);
  state.activeSuperEffect = null;
}

// =========================================================================
// 3. VFX HELPERS
// =========================================================================
const particleMatCache = new Map();
function getParticleMat(colorHex) {
  const key = String(colorHex);
  if (!particleMatCache.has(key)) {
    particleMatCache.set(key, new THREE.MeshBasicMaterial({ color: colorHex }));
  }
  return particleMatCache.get(key);
}

function spawnParticles(x, y, z, count, colorHex, speed = 8, life = 0.5) {
  const mat = getParticleMat(colorHex);
  const capped = Math.min(count, 14);
  for (let i = 0; i < capped; i++) {
    if (state.particles.length >= 60) break;
    const mesh = new THREE.Mesh(sharedParticleGeo, mat);
    mesh.position.set(x, y, z);
    particleGroup.add(mesh);
    const a = Math.random() * Math.PI * 2;
    const elev = (Math.random() - 0.15) * Math.PI * 0.65;
    const sp = speed * (0.45 + Math.random() * 0.8);
    state.particles.push({
      mesh,
      vx: Math.cos(a) * Math.cos(elev) * sp,
      vy: Math.sin(elev) * sp + 3.0,
      vz: Math.sin(a) * Math.cos(elev) * sp,
      life: life * (0.65 + Math.random() * 0.55),
      maxLife: life,
    });
  }
}

function spawnShockwave(x, z, colorHex, maxScale = 7) {
  const mat = new THREE.MeshBasicMaterial({ color: colorHex, side: THREE.DoubleSide, transparent: true, opacity: 0.9 });
  const mesh = new THREE.Mesh(sharedRingGeo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, 0.09, z);
  particleGroup.add(mesh);
  state.rings.push({ mesh, mat, scale: 0.6, maxScale, life: 0.42, maxLife: 0.42 });
}

function spawnPopup(x, y, z, text, color = '#fde047', scale = 1.0) {
  state.popups.push({ x, y, z, text, color, scale, life: 0.9, maxLife: 0.9 });
}

function showBanner(title, sub, duration = 1.5) {
  const box = document.getElementById('bannerBox');
  document.getElementById('bannerTitle').textContent = title;
  document.getElementById('bannerSub').textContent = sub || '';
  box.classList.remove('hidden');
  state.bannerTimer = duration;
}

// =========================================================================
// 4. ROSTER SELECT + GLB HEAD IMPORT UI
// =========================================================================
let pendingGlbHeroId = null;
const glbFileInput = document.getElementById('glbFileInput');
glbFileInput.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file || !pendingGlbHeroId) return;
  const url = URL.createObjectURL(file);
  const ok = await preloadCustomHeadFromURL(pendingGlbHeroId, url);
  if (ok) {
    for (const p of state.players) {
      if (p.id === pendingGlbHeroId) p.rig.applyCustomHeadIfAvailable();
    }
    buildRosterUI();
  }
  glbFileInput.value = '';
});

function buildRosterUI() {
  const grid = document.getElementById('rosterGrid');
  grid.innerHTML = ALL_HEROES.map((h) => {
    const selIdx = state.selectedHeroIds.indexOf(h.id);
    const selected = selIdx >= 0;
    const loaded = hasCustomHead(h.id);
    return `
      <div class="char-card ${selected ? 'selected' : ''}" data-hero="${h.id}">
        ${selected ? `<span class="slot-pill">P${selIdx + 1}</span>` : ''}
        <div class="char-top">
          <img src="./heads/${h.id}.jpg" alt="${h.short}" class="char-num" style="object-fit:cover; border-color:${h.superColor}" />
          <div>
            <div class="char-name">${h.name}</div>
            <div class="char-super" style="color:${h.superColor}">⚡ ${h.superName}</div>
          </div>
        </div>
        <div class="char-desc">${h.superDesc}</div>
        <div class="stat-row">
          <div>速<div class="stat-bar"><div style="width:${h.statSpd}%;background:#38bdf8"></div></div></div>
          <div>力<div class="stat-bar"><div style="width:${h.statPow}%;background:#fb923c"></div></div></div>
          <div>血<div class="stat-bar"><div style="width:${h.statHp}%;background:#34d399"></div></div></div>
        </div>
        <button class="glb-btn ${loaded ? 'loaded' : ''}" data-glb="${h.id}">
          ${loaded ? '✅ 已載入 PBR 3D 頭模' : '📥 匯入自訂 .glb 頭模'}
        </button>
      </div>`;
  }).join('');

  grid.querySelectorAll('[data-hero]').forEach((card) => {
    card.addEventListener('click', (e) => {
      if (e.target.closest('[data-glb]')) return;
      const id = card.dataset.hero;
      const idx = state.selectedHeroIds.indexOf(id);
      if (idx >= 0) {
        if (state.selectedHeroIds.length > 1) state.selectedHeroIds.splice(idx, 1);
      } else {
        if (state.selectedHeroIds.length >= 3) state.selectedHeroIds.shift();
        state.selectedHeroIds.push(id);
      }
      audio.init();
      audio.playTone(520, 680, 0.06, 'sine', 0.08);
      buildRosterUI();
    });
  });

  grid.querySelectorAll('[data-glb]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      pendingGlbHeroId = btn.dataset.glb;
      glbFileInput.click();
    });
  });

  document.getElementById('squadCountBadge').textContent = `已選 ${state.selectedHeroIds.length} / 3 人`;
  const startBtn = document.getElementById('btnStartMatch');
  startBtn.disabled = state.selectedHeroIds.length !== 3;
  startBtn.style.opacity = startBtn.disabled ? '0.5' : '1';
}

function updateStageButtons() {
  document.querySelectorAll('[data-stage]').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.stage) === state.stageId);
  });
  document.querySelectorAll('[data-rule]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.rule === state.matchRule);
  });
}

function spawnMatchEntities() {
  clearPlayers();
  const stg = STAGES[state.stageId];
  const heroes = state.selectedHeroIds.map((id) => ALL_HEROES.find((h) => h.id === id));
  const isEvil = state.stageId === 6;
  state.players = [
    ...heroes.map((h, i) => createPlayer(h, 'shaolin', i, isEvil)),
    ...stg.roster.map((d, i) => createPlayer(d, 'enemy', i, isEvil)),
  ];
  resetBall(0);
}

function startMatch() {
  if (state.selectedHeroIds.length < 3) return;
  const stg = STAGES[state.stageId];
  state.running = true;
  state.timeLeft = state.matchRule === 'endless' ? 300 : 180;
  state.goalLimit = state.matchRule === 'endless' ? 999 : 5;
  state.scoreShaolin = 0;
  state.scoreEnemy = 0;
  state.superGauge = 55;
  state.activeIdx = 0;
  state.hitStop = 0;
  state.goalFreeze = 0;
  state.crowdExcite = 1.8;
  state.superCutscene = null;
  state.activeSuperEffect = null;
  spawnMatchEntities();

  document.getElementById('enemyTeamLabel').textContent = stg.enemyTeam;
  document.getElementById('overlayModal').classList.add('hidden');
  showBanner(stg.badge, state.matchRule === 'endless' ? '5 分鐘無限得分狂戰！' : '打爆對手或先踢進 5 球即勝！', 1.5);
  audio.init();
  updateHUD();
}

// =========================================================================
// 5. INPUTS (KEYBOARD + MULTI-TOUCH JOYSTICK)
// =========================================================================
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (!state.keys[e.code]) state.justPressed[e.code] = true;
  state.keys[e.code] = true;
});
window.addEventListener('keyup', (e) => { state.keys[e.code] = false; });

document.querySelectorAll('[data-stage]').forEach((btn) => {
  btn.addEventListener('click', () => { state.stageId = Number(btn.dataset.stage); updateStageButtons(); });
});
document.querySelectorAll('[data-rule]').forEach((btn) => {
  btn.addEventListener('click', () => { state.matchRule = btn.dataset.rule; updateStageButtons(); });
});
const normalDebugMat = new THREE.MeshNormalMaterial();
const wireDebugMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, wireframe: true });
document.getElementById('btnInspect')?.addEventListener('click', () => {
  state.inspectMode = (state.inspectMode + 1) % 3;
  const labels = ['PBR 完整逆向渲染', 'Normal Map 法線通道', '3DMM 臉部雕刻網格'];
  scene.overrideMaterial = state.inspectMode === 1 ? normalDebugMat : (state.inspectMode === 2 ? wireDebugMat : null);
  showBanner(`🔬 ${labels[state.inspectMode]}`, '再點 🔬 可切換通道', 1.3);
});
document.getElementById('btnStartMatch').addEventListener('click', startMatch);
document.getElementById('btnMenu').addEventListener('click', () => {
  state.running = false;
  document.getElementById('modalTitle').textContent = '少林足球 3D：更換陣容 / 匯入頭模';
  buildRosterUI(); updateStageButtons();
  document.getElementById('overlayModal').classList.remove('hidden');
});
document.getElementById('btnAudio').addEventListener('click', (e) => {
  audio.sfxEnabled = !audio.sfxEnabled;
  e.currentTarget.textContent = audio.sfxEnabled ? '🔊' : '🔇';
});
document.getElementById('btnBgm').addEventListener('click', (e) => {
  audio.bgmEnabled = !audio.bgmEnabled;
  e.currentTarget.style.opacity = audio.bgmEnabled ? '1' : '0.4';
  if (audio.bgmEnabled) audio.init();
});
document.getElementById('btnSuperHud').addEventListener('click', () => { state.justPressed['Space'] = true; });

document.querySelectorAll('[data-act]').forEach((btn) => {
  const map = { switch: 'KeyQ', charge: 'KeyI', punch: 'KeyJ', kick: 'KeyK', slide: 'KeyL' };
  const code = map[btn.dataset.act];
  btn.addEventListener('pointerdown', (e) => { e.preventDefault(); state.justPressed[code] = true; state.keys[code] = true; });
  const rel = () => { state.keys[code] = false; };
  btn.addEventListener('pointerup', rel); btn.addEventListener('pointerleave', rel); btn.addEventListener('pointercancel', rel);
});

const joyBase = document.getElementById('joyBase');
const joyKnob = document.getElementById('joyKnob');
function updateJoy(e) {
  const rect = joyBase.getBoundingClientRect();
  const cx = rect.left + rect.width * 0.5, cy = rect.top + rect.height * 0.5;
  const maxR = rect.width * 0.38;
  let dx = e.clientX - cx, dy = e.clientY - cy;
  const dist = Math.hypot(dx, dy);
  if (dist > maxR) { dx = (dx / dist) * maxR; dy = (dy / dist) * maxR; }
  joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
  state.joy.x = dist > 6 ? dx / maxR : 0;
  state.joy.z = dist > 6 ? dy / maxR : 0;
}
function resetJoy() {
  state.joy.active = false; state.joy.pointerId = null; state.joy.x = 0; state.joy.z = 0;
  joyKnob.style.transform = 'translate(0px, 0px)';
}
joyBase.addEventListener('pointerdown', (e) => {
  e.preventDefault(); state.joy.active = true; state.joy.pointerId = e.pointerId;
  try { joyBase.setPointerCapture(e.pointerId); } catch (_) {}
  updateJoy(e);
});
joyBase.addEventListener('pointermove', (e) => { if (state.joy.active && e.pointerId === state.joy.pointerId) { e.preventDefault(); updateJoy(e); } });
joyBase.addEventListener('pointerup', (e) => { if (e.pointerId === state.joy.pointerId) resetJoy(); });
joyBase.addEventListener('pointercancel', (e) => { if (e.pointerId === state.joy.pointerId) resetJoy(); });

// =========================================================================
// 6. COMBAT, 6 SF6 SUPER ARTS & PHYSICS
// =========================================================================
function getActivePlayer() {
  const shaolin = state.players.filter((p) => p.team === 'shaolin');
  if (shaolin[state.activeIdx] && !shaolin[state.activeIdx].ko) return shaolin[state.activeIdx];
  const idx = shaolin.findIndex((p) => !p.ko);
  if (idx >= 0) { state.activeIdx = idx; return shaolin[idx]; }
  return null;
}

function switchActivePlayer() {
  const shaolin = state.players.filter((p) => p.team === 'shaolin');
  for (let step = 1; step <= shaolin.length; step++) {
    const next = (state.activeIdx + step) % shaolin.length;
    if (!shaolin[next].ko) {
      state.activeIdx = next;
      const np = shaolin[next];
      spawnParticles(np.x, np.y + 1.5, np.z, 14, 0xfde047, 8, 0.4);
      spawnPopup(np.x, np.y + 3.4, np.z, `▶ ${np.short}`, '#fde047', 1.0);
      updateHUD();
      return;
    }
  }
}

function damagePlayer(target, amount, kbX, kbY, kbZ, label = '砰！', heavy = false, attackerTeam = null) {
  if (target.ko) return;
  target.hp = Math.max(0, target.hp - amount);
  target.vx = kbX; target.vy = Math.max(target.vy, kbY); target.vz = kbZ;
  target.stunTimer = Math.max(target.stunTimer, heavy ? 1.15 : 0.55);
  target.flashTimer = 0.22;
  target.attackTimer = 0; target.attackType = null; target.charging = false;
  if (state.activeSuperEffect && state.activeSuperEffect.actor === target) state.activeSuperEffect = null;

  if (state.ball.owner === target) {
    state.ball.owner = null;
    state.ball.vx = kbX * 0.65; state.ball.vy = 6.5; state.ball.vz = kbZ * 0.65;
  }

  if (attackerTeam === 'shaolin') state.superGauge = clamp(state.superGauge + (heavy ? 18 : 11), 0, 100);
  else if (target.team === 'shaolin') state.superGauge = clamp(state.superGauge + 9, 0, 100);

  state.hitStop = Math.max(state.hitStop, heavy ? 0.11 : 0.05);
  state.shake = Math.max(state.shake, heavy ? 1.1 : 0.45);
  audio.hit(heavy);
  spawnParticles(target.x, target.y + 1.5, target.z, heavy ? 18 : 10, heavy ? 0xf97316 : 0xfef08a, heavy ? 12 : 7, 0.45);
  if (heavy) spawnShockwave(target.x, target.z, 0xf97316, 4.8);
  spawnPopup(target.x, target.y + 3.0, target.z, `${label} -${Math.round(amount)}`, heavy ? '#fb7185' : '#fde047', heavy ? 1.25 : 1.0);

  if (target.hp <= 0) {
    target.ko = true; target.koTimer = 1.6;
    target.vy = 11.5; target.vx = kbX * 1.1; target.vz = kbZ * 1.1;
    audio.ko(); state.shake = 1.8; state.crowdExcite = 3.0;
    spawnParticles(target.x, target.y + 1.5, target.z, 26, 0xef4444, 14, 0.7);
    spawnShockwave(target.x, target.z, 0xef4444, 7.5);
    showBanner(`🚑 ${target.name} 重傷抬出場！`, target.team === 'enemy' ? '少林暴力美學！對手少一人！' : '快換師兄弟補位！', 2.0);
    setTimeout(() => checkTKO(), 900);
  }
}

function checkTKO() {
  if (!state.running) return;
  const sAlive = state.players.filter((p) => p.team === 'shaolin' && !p.ko).length;
  const eAlive = state.players.filter((p) => p.team === 'enemy' && !p.ko).length;
  if (eAlive === 0) endMatch(true, 'TKO 完勝！對手全員重傷抬出場，直接棄權！');
  else if (sAlive === 0) endMatch(false, '少林隊全員重傷退場！調整陣容再戰！');
}

function triggerSuperArt(actor) {
  if (!actor || actor.ko || state.superGauge < 100 || state.superCutscene) return;
  state.superGauge = 0;
  actor.charging = false; actor.stunTimer = 0; actor.attackTimer = 0; actor.attackType = null;
  audio.superFreeze();
  state.crowdExcite = 3.5;

  const inkBlobs = [];
  for (let i = 0; i < 28; i++) {
    inkBlobs.push({
      angle: (i / 28) * Math.PI * 2 + (Math.random() - 0.5) * 0.2,
      dist: 0.22 + Math.random() * 0.68,
      size: 20 + Math.random() * 58,
      color: i % 2 === 0 ? actor.superColor : actor.superInk,
      speed: 0.8 + Math.random() * 1.6,
    });
  }
  state.superCutscene = { actor, timer: 0, duration: 1.75, inkBlobs };
}

function executeSuperAfterCutscene(actor) {
  stadium.setSuperLighting(false);
  audio.superUnleash();
  state.shake = 2.0;
  const b = state.ball;
  const enemies = state.players.filter((p) => p.team === 'enemy' && !p.ko);

  if (actor.id === 'sing') {
    b.owner = null;
    b.x = actor.x + Math.cos(actor.facing) * 1.4; b.y = 1.1; b.z = actor.z + Math.sin(actor.facing) * 1.4;
    const dx = FIELD_X - b.x, dz = -b.z * 0.65, len = Math.hypot(dx, dz) || 1;
    b.vx = (dx / len) * 54; b.vy = 4.2; b.vz = (dz / len) * 54;
    b.superFire = 2.6; b.superColor = '#f97316'; b.superOwnerTeam = 'shaolin';
    actor.facing = Math.atan2(dz, dx); actor.attackType = 'kick'; actor.attackTimer = 0.45;
    spawnShockwave(actor.x, actor.z, 0xf97316, 8);
    spawnParticles(b.x, b.y, b.z, 32, 0xf97316, 18, 0.7);
    spawnPopup(actor.x, 3.8, actor.z, '🔥 大力金剛腿！！', '#fb923c', 1.5);
  } else if (actor.id === 'ironhead') {
    spawnShockwave(actor.x, actor.z, 0xfacc15, 14);
    spawnParticles(actor.x, 1.5, actor.z, 36, 0xfacc15, 18, 0.75);
    for (const foe of enemies) {
      if (Math.hypot(foe.x - actor.x, foe.z - actor.z) < 15) {
        const ang = Math.atan2(foe.z - actor.z, foe.x - actor.x);
        damagePlayer(foe, 52, Math.cos(ang) * 22, 13, Math.sin(ang) * 22, '☄️ 鐵頭震飛！', true, 'shaolin');
      }
    }
    b.owner = null; b.x = actor.x + 1.2; b.y = 1.6; b.z = actor.z;
    const dx = FIELD_X - b.x, dz = -b.z * 0.5, len = Math.hypot(dx, dz) || 1;
    b.vx = (dx / len) * 48; b.vy = 5.5; b.vz = (dz / len) * 48;
    b.superFire = 2.0; b.superColor = '#facc15'; b.superOwnerTeam = 'shaolin';
    spawnPopup(actor.x, 3.8, actor.z, '☄️ 隕石鐵頭功！！', '#fde047', 1.5);
  } else if (actor.id === 'wheel') {
    state.activeSuperEffect = { type: 'wheel', actor, timer: 3.2 };
    actor.attackType = 'wheel'; actor.attackTimer = 3.2;
    spawnShockwave(actor.x, actor.z, 0xa855f7, 9);
    spawnPopup(actor.x, 3.8, actor.z, '🌀 無敵風火輪！！', '#c084fc', 1.5);
  } else if (actor.id === 'thunder') {
    const target = enemies.find((e) => b.owner === e) || enemies.sort((a, c) => Math.hypot(a.x - actor.x, a.z - actor.z) - Math.hypot(c.x - actor.x, c.z - actor.z))[0];
    if (target) {
      actor.x = clamp(target.x - 1.5, -FIELD_X + 1.4, FIELD_X - 1.4);
      actor.z = clamp(target.z, -FIELD_Z + 1.4, FIELD_Z - 1.4);
      actor.facing = Math.atan2(target.z - actor.z, target.x - actor.x);
      state.activeSuperEffect = { type: 'thunder', actor, target, hitsLeft: 6, hitInterval: 0.11, nextHit: 0.02 };
      spawnPopup(actor.x, 3.8, actor.z, '⚡ 電角神拳！！', '#38bdf8', 1.5);
    }
  } else if (actor.id === 'ghost') {
    const target = enemies.find((e) => b.owner === e) || enemies.sort((a, c) => Math.hypot(a.x - b.x, a.z - b.z) - Math.hypot(c.x - b.x, c.z - b.z))[0];
    if (target) {
      actor.x = clamp(target.x - 1.2, -FIELD_X + 1.4, FIELD_X - 1.4);
      actor.z = clamp(target.z, -FIELD_Z + 1.4, FIELD_Z - 1.4);
      spawnShockwave(target.x, target.z, 0x10b981, 8);
      spawnParticles(target.x, 1.5, target.z, 28, 0x34d399, 15, 0.6);
      damagePlayer(target, 62, -18, 14, (Math.random() - 0.5) * 14, '🖐 鬼影重摔！', true, 'shaolin');
    }
    b.owner = actor; b.superFire = 0;
    spawnPopup(actor.x, 3.8, actor.z, '🖐 鬼影擒拿手！！', '#34d399', 1.5);
  } else if (actor.id === 'mui') {
    spawnShockwave(actor.x, actor.z, 0x38bdf8, 13);
    spawnShockwave(actor.x, actor.z, 0xf8fafc, 9);
    for (const foe of enemies) {
      if (Math.hypot(foe.x - actor.x, foe.z - actor.z) < 16) {
        damagePlayer(foe, 44, (Math.random() - 0.5) * 16, 15, (Math.random() - 0.5) * 16, '☯ 太極捲飛！', true, 'shaolin');
      }
    }
    b.owner = null; b.x = actor.x + 1.3; b.y = 1.2; b.z = actor.z;
    const dx = FIELD_X - b.x, dz = -b.z * 0.7, len = Math.hypot(dx, dz) || 1;
    b.vx = (dx / len) * 50; b.vy = 4.6; b.vz = (dz / len) * 50;
    b.superFire = 2.6; b.superColor = '#38bdf8'; b.superOwnerTeam = 'shaolin';
    spawnPopup(actor.x, 3.8, actor.z, '☯ 太極旋風球！！', '#e0f2fe', 1.5);
  }
}

function performAttack(p, type) {
  if (p.stunTimer > 0 || p.attackTimer > 0 || p.ko) return;
  p.attackType = type; p.attackHitDone = false;
  if (type === 'punch') {
    p.attackTimer = 0.26; p.comboStep = (p.comboStep + 1) % 3;
    p.vx += Math.cos(p.facing) * 6; p.vz += Math.sin(p.facing) * 6;
  } else if (type === 'kick') {
    p.attackTimer = 0.42; p.vy = 6.5;
    p.vx = Math.cos(p.facing) * 16; p.vz = Math.sin(p.facing) * 16;
  } else if (type === 'slide') {
    p.attackTimer = 0.48;
    p.vx = Math.cos(p.facing) * 22; p.vz = Math.sin(p.facing) * 22;
    spawnParticles(p.x, 0.2, p.z, 8, 0xa3e635, 5, 0.35);
  }
}

function passBall(p) {
  const mates = state.players.filter((m) => m.team === p.team && m !== p && !m.ko);
  let tx = p.x + Math.cos(p.facing) * 18, tz = p.z + Math.sin(p.facing) * 18;
  if (mates.length > 0) {
    let best = mates[0], bestScore = -999;
    for (const m of mates) {
      const dx = m.x - p.x, dz = m.z - p.z, dist = Math.hypot(dx, dz) || 1;
      const align = (dx * Math.cos(p.facing) + dz * Math.sin(p.facing)) / dist;
      if (align > bestScore) { bestScore = align; best = m; }
    }
    tx = best.x; tz = best.z; p.facing = Math.atan2(tz - p.z, tx - p.x);
  }
  const dx = tx - p.x, dz = tz - p.z, dist = Math.hypot(dx, dz) || 1;
  state.ball.owner = null;
  state.ball.vx = (dx / dist) * 26; state.ball.vy = 3.2; state.ball.vz = (dz / dist) * 26;
  audio.kick();
}

function shootBall(p, powerMul = 1.0) {
  const goalX = p.team === 'shaolin' ? FIELD_X : -FIELD_X;
  const dx = goalX - p.x, dz = ((Math.random() - 0.5) * 4.5) - p.z;
  const dist = Math.hypot(dx, dz) || 1, spd = 34 * p.power * powerMul;
  state.ball.owner = null;
  state.ball.vx = (dx / dist) * spd; state.ball.vy = 5.5 + Math.random() * 2.5; state.ball.vz = (dz / dist) * spd;
  // Power / Magic Shot that damages & blasts opponents on impact!
  state.ball.powerShot = 1.5;
  state.ball.powerShotTeam = p.team;
  state.ball.powerShotDmg = Math.round(22 * p.power * powerMul);
  state.ball.superColor = p.team === 'shaolin' ? '#f97316' : '#dc2626';
  p.facing = Math.atan2(dz, dx); p.attackType = 'kick'; p.attackTimer = 0.28; p.attackHitDone = true;
  audio.kick();
  spawnParticles(state.ball.x, state.ball.y, state.ball.z, 12, p.team === 'shaolin' ? 0xf59e0b : 0xef4444, 11, 0.38);
  if (p.team === 'shaolin') state.superGauge = clamp(state.superGauge + 8, 0, 100);
}

function updateHumanInput(p, dt) {
  if (state.justPressed['KeyQ']) { switchActivePlayer(); return; }
  if ((state.justPressed['Space'] || state.justPressed['KeyU']) && state.superGauge >= 100) { triggerSuperArt(p); return; }

  if (state.keys['KeyI'] && p.stunTimer <= 0 && p.attackTimer <= 0) {
    p.charging = true; p.vx *= 0.8; p.vz *= 0.8;
    state.superGauge = clamp(state.superGauge + dt * 34, 0, 100);
    if (Math.random() < 0.35) spawnParticles(p.x, 0.5, p.z, 2, p.superColor, 6, 0.35);
    if (Math.floor(state.time * 8) !== Math.floor((state.time - dt) * 8)) audio.charge();
    return;
  } else p.charging = false;

  if (p.stunTimer > 0) return;

  let mx = state.joy.x, mz = state.joy.z;
  if (state.keys['KeyW'] || state.keys['ArrowUp']) mz -= 1;
  if (state.keys['KeyS'] || state.keys['ArrowDown']) mz += 1;
  if (state.keys['KeyA'] || state.keys['ArrowLeft']) mx -= 1;
  if (state.keys['KeyD'] || state.keys['ArrowRight']) mx += 1;

  if (p.attackTimer <= 0 || p.attackType === 'wheel') {
    const mlen = Math.hypot(mx, mz);
    if (mlen > 0) {
      mx /= mlen; mz /= mlen;
      const spd = p.speed * (p.attackType === 'wheel' ? 1.55 : (state.ball.owner === p ? 0.92 : 1.0));
      p.vx = lerp(p.vx, mx * spd, 12 * dt); p.vz = lerp(p.vz, mz * spd, 12 * dt);
      p.facing = Math.atan2(mz, mx);
    } else {
      p.vx *= Math.pow(0.05, dt); p.vz *= Math.pow(0.05, dt);
    }
  }

  const hasBall = state.ball.owner === p;
  if (state.justPressed['KeyJ']) { if (hasBall) passBall(p); else performAttack(p, 'punch'); }
  if (state.justPressed['KeyK']) { if (hasBall) shootBall(p, 1.0); else performAttack(p, 'kick'); }
  if (state.justPressed['KeyL']) {
    if (hasBall) { p.vx = Math.cos(p.facing) * p.speed * 1.45; p.vz = Math.sin(p.facing) * p.speed * 1.45; }
    else performAttack(p, 'slide');
  }
}

function updateAI(p, dt) {
  if (p.ko || p.stunTimer > 0 || p.attackTimer > 0) return;
  const stg = STAGES[state.stageId], b = state.ball;
  p.aiCooldown -= dt;
  const isEnemy = p.team === 'enemy';
  const spdMul = isEnemy ? stg.aiSpeedMul : 0.92;
  const goalX = isEnemy ? -FIELD_X : FIELD_X;

  if (b.owner === p) {
    const dx = goalX - p.x, dz = (0 - p.z) * 0.5, distGoal = Math.hypot(dx, dz) || 1;
    p.vx = lerp(p.vx, (dx / distGoal) * p.speed * 0.88 * spdMul, 8 * dt);
    p.vz = lerp(p.vz, (dz / distGoal) * p.speed * 0.88 * spdMul, 8 * dt);
    p.facing = Math.atan2(dz, dx);
    if (distGoal < 20 && p.aiCooldown <= 0) { shootBall(p, isEnemy ? (state.stageId === 3 ? 1.15 : 0.95) : 0.95); p.aiCooldown = 1.25; }
    return;
  }

  if (p.isGK) {
    const targetX = clamp(p.homePos.x - (b.x > 10 ? 3 : 0), 23, 29.5);
    const targetZ = clamp(b.z * 0.65, -GOAL_HALF_W + 0.6, GOAL_HALF_W - 0.6);
    const dx = targetX - p.x, dz = targetZ - p.z, d = Math.hypot(dx, dz);
    if (d > 0.5) {
      p.vx = lerp(p.vx, (dx / d) * p.speed * spdMul, 10 * dt);
      p.vz = lerp(p.vz, (dz / d) * p.speed * spdMul, 10 * dt);
      p.facing = Math.atan2(b.z - p.z, b.x - p.x);
    } else { p.vx *= 0.85; p.vz *= 0.85; }
    const nearFoe = state.players.find((o) => o.team !== p.team && !o.ko && Math.hypot(o.x - p.x, o.z - p.z) < 3.4);
    if (nearFoe && p.aiCooldown <= 0) {
      p.facing = Math.atan2(nearFoe.z - p.z, nearFoe.x - p.x);
      performAttack(p, Math.random() < 0.5 ? 'punch' : 'kick'); p.aiCooldown = 1.1;
    }
    return;
  }

  const mates = state.players.filter((m) => m.team === p.team && !m.ko && !m.isGK);
  mates.sort((a, c) => Math.hypot(a.x - b.x, a.z - b.z) - Math.hypot(c.x - b.x, c.z - b.z));
  const isChaser = mates[0] === p || (b.owner && b.owner.team !== p.team && Math.hypot(p.x - b.x, p.z - b.z) < 12);
  const tx = isChaser ? b.x : p.homePos.x + b.x * 0.35;
  const tz = isChaser ? b.z : p.homePos.z + b.z * 0.3;
  const dx = tx - p.x, dz = tz - p.z, dist = Math.hypot(dx, dz);
  if (dist > 0.8) {
    p.vx = lerp(p.vx, (dx / dist) * p.speed * spdMul, 8 * dt);
    p.vz = lerp(p.vz, (dz / dist) * p.speed * spdMul, 8 * dt);
    p.facing = Math.atan2(dz, dx);
  }
  if (p.aiCooldown <= 0) {
    const closeFoe = state.players.find((o) => o.team !== p.team && !o.ko && Math.hypot(o.x - p.x, o.z - p.z) < 3.2);
    if (closeFoe && Math.random() < (isEnemy ? stg.aiAggro : 0.7)) {
      p.facing = Math.atan2(closeFoe.z - p.z, closeFoe.x - p.x);
      const r = Math.random();
      performAttack(p, r < 0.45 ? 'punch' : (r < 0.8 ? 'kick' : 'slide'));
      p.aiCooldown = isEnemy ? (1.25 - stg.aiAggro * 0.35) : 1.0;
    }
  }
}

function updatePhysics(dt) {
  if (state.activeSuperEffect) {
    const eff = state.activeSuperEffect;
    if (eff.type === 'wheel') {
      eff.timer -= dt;
      const a = eff.actor;
      spawnParticles(a.x, 1.0, a.z, 2, Math.random() < 0.5 ? 0xa855f7 : 0xfacc15, 10, 0.3);
      if (Math.hypot(state.ball.x - a.x, state.ball.z - a.z) < 4.0) state.ball.owner = a;
      for (const foe of state.players) {
        if (foe.team !== a.team && !foe.ko && foe.stunTimer <= 0.15 && Math.hypot(foe.x - a.x, foe.z - a.z) < 3.8) {
          const ang = Math.atan2(foe.z - a.z, foe.x - a.x);
          damagePlayer(foe, 46, Math.cos(ang) * 20, 11, Math.sin(ang) * 20, '🌀 撞飛！', true, a.team);
        }
      }
      if (eff.timer <= 0 || a.ko) { state.activeSuperEffect = null; a.attackType = null; }
    } else if (eff.type === 'thunder') {
      eff.nextHit -= dt;
      if (eff.nextHit <= 0) {
        eff.nextHit = eff.hitInterval; eff.hitsLeft--;
        const a = eff.actor, t = eff.target;
        if (!t.ko) {
          const isFin = eff.hitsLeft <= 0;
          a.x = clamp(t.x + (Math.random() - 0.5) * 2.2, -FIELD_X + 1.4, FIELD_X - 1.4);
          a.z = clamp(t.z + (Math.random() - 0.5) * 2.2, -FIELD_Z + 1.4, FIELD_Z - 1.4);
          a.facing = Math.atan2(t.z - a.z, t.x - a.x);
          a.attackType = 'punch'; a.attackTimer = 0.15;
          spawnParticles(t.x, 1.6, t.z, 10, 0x38bdf8, 14, 0.3);
          damagePlayer(t, isFin ? 26 : 10, isFin ? 18 : (Math.random() - 0.5) * 4, isFin ? 11 : 2.5, isFin ? (Math.random() - 0.5) * 10 : (Math.random() - 0.5) * 4, isFin ? '⚡ 電角終結！' : '⚡ 電擊！', isFin, a.team);
          if (isFin) { t.stunTimer = 2.6; state.ball.owner = a; }
        }
        if (eff.hitsLeft <= 0 || t.ko) state.activeSuperEffect = null;
      }
    }
  }

  const activePlayer = getActivePlayer();
  for (const p of state.players) {
    if (p.flashTimer > 0) p.flashTimer -= dt;
    if (p.ko) {
      if (p.koTimer > 0) {
        p.koTimer -= dt;
        p.x = clamp(p.x + p.vx * dt, -FIELD_X + 1.0, FIELD_X - 1.0);
        p.z = clamp(p.z + p.vz * dt, -FIELD_Z + 1.0, FIELD_Z - 1.0);
        p.y += p.vy * dt; p.vy -= 28 * dt;
        if (p.y <= 0) { p.y = 0; p.vy *= -0.35; p.vx *= 0.7; p.vz *= 0.7; }
      }
      continue;
    }

    if (p.stunTimer > 0) p.stunTimer -= dt;
    if (p.attackTimer > 0) {
      p.attackTimer -= dt;
      if (!p.attackHitDone && p.attackType && p.attackType !== 'wheel') {
        const hitRange = p.attackType === 'slide' ? 2.8 : (p.attackType === 'kick' ? 3.0 : 2.6);
        for (const foe of state.players) {
          if (foe.team !== p.team && !foe.ko && Math.hypot(foe.x - p.x, foe.z - p.z) < hitRange && Math.abs(foe.y - p.y) < 2.2) {
            p.attackHitDone = true;
            const ang = Math.atan2(foe.z - p.z, foe.x - p.x);
            const isHeavy = p.attackType === 'kick' || (p.attackType === 'punch' && p.comboStep === 2);
            const dmg = (p.attackType === 'kick' ? 24 : (p.attackType === 'slide' ? 18 : (isHeavy ? 18 : 13))) * p.power;
            const kb = isHeavy ? 15 : 8.5;
            damagePlayer(foe, dmg, Math.cos(ang) * kb, isHeavy ? 8.5 : 3.5, Math.sin(ang) * kb, p.attackType === 'kick' ? '💥 飛踢！' : (p.attackType === 'slide' ? '⚡ 鏟翻！' : '👊 重拳！'), isHeavy, p.team);
            if (!state.ball.owner && Math.hypot(state.ball.x - p.x, state.ball.z - p.z) < 3.5) state.ball.owner = p;
            break;
          }
        }
      }
      if (p.attackTimer <= 0) p.attackType = null;
    }

    if (p === activePlayer) updateHumanInput(p, dt);
    else updateAI(p, dt);

    p.x += p.vx * dt; p.z += p.vz * dt; p.y += p.vy * dt;
    if (p.y > 0 || p.vy > 0) p.vy -= 26 * dt;
    if (p.y <= 0) { p.y = 0; if (p.vy < 0) p.vy = 0; }
    if (p.stunTimer > 0) { p.vx *= Math.pow(0.15, dt); p.vz *= Math.pow(0.15, dt); }

    if (!Number.isFinite(p.x)) p.x = p.homePos.x;
    if (!Number.isFinite(p.z)) p.z = p.homePos.z;
    if (!Number.isFinite(p.y)) p.y = 0;
    if (!Number.isFinite(p.facing)) p.facing = p.team === 'shaolin' ? 0 : Math.PI;
    if (p.attackTimer <= 0 && (!state.activeSuperEffect || state.activeSuperEffect.actor !== p)) p.attackType = null;

    p.x = clamp(p.x, -FIELD_X + 1.4, FIELD_X - 1.4);
    p.z = clamp(p.z, -FIELD_Z + 1.4, FIELD_Z - 1.4);
    const spd = Math.hypot(p.vx, p.vz);
    if (spd > 0.6) p.animPhase += dt * spd * 0.95;
  }

  // Ball Physics
  const b = state.ball;
  const ballSpd = Math.hypot(b.vx, b.vz);
  if (b.superFire > 0) {
    b.superFire -= dt;
    spawnParticles(b.x, b.y, b.z, 2, b.superColor, 6, 0.28);
    for (const foe of state.players) {
      if (foe.team !== b.superOwnerTeam && !foe.ko && foe.stunTimer <= 0.1 && Math.hypot(foe.x - b.x, foe.z - b.z) < 2.9 && Math.abs(foe.y - b.y) < 2.6) {
        const ang = Math.atan2(b.vz, b.vx);
        damagePlayer(foe, 55, Math.cos(ang) * 24, 13, Math.sin(ang) * 24, '🔥 必殺轟飛！', true, b.superOwnerTeam);
      }
    }
  } else if (b.powerShot > 0) {
    b.powerShot -= dt;
    if (ballSpd < 12) b.powerShot = 0;
    else {
      if (Math.random() < 0.65) spawnParticles(b.x, b.y, b.z, 1, b.superColor || '#f97316', 5, 0.22);
      for (const foe of state.players) {
        if (foe.team !== b.powerShotTeam && !foe.ko && foe.stunTimer <= 0.1 && Math.hypot(foe.x - b.x, foe.z - b.z) < 2.35 && Math.abs(foe.y - b.y) < 2.5) {
          const ang = Math.atan2(b.vz, b.vx);
          const isShaolinShot = b.powerShotTeam === 'shaolin';
          damagePlayer(
            foe,
            b.powerShotDmg || 24,
            Math.cos(ang) * 18,
            9.5,
            Math.sin(ang) * 18,
            isShaolinShot ? '🔥 魔球轟飛！' : '💀 魔球重創！',
            true,
            b.powerShotTeam
          );
          // Slight slowdown on impact so ball can still blast into the net!
          b.vx *= 0.82; b.vz *= 0.82;
          b.powerShot = Math.min(b.powerShot, 0.35);
          break;
        }
      }
    }
  }

  if (b.owner) {
    if (b.owner.ko || b.owner.stunTimer > 0) b.owner = null;
    else {
      b.x = b.owner.x + Math.cos(b.owner.facing) * 1.25;
      b.z = b.owner.z + Math.sin(b.owner.facing) * 1.25;
      b.y = 0.62 + Math.abs(Math.sin(b.owner.animPhase)) * 0.1;
      b.vx = b.owner.vx; b.vz = b.owner.vz; b.vy = 0;
      b.powerShot = 0;
    }
  } else {
    b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
    b.vy -= 22 * dt;
    if (b.y < 0.56) {
      b.y = 0.56;
      if (Math.abs(b.vy) > 1.8) b.vy = -b.vy * 0.58; else b.vy = 0;
      b.vx *= Math.pow(0.42, dt); b.vz *= Math.pow(0.42, dt);
    }
    if (Math.abs(b.z) > FIELD_Z - 0.6) { b.z = Math.sign(b.z) * (FIELD_Z - 0.6); b.vz = -b.vz * 0.72; }

    const inMouth = Math.abs(b.z) < GOAL_HALF_W && b.y < GOAL_H;
    if (Math.abs(b.x) > FIELD_X) {
      if (inMouth) { onGoal(b.x > 0); return; }
      else { b.x = Math.sign(b.x) * (FIELD_X - 0.6); b.vx = -b.vx * 0.7; }
    }

    for (const p of state.players) {
      if (p.ko || p.stunTimer > 0) continue;
      if (b.superFire > 0 && p.team !== b.superOwnerTeam) continue;
      if (b.powerShot > 0 && p.team !== b.powerShotTeam) continue;
      if (Math.hypot(p.x - b.x, p.z - b.z) < 1.65 && b.y < 2.2) {
        b.owner = p; b.superFire = 0; b.powerShot = 0;
        if (p.team === 'shaolin') {
          const shaolin = state.players.filter((m) => m.team === 'shaolin');
          const idx = shaolin.indexOf(p);
          if (idx >= 0) state.activeIdx = idx;
        }
        break;
      }
    }
  }
}

function onGoal(byShaolin) {
  audio.goal(); state.shake = 1.6; state.crowdExcite = 3.5;
  if (byShaolin) {
    state.scoreShaolin++; state.superGauge = clamp(state.superGauge + 25, 0, 100);
    showBanner('⚽ GOAL!! 少林隊破網得分！', '球門都要踢爆了！', 1.8);
  } else {
    state.scoreEnemy++; state.superGauge = clamp(state.superGauge + 30, 0, 100);
    showBanner(`💀 ${STAGES[state.stageId].enemyTeam} 進球！`, '快集氣反擊把他們打下場！', 1.8);
  }
  spawnParticles(state.ball.x, 2.0, state.ball.z, 34, byShaolin ? 0xfacc15 : 0xf43f5e, 16, 0.8);
  state.goalFreeze = 1.5;
  updateHUD();
  if (state.scoreShaolin >= state.goalLimit) setTimeout(() => endMatch(true, `少林隊以 ${state.scoreShaolin} : ${state.scoreEnemy} 擊敗 ${STAGES[state.stageId].enemyTeam}！`), 1300);
  else if (state.scoreEnemy >= state.goalLimit) setTimeout(() => endMatch(false, `${STAGES[state.stageId].enemyTeam} 率先拿下 ${state.goalLimit} 球！調整陣容再戰！`), 1300);
}

function endMatch(win, msg) {
  if (!state.running) return;
  state.running = false;
  document.getElementById('modalTitle').textContent = win ? '🏆 少林功夫好嘢！大獲全勝！' : '💥 惜敗！調整陣容再戰';
  document.getElementById('modalDesc').textContent = msg;
  buildRosterUI(); updateStageButtons();
  document.getElementById('overlayModal').classList.remove('hidden');
}

// =========================================================================
// 7. 2D FX OVERLAY (SHARP OVERHEAD HP / P1 CURSOR / SF6 GRAFFITI CUTSCENE)
// =========================================================================
const tmpProj = new THREE.Vector3();
function projectToScreen(x, y, z) {
  tmpProj.set(x, y, z).project(camera);
  if (tmpProj.z > 1) return null;
  return { x: (tmpProj.x * 0.5 + 0.5) * viewW, y: (-tmpProj.y * 0.5 + 0.5) * viewH };
}

function renderFxOverlay() {
  fxCtx.clearRect(0, 0, viewW, viewH);
  const activeP = getActivePlayer();
  const isSuper = !!state.superCutscene;

  if (!isSuper) {
    for (const p of state.players) {
      if (p.ko) continue;
      const pos = projectToScreen(p.x, p.y + 3.15, p.z);
      if (!pos) continue;
      const bw = 42, bx = pos.x - bw * 0.5, by = pos.y;
      fxCtx.fillStyle = 'rgba(0,0,0,0.75)';
      fxCtx.fillRect(bx - 1, by - 1, bw + 2, 6);
      const pct = p.hp / p.maxHp;
      fxCtx.fillStyle = pct > 0.5 ? '#22c55e' : (pct > 0.25 ? '#eab308' : '#ef4444');
      fxCtx.fillRect(bx, by, bw * pct, 4);

      if (p === activeP) {
        const bounce = Math.sin(state.time * 10) * 4;
        const my = by - 7 + bounce;
        fxCtx.fillStyle = '#fde047'; fxCtx.strokeStyle = '#000'; fxCtx.lineWidth = 2.5;
        fxCtx.beginPath(); fxCtx.moveTo(pos.x, my); fxCtx.lineTo(pos.x - 10, my - 13); fxCtx.lineTo(pos.x + 10, my - 13); fxCtx.closePath();
        fxCtx.fill(); fxCtx.stroke();
        fxCtx.font = '900 12px sans-serif'; fxCtx.textAlign = 'center';
        fxCtx.strokeStyle = '#000'; fxCtx.lineWidth = 3.5; fxCtx.strokeText('P1', pos.x, my - 17);
        fxCtx.fillStyle = '#fde047'; fxCtx.fillText('P1', pos.x, my - 17);
      }
    }
  }

  for (const pop of state.popups) {
    const pos = projectToScreen(pop.x, pop.y, pop.z);
    if (!pos) continue;
    fxCtx.save();
    fxCtx.globalAlpha = clamp(pop.life / pop.maxLife, 0, 1);
    fxCtx.font = `900 ${Math.floor(18 * pop.scale)}px sans-serif`;
    fxCtx.textAlign = 'center';
    fxCtx.strokeStyle = '#000'; fxCtx.lineWidth = 4; fxCtx.strokeText(pop.text, pos.x, pos.y);
    fxCtx.fillStyle = pop.color; fxCtx.fillText(pop.text, pos.x, pos.y);
    fxCtx.restore();
  }

  // SF6 Super Art Graffiti & Letterbox Overlay
  if (isSuper) {
    const cut = state.superCutscene;
    const t = cut.timer / cut.duration;
    const actor = cut.actor;

    fxCtx.save();
    fxCtx.translate(viewW * 0.5, viewH * 0.5);
    fxCtx.strokeStyle = actor.superColor; fxCtx.globalAlpha = 0.35;
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2 + t * 2.8;
      const r1 = 140 + (i % 3) * 45, r2 = Math.max(viewW, viewH) * 0.75;
      fxCtx.lineWidth = 2 + (i % 4) * 2;
      fxCtx.beginPath(); fxCtx.moveTo(Math.cos(a) * r1, Math.sin(a) * r1); fxCtx.lineTo(Math.cos(a) * r2, Math.sin(a) * r2); fxCtx.stroke();
    }
    fxCtx.globalAlpha = 0.62;
    for (const blob of cut.inkBlobs) {
      const d = (blob.dist * Math.min(viewW, viewH) * 0.55) * Math.min(1, t * 2.8 * blob.speed);
      fxCtx.fillStyle = blob.color;
      fxCtx.beginPath();
      fxCtx.ellipse(Math.cos(blob.angle + t * 0.4) * d, Math.sin(blob.angle + t * 0.4) * d, blob.size, blob.size * 0.42, blob.angle, 0, Math.PI * 2);
      fxCtx.fill();
    }
    fxCtx.restore();

    const barH = viewH * 0.11;
    fxCtx.fillStyle = '#000';
    fxCtx.fillRect(0, 0, viewW, barH);
    fxCtx.fillRect(0, viewH - barH, viewW, barH);

    const slideIn = Math.min(1, t * 5);
    fxCtx.save();
    fxCtx.font = `900 ${Math.floor(Math.min(72, viewW * 0.08))}px sans-serif`;
    fxCtx.textAlign = 'center';
    const tx = viewW * 0.5 + (1 - slideIn) * 220;
    fxCtx.lineWidth = 10; fxCtx.strokeStyle = '#000';
    fxCtx.strokeText(`⚡ ${actor.superName} ⚡`, tx, viewH * 0.22);
    fxCtx.fillStyle = actor.superColor;
    fxCtx.fillText(`⚡ ${actor.superName} ⚡`, tx, viewH * 0.22);

    fxCtx.font = `bold ${Math.floor(Math.min(22, viewW * 0.028))}px sans-serif`;
    fxCtx.strokeStyle = '#000'; fxCtx.lineWidth = 5;
    fxCtx.strokeText(actor.superQuote, viewW * 0.5, viewH - barH - 22);
    fxCtx.fillStyle = '#fff';
    fxCtx.fillText(actor.superQuote, viewW * 0.5, viewH - barH - 22);
    fxCtx.restore();
  }
}

// =========================================================================
// 8. HUD SYNC & MAIN ANIMATION LOOP
// =========================================================================
let hudTick = 0;
function updateHUD() {
  document.getElementById('scoreShaolin').textContent = state.scoreShaolin;
  document.getElementById('scoreEnemy').textContent = state.scoreEnemy;
  const mins = Math.floor(state.timeLeft / 60), secs = Math.floor(state.timeLeft % 60);
  document.getElementById('timerDisplay').textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  const pct = Math.floor(state.superGauge);
  document.getElementById('superPct').textContent = `${pct}%`;
  document.getElementById('superBar').style.width = `${pct}%`;

  const btnSuper = document.getElementById('btnSuperHud');
  if (pct >= 100) {
    btnSuper.className = 'btn-circle super-ready';
    btnSuper.innerHTML = '<kbd class="key-badge">SPC</kbd><span>🔥</span><small>放絕招!</small>';
  } else {
    btnSuper.className = 'btn-circle md dark';
    btnSuper.innerHTML = '<kbd class="key-badge">SPC</kbd><span>🔥</span><small>大絕</small>';
  }

  const activeP = getActivePlayer();
  if (activeP) {
    document.getElementById('activeCharName').textContent = `▶ ${activeP.short}`;
    document.getElementById('activeSuperName').textContent = activeP.superName;
  }

  // Dynamic context-aware button labels (with ball vs without ball)
  const hasBall = !!(activeP && state.ball && state.ball.owner === activeP);
  const iconJ = document.getElementById('iconJ'), lblJ = document.getElementById('lblJ');
  const iconK = document.getElementById('iconK'), lblK = document.getElementById('lblK');
  const iconL = document.getElementById('iconL'), lblL = document.getElementById('lblL');
  if (lblJ && lblK && lblL) {
    iconJ.textContent = hasBall ? '⚽' : '👊';
    lblJ.textContent = hasBall ? '傳球' : '出拳';
    iconK.textContent = hasBall ? '🔥' : '🦶';
    lblK.textContent = hasBall ? '魔球射' : '飛踢';
    iconL.textContent = hasBall ? '💨' : '⚡';
    lblL.textContent = hasBall ? '衝刺' : '滑鏟';
  }

  const renderCards = (team, containerId, isRight) => {
    const list = state.players.filter((p) => p.team === team);
    document.getElementById(containerId).innerHTML = list.map((p) => {
      const hpPct = Math.round((p.hp / p.maxHp) * 100);
      const isAct = p === activeP;
      const color = p.ko ? '#52525b' : (team === 'shaolin' ? (isAct ? '#facc15' : '#34d399') : '#f43f5e');
      return `
        <div class="hp-row ${isRight ? 'right' : ''} ${p.ko ? 'ko' : ''}">
          <span style="color:${isAct ? '#fde047' : '#f4f4f5'}">${p.ko ? '✖' : (isAct ? '▶' : '')}${p.short.slice(0, 3)}</span>
          <div class="hp-track ${isAct ? 'active' : ''}">
            <div class="hp-fill" style="width:${hpPct}%;background:${color};${isRight ? 'margin-left:auto' : ''}"></div>
          </div>
        </div>`;
    }).join('');
  };
  renderCards('shaolin', 'shaolinCards', false);
  renderCards('enemy', 'enemyCards', true);
}

const camTarget = new THREE.Vector3(0, 1.3, 0);
let lastTs = performance.now();

function animate(ts) {
  requestAnimationFrame(animate);
  const rawDt = Math.min(0.05, (ts - lastTs) / 1000);
  lastTs = ts;
  state.time += rawDt;

  if (state.shake > 0) state.shake = Math.max(0, state.shake - rawDt * 4.5);
  if (state.crowdExcite > 0) state.crowdExcite = Math.max(0, state.crowdExcite - rawDt);
  if (state.bannerTimer > 0) {
    state.bannerTimer -= rawDt;
    if (state.bannerTimer <= 0) document.getElementById('bannerBox').classList.add('hidden');
  }

  // Update 3D particles & rings
  for (let i = state.particles.length - 1; i >= 0; i--) {
    const pt = state.particles[i];
    pt.life -= rawDt;
    pt.mesh.position.x += pt.vx * rawDt;
    pt.mesh.position.y += pt.vy * rawDt;
    pt.mesh.position.z += pt.vz * rawDt;
    pt.vy -= 18 * rawDt;
    if (pt.mesh.position.y < 0.1) { pt.mesh.position.y = 0.1; pt.vy *= -0.4; }
    pt.mesh.scale.setScalar(Math.max(0.01, pt.life / pt.maxLife));
    if (pt.life <= 0) { particleGroup.remove(pt.mesh); state.particles.splice(i, 1); }
  }
  for (let i = state.rings.length - 1; i >= 0; i--) {
    const rg = state.rings[i];
    rg.life -= rawDt;
    rg.scale = lerp(rg.scale, rg.maxScale, rawDt * 9);
    rg.mesh.scale.setScalar(rg.scale);
    rg.mat.opacity = clamp(rg.life / rg.maxLife, 0, 1);
    if (rg.life <= 0) { particleGroup.remove(rg.mesh); rg.mat.dispose(); state.rings.splice(i, 1); }
  }
  for (let i = state.popups.length - 1; i >= 0; i--) {
    const pop = state.popups[i];
    pop.life -= rawDt; pop.y += rawDt * 2.2;
    if (pop.life <= 0) state.popups.splice(i, 1);
  }

  if (state.running) {
    if (state.superCutscene) {
      state.superCutscene.timer += rawDt;
      if (state.superCutscene.timer >= state.superCutscene.duration) {
        const actor = state.superCutscene.actor;
        state.superCutscene = null;
        executeSuperAfterCutscene(actor);
      }
    } else if (state.goalFreeze > 0) {
      state.goalFreeze -= rawDt;
      if (state.goalFreeze <= 0) resetPositions();
    } else if (state.hitStop > 0) {
      state.hitStop -= rawDt;
    } else {
      state.timeLeft = Math.max(0, state.timeLeft - rawDt);
      if (state.timeLeft <= 0) {
        endMatch(state.scoreShaolin >= state.scoreEnemy, `時間到！終場 少林 ${state.scoreShaolin} : ${state.scoreEnemy} ${STAGES[state.stageId].enemyTeam}`);
      } else updatePhysics(rawDt);
    }
    hudTick += rawDt;
    if (hudTick >= 0.08) { hudTick = 0; updateHUD(); }
  }
  state.justPressed = {};

  // Sync 3D visuals
  const activeP = getActivePlayer();
  const isSuper = !!state.superCutscene;
  for (const p of state.players) {
    p.rig.updatePose(p, p === activeP, isSuper && state.superCutscene.actor === p, state.time, state.superGauge >= 100);
  }

  if (state.ball) {
    const b = state.ball;
    const isBlazing = b.superFire > 0 || b.powerShot > 0;
    ballVisual.group.position.set(b.x, b.y, b.z);
    ballVisual.sphere.rotation.x += b.vz * rawDt * 1.4;
    ballVisual.sphere.rotation.z -= b.vx * rawDt * 1.4;
    ballVisual.aura.visible = isBlazing;
    ballVisual.light.intensity = b.superFire > 0 ? 22 : (b.powerShot > 0 ? 12 : 0);
    if (isBlazing) {
      ballVisual.aura.material.color.set(b.superColor || '#f97316');
      ballVisual.light.color.set(b.superColor || '#f97316');
    }
  }

  stadium.updateCrowd(state.time, state.crowdExcite);

  // Update 3D Camera (Broadcast vs SF6 Orbital Close-up)
  const sx = (Math.random() - 0.5) * state.shake;
  const sy = (Math.random() - 0.5) * state.shake;
  if (isSuper) {
    const cut = state.superCutscene;
    const t = cut.timer / cut.duration;
    const a = cut.actor;
    const orbitAng = a.facing + (t - 0.5) * 1.6;
    const dist = lerp(6.8, 3.8, Math.min(1, t * 2.2));
    camera.position.set(a.x + Math.cos(orbitAng) * dist + sx, a.y + 1.85 + Math.sin(t * Math.PI) * 0.45 + sy, a.z + Math.sin(orbitAng) * dist);
    camTarget.set(a.x, a.y + 2.1, a.z);
    camera.lookAt(camTarget);
    stadium.setSuperLighting(true, camTarget, a.superColor);
  } else {
    stadium.setSuperLighting(false);
    const b = state.ball;
    const mixX = activeP ? (activeP.x * 0.8 + b.x * 0.2) : b.x;
    const mixZ = activeP ? (activeP.z * 0.75 + b.z * 0.25) : b.z;
    const fx = clamp(mixX, -FIELD_X + 4, FIELD_X - 4);
    const fz = clamp(mixZ * 0.7, -11, 11);
    const isPortrait = viewW < viewH;
    camera.position.x = lerp(camera.position.x, fx, 0.12) + sx;
    camera.position.y = lerp(camera.position.y, isPortrait ? 24.5 : 19.5, 0.08) + sy;
    camera.position.z = lerp(camera.position.z, fz + (isPortrait ? 33 : 28), 0.12);
    camTarget.x = lerp(camTarget.x, fx, 0.16);
    camTarget.y = lerp(camTarget.y, 1.3, 0.12);
    camTarget.z = lerp(camTarget.z, fz, 0.16);
    camera.lookAt(camTarget);
  }

  renderer.render(scene, camera);
  renderFxOverlay();
}

// Init background preview + UI
spawnMatchEntities();
buildRosterUI();
updateStageButtons();
updateHUD();
requestAnimationFrame(animate);
