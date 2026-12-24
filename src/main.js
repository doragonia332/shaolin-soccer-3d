import * as THREE from 'three';
import { buildStadium, FIELD_X, FIELD_Z, GOAL_HALF_W, GOAL_H } from './scene/stadium.js';
import { createCharacterRig, preloadCustomHeadFromURL, hasCustomHead } from './scene/character.js';
import { AudioEngine } from './audio/bgm.js';
import { ALL_HEROES, HOME_SLOTS, STAGES } from './game/roster.js';
import { P2PManager } from './net/p2p.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

const ENEMY_HOME_SLOTS = [
  { x: 8, z: 0 },
  { x: 17, z: -7.5 },
  { x: 17, z: 7.5 },
];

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

const particleGroup = new THREE.Group();
scene.add(particleGroup);
const sharedParticleGeo = new THREE.SphereGeometry(0.18, 6, 6);
const sharedRingGeo = new THREE.RingGeometry(0.85, 1.0, 28);

let viewW = window.innerWidth, viewH = window.innerHeight;
function onResize() {
  viewW = window.innerWidth;
  viewH = window.innerHeight;
  const aspect = viewW / Math.max(1, viewH);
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
// 2. GAME STATE, BENCH (6-PLAYER ROSTER) & P2P NETWORKING
// =========================================================================
const audio = new AudioEngine();
const state = {
  running: false,
  gameMode: 'solo', // 'solo' | 'pvp'
  selectedHeroIds: ['sing', 'wheel', 'thunder'],
  remoteHeroIds: ['ironhead', 'ghost', 'mui'],
  stageId: 6,
  matchDuration: 300, // 180 | 300 | 600
  inspectMode: 0,
  timeLeft: 300,
  scoreShaolin: 0,
  scoreEnemy: 0,
  superGaugeP1: 55,
  superGaugeP2: 55,
  activeIdxP1: 0,
  activeIdxP2: 0,
  benchShaolin: [], // remaining 3 subs
  benchEnemy: [],   // remaining 3 subs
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
  remoteInput: { mx: 0, mz: 0, charge: false, justPressed: {} },
  time: 0,
};
audio.isRunningFn = () => state.running;

const p2p = new P2PManager({
  onStatus(text, ok) {
    const el = document.getElementById('pvpStatusText');
    if (el) {
      el.textContent = text;
      el.style.color = ok ? '#4ade80' : '#7dd3fc';
    }
    updateStartButtonState();
  },
  onConnected(role) {
    if (role === 'guest') {
      p2p.send({ type: 'p2Roster', ids: state.selectedHeroIds });
    }
    updateStartButtonState();
  },
  onDisconnected() {
    if (state.running && state.gameMode === 'pvp') {
      endMatch(true, '對手已斷線，本場對戰結束！');
    }
    updateStartButtonState();
  },
  onMessage(msg) {
    handleP2PMessage(msg);
  },
});

function isGuestClient() {
  return state.gameMode === 'pvp' && p2p.role === 'guest' && p2p.connected;
}
function isHostServer() {
  return state.gameMode === 'pvp' && p2p.role === 'host' && p2p.connected;
}

const playerGroup = new THREE.Group();
scene.add(playerGroup);

function clearPlayers() {
  while (playerGroup.children.length > 0) playerGroup.remove(playerGroup.children[0]);
  state.players = [];
}

function makePvpAwayVariant(heroDef) {
  return {
    ...heroDef,
    jersey: '#991b1b',
    trim: '#fde047',
    shorts: '#09090b',
  };
}

function createPlayer(def, team, slotIdx, isEvilStage) {
  const slots = team === 'shaolin' ? HOME_SLOTS : ENEMY_HOME_SLOTS;
  const home = def.homePos || slots[slotIdx % slots.length];
  const rig = createCharacterRig(def, team, isEvilStage);
  playerGroup.add(rig.root);
  return {
    ...def,
    homePos: { x: home.x, z: home.z },
    slotIdx,
    team,
    rig,
    x: home.x, y: 0, z: home.z,
    vx: 0, vy: 0, vz: 0,
    facing: team === 'shaolin' ? 0 : Math.PI,
    hp: def.maxHp,
    ko: false, koTimer: 0, subPending: false,
    stunTimer: 0, attackTimer: 0, attackType: null, attackHitDone: false,
    comboStep: 0, animPhase: Math.random() * 6,
    charging: false, aiCooldown: 0.4 + Math.random() * 0.5, flashTimer: 0,
  };
}

function replacePlayerWithSub(koPlayer, subDef) {
  const idx = state.players.indexOf(koPlayer);
  if (idx < 0) return;
  playerGroup.remove(koPlayer.rig.root);

  const isEvil = state.gameMode === 'solo' && state.stageId === 6;
  const def = (state.gameMode === 'pvp' && koPlayer.team === 'enemy') ? makePvpAwayVariant(subDef) : subDef;
  const sub = createPlayer(def, koPlayer.team, koPlayer.slotIdx, isEvil);
  // Enter from sideline running in!
  sub.x = koPlayer.team === 'shaolin' ? -12 : 12;
  sub.z = -FIELD_Z + 2.0;
  sub.y = 0;
  state.players[idx] = sub;

  spawnParticles(sub.x, 1.4, sub.z, 14, koPlayer.team === 'shaolin' ? 0xfacc15 : 0xf43f5e, 9, 0.45);
  spawnPopup(sub.x, 3.3, sub.z, `🏃 替補：${sub.short}`, '#38bdf8', 1.15);
  const leftCount = koPlayer.team === 'shaolin' ? state.benchShaolin.length : state.benchEnemy.length;
  const msgTitle = `🏃 替補上場：${sub.name}`;
  const msgSub = `剩餘板凳替補：${leftCount} 人`;
  showBanner(msgTitle, msgSub, 1.7);
  if (isHostServer()) {
    p2p.send({ type: 'evt', kind: 'sub', idx, heroId: sub.id, team: sub.team, title: msgTitle, sub: msgSub });
  }
  updateHUD();
}

function resetBall(kickoffX = 0) {
  state.ball = {
    x: kickoffX, y: 0.65, z: 0,
    vx: 0, vy: 0, vz: 0,
    owner: null, superFire: 0, powerShot: 0,
    powerShotTeam: null, powerShotDmg: 24,
    superColor: '#f59e0b', superOwnerTeam: null,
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
  if (!particleMatCache.has(key)) particleMatCache.set(key, new THREE.MeshBasicMaterial({ color: colorHex }));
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
// 4. LOBBY UI (SOLO / WEBRTC PVP / 6-PLAYER ROSTER / GLB IMPORT)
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
        ${selected ? `<span class="slot-pill">先發 ${selIdx + 1}</span>` : `<span class="slot-pill" style="background:#3f3f46;color:#e4e4e7">板凳</span>`}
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
      if (p2p.role === 'guest' && p2p.connected) {
        p2p.send({ type: 'p2Roster', ids: state.selectedHeroIds });
      }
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

  document.getElementById('squadCountBadge').textContent = `先發 ${state.selectedHeroIds.length} / 3（其餘 3 人替補）`;
  updateStartButtonState();
}

function updateStartButtonState() {
  const startBtn = document.getElementById('btnStartMatch');
  const stageWrap = document.getElementById('stagePickerWrap');
  const pvpPanel = document.getElementById('pvpPanel');
  const isPvp = state.gameMode === 'pvp';

  stageWrap.style.display = isPvp ? 'none' : 'flex';
  pvpPanel.classList.toggle('hidden', !isPvp);
  document.getElementById('tabSolo').classList.toggle('active', !isPvp);
  document.getElementById('tabPvp').classList.toggle('active', isPvp);

  if (!isPvp) {
    startBtn.textContent = '⚽ 單人開球！';
    startBtn.disabled = state.selectedHeroIds.length !== 3;
  } else if (p2p.role === 'host' && p2p.connected) {
    startBtn.textContent = '⚔️ 連線開球！';
    startBtn.disabled = state.selectedHeroIds.length !== 3;
  } else if (p2p.role === 'guest' && p2p.connected) {
    startBtn.textContent = '⏳ 等待房主開球...';
    startBtn.disabled = true;
  } else {
    startBtn.textContent = '請先開房或加入房號';
    startBtn.disabled = true;
  }
  startBtn.style.opacity = startBtn.disabled ? '0.5' : '1';
}

function updateStageButtons() {
  document.querySelectorAll('[data-stage]').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.stage) === state.stageId);
  });
  document.querySelectorAll('[data-dur]').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.dur) === state.matchDuration);
  });
}

function spawnMatchEntities(p1StartIds, p2StartIds, mode, stageId) {
  clearPlayers();
  const isEvil = mode === 'solo' && stageId === 6;
  const p1Starters = p1StartIds.map((id) => ALL_HEROES.find((h) => h.id === id));
  const p1Bench = ALL_HEROES.filter((h) => !p1StartIds.includes(h.id));
  state.benchShaolin = [...p1Bench];

  let p2Starters, p2Bench;
  if (mode === 'pvp') {
    p2Starters = p2StartIds.map((id) => makePvpAwayVariant(ALL_HEROES.find((h) => h.id === id)));
    p2Bench = ALL_HEROES.filter((h) => !p2StartIds.includes(h.id));
  } else {
    const stg = STAGES[stageId];
    p2Starters = stg.roster;
    // Generate 3 bench substitutes for enemy AI squad (6 total players)
    p2Bench = stg.roster.map((r, i) => ({
      ...r,
      id: `${r.id}_sub`,
      name: `${r.name}(替補)`,
      short: `替${r.short.slice(0, 2)}`,
      isGK: i === 2,
      homePos: ENEMY_HOME_SLOTS[i],
    }));
  }
  state.benchEnemy = [...p2Bench];

  state.players = [
    ...p1Starters.map((h, i) => createPlayer(h, 'shaolin', i, isEvil)),
    ...p2Starters.map((d, i) => createPlayer(d, 'enemy', i, isEvil)),
  ];
  resetBall(0);
}

function startMatch(fromRemotePayload = null) {
  const mode = fromRemotePayload ? 'pvp' : state.gameMode;
  const p1Ids = fromRemotePayload ? fromRemotePayload.p1Ids : [...state.selectedHeroIds];
  const p2Ids = fromRemotePayload ? fromRemotePayload.p2Ids : [...state.remoteHeroIds];
  const duration = fromRemotePayload ? fromRemotePayload.duration : state.matchDuration;
  const stageId = fromRemotePayload ? 6 : state.stageId;

  if (p1Ids.length < 3) return;
  state.gameMode = mode;
  state.running = true;
  state.timeLeft = duration;
  state.scoreShaolin = 0;
  state.scoreEnemy = 0;
  state.superGaugeP1 = 55;
  state.superGaugeP2 = 55;
  state.activeIdxP1 = 0;
  state.activeIdxP2 = 0;
  state.hitStop = 0;
  state.goalFreeze = 0;
  state.crowdExcite = 1.8;
  state.superCutscene = null;
  state.activeSuperEffect = null;
  spawnMatchEntities(p1Ids, p2Ids, mode, stageId);

  document.getElementById('leftTeamLabel').textContent = mode === 'pvp' ? 'P1 少林' : '少林';
  document.getElementById('enemyTeamLabel').textContent = mode === 'pvp' ? 'P2 挑戰' : STAGES[stageId].enemyTeam;
  document.getElementById('overlayModal').classList.add('hidden');
  const title = mode === 'pvp' ? '⚔️ 跨裝置連線對戰開球！' : STAGES[stageId].badge;
  showBanner(title, `6 人全員上陣 · ${Math.round(duration / 60)} 分鐘激戰！`, 1.6);
  audio.init();
  updateHUD();

  if (isHostServer() && !fromRemotePayload) {
    p2p.send({ type: 'start', p1Ids, p2Ids, duration });
  }
}

// =========================================================================
// 5. P2P MESSAGE HANDLING (HOST <-> GUEST SYNC)
// =========================================================================
function handleP2PMessage(msg) {
  if (!msg || !msg.type) return;

  if (msg.type === 'p2Roster' && p2p.role === 'host') {
    if (Array.isArray(msg.ids) && msg.ids.length === 3) {
      state.remoteHeroIds = msg.ids;
    }
    return;
  }

  if (msg.type === 'start' && p2p.role === 'guest') {
    startMatch(msg);
    return;
  }

  if (msg.type === 'input' && isHostServer()) {
    state.remoteInput.mx = Number(msg.mx) || 0;
    state.remoteInput.mz = Number(msg.mz) || 0;
    state.remoteInput.charge = !!msg.charge;
    if (msg.jp) {
      for (const k of Object.keys(msg.jp)) {
        if (msg.jp[k]) state.remoteInput.justPressed[k] = true;
      }
    }
    return;
  }

  if (msg.type === 'snap' && isGuestClient()) {
    applyHostSnapshot(msg);
    return;
  }

  if (msg.type === 'evt' && isGuestClient()) {
    if (msg.kind === 'hit') {
      audio.hit(msg.heavy);
      state.shake = Math.max(state.shake, msg.heavy ? 1.0 : 0.4);
      spawnParticles(msg.x, msg.y, msg.z, msg.heavy ? 14 : 8, msg.heavy ? 0xf97316 : 0xfef08a, 10, 0.4);
      spawnPopup(msg.x, msg.y + 1.4, msg.z, msg.label, msg.heavy ? '#fb7185' : '#fde047', msg.heavy ? 1.2 : 1.0);
    } else if (msg.kind === 'ko') {
      audio.ko(); state.shake = 1.6; state.crowdExcite = 2.8;
      showBanner(msg.title, msg.sub, 1.9);
    } else if (msg.kind === 'sub') {
      const hero = ALL_HEROES.find((h) => h.id === msg.heroId);
      const cur = state.players[msg.idx];
      if (hero && cur) {
        playerGroup.remove(cur.rig.root);
        const def = msg.team === 'enemy' ? makePvpAwayVariant(hero) : hero;
        state.players[msg.idx] = createPlayer(def, msg.team, cur.slotIdx, false);
      }
      showBanner(msg.title, msg.sub, 1.7);
    } else if (msg.kind === 'goal') {
      audio.goal(); state.shake = 1.6; state.crowdExcite = 3.2;
      showBanner(msg.title, msg.sub, 1.8);
    } else if (msg.kind === 'superStart') {
      audio.superFreeze();
      const actor = state.players[msg.actorIdx];
      if (actor) {
        const inkBlobs = [];
        for (let i = 0; i < 24; i++) {
          inkBlobs.push({
            angle: (i / 24) * Math.PI * 2, dist: 0.25 + (i % 5) * 0.12,
            size: 24 + (i % 4) * 14, color: i % 2 === 0 ? actor.superColor : actor.superInk, speed: 1.2,
          });
        }
        state.superCutscene = { actor, timer: 0, duration: 1.75, inkBlobs };
      }
    } else if (msg.kind === 'superEnd') {
      state.superCutscene = null;
      stadium.setSuperLighting(false);
      audio.superUnleash();
      state.shake = 1.8;
    } else if (msg.kind === 'matchEnd') {
      endMatch(msg.p2Win, msg.text);
    }
  }
}

function sendHostSnapshot() {
  if (!isHostServer() || !state.running) return;
  const b = state.ball;
  p2p.send({
    type: 'snap',
    t: state.timeLeft,
    s1: state.scoreShaolin,
    s2: state.scoreEnemy,
    g1: state.superGaugeP1,
    g2: state.superGaugeP2,
    a1: state.activeIdxP1,
    a2: state.activeIdxP2,
    b1: state.benchShaolin.length,
    b2: state.benchEnemy.length,
    ps: state.players.map((p) => [
      +p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2),
      +p.facing.toFixed(2), Math.round(p.hp), p.ko ? 1 : 0,
      p.attackType || '', p.stunTimer > 0 ? 1 : 0, p.charging ? 1 : 0,
      +p.animPhase.toFixed(2), p.flashTimer > 0 ? 1 : 0,
    ]),
    bl: [
      +b.x.toFixed(2), +b.y.toFixed(2), +b.z.toFixed(2),
      +b.vx.toFixed(1), +b.vz.toFixed(1),
      b.owner ? state.players.indexOf(b.owner) : -1,
      b.superFire > 0 ? 2 : (b.powerShot > 0 ? 1 : 0),
      b.superColor || '#f97316',
    ],
  });
}

function applyHostSnapshot(s) {
  state.timeLeft = s.t;
  state.scoreShaolin = s.s1;
  state.scoreEnemy = s.s2;
  state.superGaugeP1 = s.g1;
  state.superGaugeP2 = s.g2;
  state.activeIdxP1 = s.a1;
  state.activeIdxP2 = s.a2;
  state.benchShaolin.length = s.b1;
  state.benchEnemy.length = s.b2;

  for (let i = 0; i < state.players.length && i < s.ps.length; i++) {
    const p = state.players[i];
    const d = s.ps[i];
    p.x = lerp(p.x, d[0], 0.55);
    p.y = lerp(p.y, d[1], 0.55);
    p.z = lerp(p.z, d[2], 0.55);
    p.facing = d[3];
    p.hp = d[4];
    p.ko = !!d[5];
    p.koTimer = p.ko ? 0 : 1;
    p.attackType = d[6] || null;
    p.stunTimer = d[7] ? 0.4 : 0;
    p.charging = !!d[8];
    p.animPhase = d[9];
    p.flashTimer = d[10] ? 0.15 : 0;
  }

  if (state.ball && s.bl) {
    const b = state.ball;
    b.x = lerp(b.x, s.bl[0], 0.6);
    b.y = lerp(b.y, s.bl[1], 0.6);
    b.z = lerp(b.z, s.bl[2], 0.6);
    b.vx = s.bl[3];
    b.vz = s.bl[4];
    b.owner = s.bl[5] >= 0 ? state.players[s.bl[5]] : null;
    b.superFire = s.bl[6] === 2 ? 1 : 0;
    b.powerShot = s.bl[6] === 1 ? 1 : 0;
    b.superColor = s.bl[7];
  }
}

// =========================================================================
// 6. INPUTS (KEYBOARD + MULTI-TOUCH JOYSTICK + LOBBY BUTTONS)
// =========================================================================
window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  if (!state.keys[e.code]) state.justPressed[e.code] = true;
  state.keys[e.code] = true;
});
window.addEventListener('keyup', (e) => { state.keys[e.code] = false; });

document.getElementById('tabSolo').addEventListener('click', () => {
  state.gameMode = 'solo';
  p2p.disconnect();
  updateStartButtonState();
});
document.getElementById('tabPvp').addEventListener('click', () => {
  state.gameMode = 'pvp';
  updateStartButtonState();
});

document.getElementById('btnHostRoom').addEventListener('click', () => {
  const code = p2p.hostRoom();
  document.getElementById('inputRoomCode').value = code;
  document.getElementById('btnCopyRoom').classList.remove('hidden');
});
document.getElementById('btnJoinRoom').addEventListener('click', () => {
  const code = document.getElementById('inputRoomCode').value;
  p2p.joinRoom(code);
  document.getElementById('btnCopyRoom').classList.add('hidden');
});
document.getElementById('btnCopyRoom').addEventListener('click', () => {
  if (p2p.roomCode && navigator.clipboard) {
    navigator.clipboard.writeText(p2p.roomCode).catch(() => {});
    const b = document.getElementById('btnCopyRoom');
    b.textContent = '已複製！';
    setTimeout(() => { b.textContent = '複製房號'; }, 1200);
  }
});

document.querySelectorAll('[data-stage]').forEach((btn) => {
  btn.addEventListener('click', () => { state.stageId = Number(btn.dataset.stage); updateStageButtons(); });
});
document.querySelectorAll('[data-dur]').forEach((btn) => {
  btn.addEventListener('click', () => { state.matchDuration = Number(btn.dataset.dur); updateStageButtons(); });
});

const normalDebugMat = new THREE.MeshNormalMaterial();
const wireDebugMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, wireframe: true });
document.getElementById('btnInspect')?.addEventListener('click', () => {
  state.inspectMode = (state.inspectMode + 1) % 3;
  const labels = ['PBR 完整著色', 'Normal 法線通道', '3D 臉部雕刻網格'];
  scene.overrideMaterial = state.inspectMode === 1 ? normalDebugMat : (state.inspectMode === 2 ? wireDebugMat : null);
  showBanner(`🔬 ${labels[state.inspectMode]}`, '再點 🔬 可切換通道', 1.3);
});

document.getElementById('btnStartMatch').addEventListener('click', () => startMatch());
document.getElementById('btnMenu').addEventListener('click', () => {
  state.running = false;
  document.getElementById('modalTitle').textContent = '少林足球 3D：陣容 / 連線大廳';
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
// 7. COMBAT, 6 SUPER ARTS, BENCH SUBS & PHYSICS (HOST / SOLO)
// =========================================================================
function getActivePlayerForTeam(team) {
  const list = state.players.filter((p) => p.team === team);
  const key = team === 'shaolin' ? 'activeIdxP1' : 'activeIdxP2';
  if (list[state[key]] && !list[state[key]].ko) return list[state[key]];
  const idx = list.findIndex((p) => !p.ko);
  if (idx >= 0) { state[key] = idx; return list[idx]; }
  return null;
}

function getLocalControlledPlayer() {
  return isGuestClient() ? getActivePlayerForTeam('enemy') : getActivePlayerForTeam('shaolin');
}

function switchActivePlayerForTeam(team) {
  const list = state.players.filter((p) => p.team === team);
  const key = team === 'shaolin' ? 'activeIdxP1' : 'activeIdxP2';
  for (let step = 1; step <= list.length; step++) {
    const next = (state[key] + step) % list.length;
    if (!list[next].ko) {
      state[key] = next;
      const np = list[next];
      spawnParticles(np.x, np.y + 1.5, np.z, 12, team === 'shaolin' ? 0xfde047 : 0x38bdf8, 8, 0.4);
      spawnPopup(np.x, np.y + 3.4, np.z, `▶ ${np.short}`, team === 'shaolin' ? '#fde047' : '#7dd3fc', 1.0);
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

  // Dual super gauge charging
  if (attackerTeam === 'shaolin') state.superGaugeP1 = clamp(state.superGaugeP1 + (heavy ? 18 : 11), 0, 100);
  else if (attackerTeam === 'enemy') state.superGaugeP2 = clamp(state.superGaugeP2 + (heavy ? 18 : 11), 0, 100);
  if (target.team === 'shaolin') state.superGaugeP1 = clamp(state.superGaugeP1 + 9, 0, 100);
  else if (target.team === 'enemy') state.superGaugeP2 = clamp(state.superGaugeP2 + 9, 0, 100);

  state.hitStop = Math.max(state.hitStop, heavy ? 0.1 : 0.045);
  state.shake = Math.max(state.shake, heavy ? 1.1 : 0.45);
  audio.hit(heavy);
  spawnParticles(target.x, target.y + 1.5, target.z, heavy ? 14 : 8, heavy ? 0xf97316 : 0xfef08a, heavy ? 12 : 7, 0.45);
  if (heavy) spawnShockwave(target.x, target.z, 0xf97316, 4.8);
  const fullLabel = `${label} -${Math.round(amount)}`;
  spawnPopup(target.x, target.y + 3.0, target.z, fullLabel, heavy ? '#fb7185' : '#fde047', heavy ? 1.25 : 1.0);
  if (isHostServer()) {
    p2p.send({ type: 'evt', kind: 'hit', x: target.x, y: target.y + 1.5, z: target.z, heavy, label: fullLabel });
  }

  if (target.hp <= 0) {
    target.ko = true; target.koTimer = 1.6; target.subPending = true;
    target.vy = 11.5; target.vx = kbX * 1.1; target.vz = kbZ * 1.1;
    audio.ko(); state.shake = 1.8; state.crowdExcite = 3.0;
    spawnParticles(target.x, target.y + 1.5, target.z, 18, 0xef4444, 14, 0.7);
    spawnShockwave(target.x, target.z, 0xef4444, 7.5);

    const bench = target.team === 'shaolin' ? state.benchShaolin : state.benchEnemy;
    const koTitle = `🚑 ${target.name} 重傷抬出場！`;
    const koSub = bench.length > 0 ? `板凳替補 2 秒後登場（剩餘 ${bench.length} 人）` : '已無替補！全滅對手即 TKO 完勝！';
    showBanner(koTitle, koSub, 2.0);
    if (isHostServer()) p2p.send({ type: 'evt', kind: 'ko', title: koTitle, sub: koSub });

    if (bench.length > 0) {
      const nextSub = bench.shift();
      setTimeout(() => {
        if (state.running) replacePlayerWithSub(target, nextSub);
      }, 2000);
    } else {
      setTimeout(() => checkTKO(), 900);
    }
  }
}

function checkTKO() {
  if (!state.running) return;
  const sAlive = state.players.filter((p) => p.team === 'shaolin' && !p.ko).length + state.benchShaolin.length;
  const eAlive = state.players.filter((p) => p.team === 'enemy' && !p.ko).length + state.benchEnemy.length;
  if (eAlive === 0) {
    endMatch(true, 'TKO 完勝！對手全部 6 人重傷抬出場，直接棄權！');
  } else if (sAlive === 0) {
    endMatch(false, '少林隊全部 6 人重傷退場！調整陣容再戰！');
  }
}

function triggerSuperArt(actor) {
  if (!actor || actor.ko || state.superCutscene) return;
  const isP1 = actor.team === 'shaolin';
  const gauge = isP1 ? state.superGaugeP1 : state.superGaugeP2;
  if (gauge < 100) return;
  if (isP1) state.superGaugeP1 = 0; else state.superGaugeP2 = 0;

  actor.charging = false; actor.stunTimer = 0; actor.attackTimer = 0; actor.attackType = null;
  audio.superFreeze();
  state.crowdExcite = 3.5;

  const inkBlobs = [];
  for (let i = 0; i < 26; i++) {
    inkBlobs.push({
      angle: (i / 26) * Math.PI * 2 + (Math.random() - 0.5) * 0.2,
      dist: 0.22 + Math.random() * 0.68,
      size: 20 + Math.random() * 58,
      color: i % 2 === 0 ? actor.superColor : actor.superInk,
      speed: 0.8 + Math.random() * 1.6,
    });
  }
  state.superCutscene = { actor, timer: 0, duration: 1.7, inkBlobs };
  if (isHostServer()) {
    p2p.send({ type: 'evt', kind: 'superStart', actorIdx: state.players.indexOf(actor) });
  }
}

function executeSuperAfterCutscene(actor) {
  stadium.setSuperLighting(false);
  audio.superUnleash();
  state.shake = 2.0;
  if (isHostServer()) p2p.send({ type: 'evt', kind: 'superEnd' });

  const b = state.ball;
  const goalX = actor.team === 'shaolin' ? FIELD_X : -FIELD_X;
  const enemies = state.players.filter((p) => p.team !== actor.team && !p.ko);

  if (actor.id === 'sing') {
    b.owner = null;
    b.x = actor.x + Math.cos(actor.facing) * 1.4; b.y = 1.1; b.z = actor.z + Math.sin(actor.facing) * 1.4;
    const dx = goalX - b.x, dz = -b.z * 0.65, len = Math.hypot(dx, dz) || 1;
    b.vx = (dx / len) * 54; b.vy = 4.2; b.vz = (dz / len) * 54;
    b.superFire = 2.6; b.superColor = '#f97316'; b.superOwnerTeam = actor.team;
    actor.facing = Math.atan2(dz, dx); actor.attackType = 'kick'; actor.attackTimer = 0.45;
    spawnShockwave(actor.x, actor.z, 0xf97316, 8);
    spawnParticles(b.x, b.y, b.z, 18, 0xf97316, 18, 0.7);
    spawnPopup(actor.x, 3.8, actor.z, '🔥 大力金剛腿！！', '#fb923c', 1.5);
  } else if (actor.id === 'ironhead') {
    spawnShockwave(actor.x, actor.z, 0xfacc15, 14);
    spawnParticles(actor.x, 1.5, actor.z, 20, 0xfacc15, 18, 0.75);
    for (const foe of enemies) {
      if (Math.hypot(foe.x - actor.x, foe.z - actor.z) < 15) {
        const ang = Math.atan2(foe.z - actor.z, foe.x - actor.x);
        damagePlayer(foe, 52, Math.cos(ang) * 22, 13, Math.sin(ang) * 22, '☄️ 鐵頭震飛！', true, actor.team);
      }
    }
    b.owner = null; b.x = actor.x + Math.sign(goalX) * 1.2; b.y = 1.6; b.z = actor.z;
    const dx = goalX - b.x, dz = -b.z * 0.5, len = Math.hypot(dx, dz) || 1;
    b.vx = (dx / len) * 48; b.vy = 5.5; b.vz = (dz / len) * 48;
    b.superFire = 2.0; b.superColor = '#facc15'; b.superOwnerTeam = actor.team;
    spawnPopup(actor.x, 3.8, actor.z, '☄️ 隕石鐵頭功！！', '#fde047', 1.5);
  } else if (actor.id === 'wheel') {
    state.activeSuperEffect = { type: 'wheel', actor, timer: 3.2 };
    actor.attackType = 'wheel'; actor.attackTimer = 3.2;
    spawnShockwave(actor.x, actor.z, 0xa855f7, 9);
    spawnPopup(actor.x, 3.8, actor.z, '🌀 無敵風火輪！！', '#c084fc', 1.5);
  } else if (actor.id === 'thunder') {
    const target = enemies.find((e) => b.owner === e) || enemies.sort((a, c) => Math.hypot(a.x - actor.x, a.z - actor.z) - Math.hypot(c.x - actor.x, c.z - actor.z))[0];
    if (target) {
      actor.x = clamp(target.x - Math.sign(goalX) * 1.5, -FIELD_X + 1.4, FIELD_X - 1.4);
      actor.z = clamp(target.z, -FIELD_Z + 1.4, FIELD_Z - 1.4);
      actor.facing = Math.atan2(target.z - actor.z, target.x - actor.x);
      state.activeSuperEffect = { type: 'thunder', actor, target, hitsLeft: 6, hitInterval: 0.11, nextHit: 0.02 };
      spawnPopup(actor.x, 3.8, actor.z, '⚡ 電角神拳！！', '#38bdf8', 1.5);
    }
  } else if (actor.id === 'ghost') {
    const target = enemies.find((e) => b.owner === e) || enemies.sort((a, c) => Math.hypot(a.x - b.x, a.z - b.z) - Math.hypot(c.x - b.x, c.z - b.z))[0];
    if (target) {
      actor.x = clamp(target.x - Math.sign(goalX) * 1.2, -FIELD_X + 1.4, FIELD_X - 1.4);
      actor.z = clamp(target.z, -FIELD_Z + 1.4, FIELD_Z - 1.4);
      spawnShockwave(target.x, target.z, 0x10b981, 8);
      spawnParticles(target.x, 1.5, target.z, 18, 0x34d399, 15, 0.6);
      damagePlayer(target, 62, -Math.sign(goalX) * 18, 14, (Math.random() - 0.5) * 14, '🖐 鬼影重摔！', true, actor.team);
    }
    b.owner = actor; b.superFire = 0;
    spawnPopup(actor.x, 3.8, actor.z, '🖐 鬼影擒拿手！！', '#34d399', 1.5);
  } else if (actor.id === 'mui') {
    spawnShockwave(actor.x, actor.z, 0x38bdf8, 13);
    for (const foe of enemies) {
      if (Math.hypot(foe.x - actor.x, foe.z - actor.z) < 16) {
        damagePlayer(foe, 44, (Math.random() - 0.5) * 16, 15, (Math.random() - 0.5) * 16, '☯ 太極捲飛！', true, actor.team);
      }
    }
    b.owner = null; b.x = actor.x + Math.sign(goalX) * 1.3; b.y = 1.2; b.z = actor.z;
    const dx = goalX - b.x, dz = -b.z * 0.7, len = Math.hypot(dx, dz) || 1;
    b.vx = (dx / len) * 50; b.vy = 4.6; b.vz = (dz / len) * 50;
    b.superFire = 2.6; b.superColor = '#38bdf8'; b.superOwnerTeam = actor.team;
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
  const dx = goalX - p.x, dz = ((Math.random() - 0.5) * 4.2) - p.z;
  const dist = Math.hypot(dx, dz) || 1, spd = 34 * p.power * powerMul;
  state.ball.owner = null;
  state.ball.vx = (dx / dist) * spd; state.ball.vy = 5.5 + Math.random() * 2.5; state.ball.vz = (dz / dist) * spd;
  state.ball.powerShot = 1.5;
  state.ball.powerShotTeam = p.team;
  state.ball.powerShotDmg = Math.round(22 * p.power * powerMul);
  state.ball.superColor = p.team === 'shaolin' ? '#f97316' : '#dc2626';
  p.facing = Math.atan2(dz, dx); p.attackType = 'kick'; p.attackTimer = 0.28; p.attackHitDone = true;
  audio.kick();
  spawnParticles(state.ball.x, state.ball.y, state.ball.z, 12, p.team === 'shaolin' ? 0xf59e0b : 0xef4444, 11, 0.38);
  if (p.team === 'shaolin') state.superGaugeP1 = clamp(state.superGaugeP1 + 8, 0, 100);
  else state.superGaugeP2 = clamp(state.superGaugeP2 + 8, 0, 100);
}

function applyPlayerControl(p, dt, mx, mz, isCharging, jp) {
  if (jp['KeyQ']) { switchActivePlayerForTeam(p.team); return; }
  const gauge = p.team === 'shaolin' ? state.superGaugeP1 : state.superGaugeP2;
  if ((jp['Space'] || jp['KeyU']) && gauge >= 100) { triggerSuperArt(p); return; }

  if (isCharging && p.stunTimer <= 0 && p.attackTimer <= 0) {
    p.charging = true; p.vx *= 0.8; p.vz *= 0.8;
    if (p.team === 'shaolin') state.superGaugeP1 = clamp(state.superGaugeP1 + dt * 34, 0, 100);
    else state.superGaugeP2 = clamp(state.superGaugeP2 + dt * 34, 0, 100);
    if (Math.random() < 0.35) spawnParticles(p.x, 0.5, p.z, 2, p.superColor, 6, 0.35);
    if (Math.floor(state.time * 8) !== Math.floor((state.time - dt) * 8)) audio.charge();
    return;
  } else p.charging = false;

  if (p.stunTimer > 0) return;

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
  if (jp['KeyJ']) { if (hasBall) passBall(p); else performAttack(p, 'punch'); }
  if (jp['KeyK']) { if (hasBall) shootBall(p, 1.0); else performAttack(p, 'kick'); }
  if (jp['KeyL']) {
    if (hasBall) { p.vx = Math.cos(p.facing) * p.speed * 1.45; p.vz = Math.sin(p.facing) * p.speed * 1.45; }
    else performAttack(p, 'slide');
  }
}

function getLocalMoveVec() {
  let mx = state.joy.x, mz = state.joy.z;
  if (state.keys['KeyW'] || state.keys['ArrowUp']) mz -= 1;
  if (state.keys['KeyS'] || state.keys['ArrowDown']) mz += 1;
  if (state.keys['KeyA'] || state.keys['ArrowLeft']) mx -= 1;
  if (state.keys['KeyD'] || state.keys['ArrowRight']) mx += 1;
  return { mx, mz };
}

function updateAI(p, dt) {
  if (p.ko || p.stunTimer > 0 || p.attackTimer > 0) return;
  const stg = STAGES[state.stageId], b = state.ball;
  p.aiCooldown -= dt;
  const isEnemy = p.team === 'enemy';
  const spdMul = (state.gameMode === 'solo' && isEnemy) ? stg.aiSpeedMul : 0.94;
  const goalX = isEnemy ? -FIELD_X : FIELD_X;

  if (b.owner === p) {
    const dx = goalX - p.x, dz = (0 - p.z) * 0.5, distGoal = Math.hypot(dx, dz) || 1;
    p.vx = lerp(p.vx, (dx / distGoal) * p.speed * 0.88 * spdMul, 8 * dt);
    p.vz = lerp(p.vz, (dz / distGoal) * p.speed * 0.88 * spdMul, 8 * dt);
    p.facing = Math.atan2(dz, dx);
    if (distGoal < 20 && p.aiCooldown <= 0) { shootBall(p, isEnemy ? 1.05 : 0.95); p.aiCooldown = 1.3; }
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
      p.aiCooldown = 1.1;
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

  const p1Ctrl = getActivePlayerForTeam('shaolin');
  const p2Ctrl = isHostServer() ? getActivePlayerForTeam('enemy') : null;
  const localVec = getLocalMoveVec();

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

    if (p === p1Ctrl) {
      applyPlayerControl(p, dt, localVec.mx, localVec.mz, !!state.keys['KeyI'], state.justPressed);
    } else if (p === p2Ctrl) {
      applyPlayerControl(p, dt, state.remoteInput.mx, state.remoteInput.mz, state.remoteInput.charge, state.remoteInput.justPressed);
    } else {
      updateAI(p, dt);
    }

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
  state.remoteInput.justPressed = {};

  // Ball Physics + Magic Shot Impact Damage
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
          damagePlayer(foe, b.powerShotDmg || 24, Math.cos(ang) * 18, 9.5, Math.sin(ang) * 18, b.powerShotTeam === 'shaolin' ? '🔥 魔球轟飛！' : '💀 魔球重創！', true, b.powerShotTeam);
          b.vx *= 0.82; b.vz *= 0.82; b.powerShot = Math.min(b.powerShot, 0.35);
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
      b.vx = b.owner.vx; b.vz = b.owner.vz; b.vy = 0; b.powerShot = 0;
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
        const list = state.players.filter((m) => m.team === p.team);
        const idx = list.indexOf(p);
        if (idx >= 0) {
          if (p.team === 'shaolin') state.activeIdxP1 = idx;
          else if (isHostServer()) state.activeIdxP2 = idx;
        }
        break;
      }
    }
  }
}

function onGoal(byShaolin) {
  audio.goal(); state.shake = 1.6; state.crowdExcite = 3.5;
  let title, sub;
  if (byShaolin) {
    state.scoreShaolin++; state.superGaugeP1 = clamp(state.superGaugeP1 + 22, 0, 100);
    state.superGaugeP2 = clamp(state.superGaugeP2 + 28, 0, 100);
    title = state.gameMode === 'pvp' ? '⚽ P1 少林隊進球！' : '⚽ GOAL!! 少林隊破網得分！';
    sub = `目前比數 ${state.scoreShaolin} : ${state.scoreEnemy}`;
  } else {
    state.scoreEnemy++; state.superGaugeP1 = clamp(state.superGaugeP1 + 28, 0, 100);
    state.superGaugeP2 = clamp(state.superGaugeP2 + 22, 0, 100);
    title = state.gameMode === 'pvp' ? '⚽ P2 挑戰隊進球！' : `💀 ${STAGES[state.stageId].enemyTeam} 進球！`;
    sub = `目前比數 ${state.scoreShaolin} : ${state.scoreEnemy}`;
  }
  showBanner(title, sub, 1.7);
  if (isHostServer()) p2p.send({ type: 'evt', kind: 'goal', title, sub });
  spawnParticles(state.ball.x, 2.0, state.ball.z, 24, byShaolin ? 0xfacc15 : 0xf43f5e, 16, 0.8);
  state.goalFreeze = 1.4;
  updateHUD();
}

function endMatch(p1Win, msg) {
  if (!state.running) return;
  state.running = false;
  if (isHostServer()) {
    p2p.send({ type: 'evt', kind: 'matchEnd', p2Win: !p1Win, text: msg });
  }
  const localWin = isGuestClient() ? !p1Win : p1Win;
  document.getElementById('modalTitle').textContent = localWin ? '🏆 少林功夫好嘢！勝利！' : '💥 惜敗！調整陣容再戰';
  document.getElementById('modalDesc').textContent = msg;
  buildRosterUI(); updateStageButtons();
  document.getElementById('overlayModal').classList.remove('hidden');
}

// =========================================================================
// 8. 2D FX OVERLAY (HP BARS / P1 & P2 CURSORS / SUPER CUTSCENE)
// =========================================================================
const tmpProj = new THREE.Vector3();
function projectToScreen(x, y, z) {
  tmpProj.set(x, y, z).project(camera);
  if (tmpProj.z > 1) return null;
  return { x: (tmpProj.x * 0.5 + 0.5) * viewW, y: (-tmpProj.y * 0.5 + 0.5) * viewH };
}

function renderFxOverlay() {
  fxCtx.clearRect(0, 0, viewW, viewH);
  const p1Ctrl = getActivePlayerForTeam('shaolin');
  const p2Ctrl = state.gameMode === 'pvp' ? getActivePlayerForTeam('enemy') : null;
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

      const isP1 = p === p1Ctrl;
      const isP2 = p === p2Ctrl;
      if (isP1 || isP2) {
        const bounce = Math.sin(state.time * 10) * 4;
        const my = by - 7 + bounce;
        const col = isP1 ? '#fde047' : '#38bdf8';
        fxCtx.fillStyle = col; fxCtx.strokeStyle = '#000'; fxCtx.lineWidth = 2.5;
        fxCtx.beginPath(); fxCtx.moveTo(pos.x, my); fxCtx.lineTo(pos.x - 10, my - 13); fxCtx.lineTo(pos.x + 10, my - 13); fxCtx.closePath();
        fxCtx.fill(); fxCtx.stroke();
        fxCtx.font = '900 12px sans-serif'; fxCtx.textAlign = 'center';
        fxCtx.strokeStyle = '#000'; fxCtx.lineWidth = 3.5; fxCtx.strokeText(isP1 ? 'P1' : 'P2', pos.x, my - 17);
        fxCtx.fillStyle = col; fxCtx.fillText(isP1 ? 'P1' : 'P2', pos.x, my - 17);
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
// 9. HUD SYNC & MAIN ANIMATION LOOP
// =========================================================================
let hudTick = 0, netTick = 0;
function updateHUD() {
  document.getElementById('scoreShaolin').textContent = state.scoreShaolin;
  document.getElementById('scoreEnemy').textContent = state.scoreEnemy;
  const mins = Math.floor(state.timeLeft / 60), secs = Math.floor(state.timeLeft % 60);
  document.getElementById('timerDisplay').textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  document.getElementById('benchShaolin').textContent = `板凳替補：${state.benchShaolin.length} 人`;
  document.getElementById('benchEnemy').textContent = `板凳替補：${state.benchEnemy.length} 人`;

  const myGauge = isGuestClient() ? state.superGaugeP2 : state.superGaugeP1;
  const pct = Math.floor(myGauge);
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

  const localP = getLocalControlledPlayer();
  if (localP) {
    document.getElementById('activeCharName').textContent = `${isGuestClient() ? 'P2' : 'P1'} ▶ ${localP.short}`;
    document.getElementById('activeSuperName').textContent = localP.superName;
  }

  const hasBall = !!(localP && state.ball && state.ball.owner === localP);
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

  const p1Act = getActivePlayerForTeam('shaolin');
  const p2Act = state.gameMode === 'pvp' ? getActivePlayerForTeam('enemy') : null;
  const renderCards = (team, containerId, isRight, actP) => {
    const list = state.players.filter((p) => p.team === team);
    document.getElementById(containerId).innerHTML = list.map((p) => {
      const hpPct = Math.round((p.hp / p.maxHp) * 100);
      const isAct = p === actP;
      const color = p.ko ? '#52525b' : (team === 'shaolin' ? (isAct ? '#facc15' : '#34d399') : (isAct ? '#38bdf8' : '#f43f5e'));
      return `
        <div class="hp-row ${isRight ? 'right' : ''} ${p.ko ? 'ko' : ''}">
          <span style="color:${isAct ? '#fde047' : '#f4f4f5'}">${p.ko ? '✖' : (isAct ? '▶' : '')}${p.short.slice(0, 3)}</span>
          <div class="hp-track ${isAct ? 'active' : ''}">
            <div class="hp-fill" style="width:${hpPct}%;background:${color};${isRight ? 'margin-left:auto' : ''}"></div>
          </div>
        </div>`;
    }).join('');
  };
  renderCards('shaolin', 'shaolinCards', false, p1Act);
  renderCards('enemy', 'enemyCards', true, p2Act);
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

  for (let i = state.particles.length - 1; i >= 0; i--) {
    const pt = state.particles[i];
    pt.life -= rawDt;
    pt.mesh.position.x += pt.vx * rawDt; pt.mesh.position.y += pt.vy * rawDt; pt.mesh.position.z += pt.vz * rawDt;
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
    if (isGuestClient()) {
      // Guest sends local inputs to Host and animates cutscene timer locally
      const v = getLocalMoveVec();
      p2p.send({ type: 'input', mx: v.mx, mz: v.mz, charge: !!state.keys['KeyI'], jp: state.justPressed });
      if (state.superCutscene) state.superCutscene.timer = Math.min(state.superCutscene.duration, state.superCutscene.timer + rawDt);
    } else {
      // Solo or Host runs authoritative physics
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
          const label = state.gameMode === 'pvp' ? `終場比數 P1 ${state.scoreShaolin} : ${state.scoreEnemy} P2` : `時間到！終場 少林 ${state.scoreShaolin} : ${state.scoreEnemy} ${STAGES[state.stageId].enemyTeam}`;
          endMatch(state.scoreShaolin >= state.scoreEnemy, label);
        } else updatePhysics(rawDt);
      }

      netTick += rawDt;
      if (netTick >= 0.033) {
        netTick = 0;
        sendHostSnapshot();
      }
    }

    hudTick += rawDt;
    if (hudTick >= 0.08) { hudTick = 0; updateHUD(); }
  }
  state.justPressed = {};

  // Sync 3D character rigs
  const localP = getLocalControlledPlayer();
  const isSuper = !!state.superCutscene;
  const myGauge = isGuestClient() ? state.superGaugeP2 : state.superGaugeP1;
  for (const p of state.players) {
    p.rig.updatePose(p, p === localP, isSuper && state.superCutscene.actor === p, state.time, myGauge >= 100);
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
    const mixX = localP ? (localP.x * 0.8 + b.x * 0.2) : b.x;
    const mixZ = localP ? (localP.z * 0.75 + b.z * 0.25) : b.z;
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

// Init background preview + Lobby UI
spawnMatchEntities(state.selectedHeroIds, state.remoteHeroIds, 'solo', 6);
buildRosterUI();
updateStageButtons();
updateHUD();
requestAnimationFrame(animate);
