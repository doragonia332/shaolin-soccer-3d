import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const gltfLoader = new GLTFLoader();
const customHeadCache = new Map(); // heroId -> Object3D prototype

function createFaceTexture(def, isEvil) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const ctx = c.getContext('2d');

  // Skin base with subtle warm cheek/nose shading
  ctx.fillStyle = def.skin || '#f1c29b';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle cheekbone & jaw shading
  const g = ctx.createRadialGradient(256, 260, 40, 256, 260, 220);
  g.addColorStop(0, 'rgba(255, 220, 195, 0.25)');
  g.addColorStop(0.7, 'rgba(180, 110, 75, 0.08)');
  g.addColorStop(1, 'rgba(90, 45, 25, 0.28)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);

  // Eyes (front center on sphere UV: x=256 is +X/+Z depending on rotation; we map front to x=256)
  const eyeY = 235;
  for (const dir of [-1, 1]) {
    const ex = 256 + dir * 48;
    // Eye socket shadow
    ctx.fillStyle = 'rgba(70, 35, 20, 0.24)';
    ctx.beginPath(); ctx.ellipse(ex, eyeY, 26, 15, 0, 0, Math.PI * 2); ctx.fill();
    // Sclera
    ctx.fillStyle = isEvil ? '#18181b' : '#ffffff';
    ctx.beginPath(); ctx.ellipse(ex, eyeY, 20, 11, 0, 0, Math.PI * 2); ctx.fill();
    // Iris
    ctx.fillStyle = isEvil ? '#ef4444' : '#1f1610';
    ctx.beginPath(); ctx.arc(ex, eyeY, 9.5, 0, Math.PI * 2); ctx.fill();
    // Specular highlight
    ctx.fillStyle = '#ffffff';
    ctx.beginPath(); ctx.arc(ex - 3, eyeY - 3, 3.2, 0, Math.PI * 2); ctx.fill();
    // Fierce kung-fu eyebrow
    ctx.strokeStyle = '#18181b';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ex - dir * 24, eyeY - 26);
    ctx.lineTo(ex + dir * 22, eyeY - 15);
    ctx.stroke();
  }

  // Nose bridge & shadow
  ctx.strokeStyle = 'rgba(110, 60, 35, 0.5)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(256, 238);
  ctx.lineTo(252, 286);
  ctx.lineTo(264, 288);
  ctx.stroke();

  // Determined mouth
  ctx.strokeStyle = '#5c241c';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(222, 326);
  ctx.quadraticCurveTo(256, 316, 290, 326);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createJerseyTexture(def) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = def.jersey;
  ctx.fillRect(0, 0, 512, 512);

  // Athletic shoulder stripes & Shaolin V-collar trim
  ctx.fillStyle = def.trim || '#ffffff';
  ctx.fillRect(0, 0, 512, 42);
  ctx.fillRect(0, 460, 512, 52);

  // Subtle fabric weave
  ctx.fillStyle = 'rgba(0,0,0,0.08)';
  for (let y = 0; y < 512; y += 16) ctx.fillRect(0, y, 512, 3);

  // Chest & Back Number
  ctx.font = '900 130px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.strokeStyle = '#09090b';
  ctx.lineWidth = 14;
  ctx.strokeText(def.num || '10', 256, 250);
  ctx.fillStyle = def.trim || '#ffffff';
  ctx.fillText(def.num || '10', 256, 250);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildStylizedHead(def, isEvil) {
  const headGroup = new THREE.Group();
  const faceTex = createFaceTexture(def, isEvil);
  const headMat = new THREE.MeshStandardMaterial({
    map: faceTex,
    roughness: 0.55,
    metalness: 0.05,
  });

  // Sculpted slightly elongated cranium
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.42, 24, 24), headMat);
  skull.scale.set(0.92, 1.06, 0.96);
  skull.rotation.y = -Math.PI / 2; // Align UV center (x=256) toward +Z forward
  skull.castShadow = true;
  headGroup.add(skull);

  // Ears
  const skinMat = new THREE.MeshStandardMaterial({ color: def.skin, roughness: 0.6 });
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 10), skinMat);
    ear.position.set(s * 0.38, -0.02, -0.02);
    ear.scale.set(0.5, 1.1, 0.7);
    headGroup.add(ear);
  }

  // Hair / Accessories
  const hairMat = new THREE.MeshStandardMaterial({ color: def.hair || '#18181b', roughness: 0.65 });
  if (def.hairStyle === 'spiky' || def.hairStyle === 'electric') {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.43, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), hairMat);
    cap.position.y = 0.05;
    headGroup.add(cap);
    for (let i = 0; i < 7; i++) {
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.38, 6), hairMat);
      const a = (i / 7) * Math.PI * 2;
      spike.position.set(Math.cos(a) * 0.22, 0.42 + (i % 2) * 0.06, Math.sin(a) * 0.22);
      spike.rotation.z = -Math.cos(a) * 0.45;
      spike.rotation.x = Math.sin(a) * 0.45;
      headGroup.add(spike);
    }
  } else if (def.hairStyle === 'ironhead') {
    // Golden gleaming Shaolin Iron Head
    const shineMat = new THREE.MeshStandardMaterial({ color: 0xfde047, roughness: 0.15, metalness: 0.75 });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.425, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.48), shineMat);
    dome.position.y = 0.03;
    headGroup.add(dome);
  } else if (def.hairStyle === 'headband') {
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.43, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.5), hairMat);
    hair.position.y = 0.05;
    headGroup.add(hair);
    const band = new THREE.Mesh(
      new THREE.TorusGeometry(0.4, 0.065, 8, 24),
      new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.5 })
    );
    band.rotation.x = Math.PI / 2;
    band.position.y = 0.16;
    headGroup.add(band);
  } else if (def.hairStyle === 'buns') {
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.43, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.54), hairMat);
    hair.position.y = 0.04;
    headGroup.add(hair);
    for (const s of [-1, 1]) {
      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 12), hairMat);
      bun.position.set(s * 0.4, 0.28, -0.06);
      headGroup.add(bun);
    }
  } else if (def.hairStyle === 'shades') {
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.43, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.48), hairMat);
    hair.position.y = 0.06;
    headGroup.add(hair);
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x09090b, roughness: 0.12, metalness: 0.9 });
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.16, 0.14), glassMat);
    visor.position.set(0, 0.06, 0.36);
    headGroup.add(visor);
  } else if (def.hairStyle === 'cap') {
    const capMat = new THREE.MeshStandardMaterial({ color: 0x365314, roughness: 0.7 });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.44, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), capMat);
    dome.position.y = 0.08;
    const brim = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.05, 0.34), capMat);
    brim.position.set(0, 0.14, 0.38);
    headGroup.add(dome, brim);
  }

  return headGroup;
}

function normalizeImportedHead(rawScene) {
  const wrapper = new THREE.Group();
  const clone = rawScene.clone(true);
  const box = new THREE.Box3().setFromObject(clone);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const maxDim = Math.max(size.x, size.y, size.z) || 1;
  const targetHeight = 0.92; // Standard character head size in world meters
  const scale = targetHeight / maxDim;

  clone.scale.setScalar(scale);
  clone.position.set(-center.x * scale, -center.y * scale + 0.04, -center.z * scale);
  clone.traverse((obj) => {
    if (obj.isMesh) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  wrapper.add(clone);
  return wrapper;
}

export async function preloadCustomHeadFromURL(heroId, url) {
  return new Promise((resolve) => {
    gltfLoader.load(
      url,
      (gltf) => {
        customHeadCache.set(heroId, gltf.scene);
        resolve(true);
      },
      undefined,
      () => resolve(false)
    );
  });
}

export function hasCustomHead(heroId) {
  return customHeadCache.has(heroId);
}

export function createCharacterRig(def, team, isEvilStage = false) {
  const root = new THREE.Group();

  // 1. Hips & Muscular Torso
  const hips = new THREE.Group();
  hips.position.y = 1.15;
  root.add(hips);

  const jerseyTex = createJerseyTexture(def);
  const jerseyMat = new THREE.MeshStandardMaterial({ map: jerseyTex, roughness: 0.55, metalness: 0.08 });
  const shortsMat = new THREE.MeshStandardMaterial({ color: def.shorts, roughness: 0.7 });
  const skinMat = new THREE.MeshStandardMaterial({ color: def.skin, roughness: 0.55 });
  const trimMat = new THREE.MeshStandardMaterial({ color: def.trim || '#ffffff', roughness: 0.4, metalness: 0.2 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.45 });
  const sockMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.7 });

  // Broad-shouldered V-taper torso
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.33, 0.95, 14), jerseyMat);
  torso.position.y = 0.5;
  torso.scale.set(1.12, 1.0, 0.74);
  torso.castShadow = true;
  hips.add(torso);

  // Pelvis / Shorts block
  const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.34, 0.46), shortsMat);
  pelvis.position.y = -0.06;
  pelvis.castShadow = true;
  hips.add(pelvis);

  // Neck + Head Mount (supports hot-swapping Inverse Rendering .glb heads!)
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.22, 10), skinMat);
  neck.position.y = 1.05;
  hips.add(neck);

  const headMount = new THREE.Group();
  headMount.position.y = 1.44;
  hips.add(headMount);

  const defaultHead = buildStylizedHead(def, team === 'enemy' && isEvilStage);
  headMount.add(defaultHead);

  let customHeadObj = null;
  function applyCustomHeadIfAvailable() {
    const cached = customHeadCache.get(def.id);
    if (!cached) return;
    if (customHeadObj) headMount.remove(customHeadObj);
    defaultHead.visible = false;
    customHeadObj = normalizeImportedHead(cached);
    headMount.add(customHeadObj);
  }
  applyCustomHeadIfAvailable();

  // Auto-probe ./heads/<id>.glb if not already cached
  if (team === 'shaolin' && !customHeadCache.has(def.id)) {
    preloadCustomHeadFromURL(def.id, `./heads/${def.id}.glb`).then((ok) => {
      if (ok) applyCustomHeadIfAvailable();
    });
  }

  // 2. Articulated Arms (Upper + Forearm + Wristband + Fist)
  function buildArm(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.62, 0.86, 0);
    const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.22, 6, 10), jerseyMat);
    sleeve.position.y = -0.14;
    sleeve.castShadow = true;
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.48, 6, 10), skinMat);
    arm.position.y = -0.46;
    arm.castShadow = true;
    const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.12, 10), trimMat);
    wrist.position.y = -0.68;
    const fist = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 10), skinMat);
    fist.position.y = -0.8;
    pivot.add(sleeve, arm, wrist, fist);
    hips.add(pivot);
    return pivot;
  }
  const leftArm = buildArm(-1);
  const rightArm = buildArm(1);

  // 3. Articulated Legs (Thigh + Sock + Cleat)
  function buildLeg(side) {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.22, -0.12, 0);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.34, 6, 10), shortsMat);
    thigh.position.y = -0.25;
    thigh.castShadow = true;
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.42, 6, 10), sockMat);
    shin.position.y = -0.68;
    shin.castShadow = true;
    const cleat = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.16, 0.44), shoeMat);
    cleat.position.set(0, -0.96, 0.1);
    cleat.castShadow = true;
    pivot.add(thigh, shin, cleat);
    hips.add(pivot);
    return pivot;
  }
  const leftLeg = buildLeg(-1);
  const rightLeg = buildLeg(1);

  // 4. Active P1 Foot Ring + 3D Facing Arrow (hidden unless active)
  const indicator = new THREE.Group();
  indicator.position.y = 0.06;
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide, transparent: true, opacity: 0.92 });
  const ringOuter = new THREE.Mesh(new THREE.RingGeometry(0.95, 1.25, 32), ringMat);
  ringOuter.rotation.x = -Math.PI / 2;
  const arrow = new THREE.Mesh(
    new THREE.ConeGeometry(0.36, 0.78, 3),
    new THREE.MeshBasicMaterial({ color: 0xfde047 })
  );
  arrow.rotation.x = Math.PI / 2;
  arrow.position.set(0, 0.04, 1.75);
  indicator.add(ringOuter, arrow);
  indicator.visible = false;
  root.add(indicator);

  // 5. Spinning Vortex for 無敵風火輪 + Aura Light
  const vortex = new THREE.Mesh(
    new THREE.TorusKnotGeometry(1.05, 0.22, 48, 8),
    new THREE.MeshBasicMaterial({ color: 0xc084fc, wireframe: true, transparent: true, opacity: 0.85 })
  );
  vortex.position.y = 1.45;
  vortex.visible = false;
  root.add(vortex);

  const auraLight = new THREE.PointLight(def.superColor || 0xf59e0b, 0, 9);
  auraLight.position.y = 1.6;
  root.add(auraLight);

  return {
    root,
    hips,
    headMount,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    indicator,
    ringMat,
    vortex,
    auraLight,
    jerseyMat,
    applyCustomHeadIfAvailable,
    updatePose(p, isActive, isSuperActor, time, superReady) {
      root.visible = !(p.ko && p.koTimer <= 0);
      if (!root.visible) return;

      root.position.set(p.x, p.y, p.z);
      // In Three.js local +Z is forward; facing=0 means +X, facing=PI/2 means +Z
      root.rotation.y = Math.atan2(Math.cos(p.facing), Math.sin(p.facing));

      indicator.visible = isActive && !p.ko && !isSuperActor;
      if (indicator.visible) {
        const pulse = 1 + Math.sin(time * 9) * 0.1;
        indicator.scale.set(pulse, 1, pulse);
        ringMat.color.set(superReady ? 0xfacc15 : 0x38bdf8);
      }

      vortex.visible = p.attackType === 'wheel';
      if (vortex.visible) {
        vortex.rotation.x = time * 16;
        vortex.rotation.y = time * 12;
      }

      auraLight.intensity = isSuperActor ? 16 : (p.charging ? 8 : (p.attackType === 'wheel' ? 12 : 0));
      jerseyMat.emissive.set(p.flashTimer > 0 ? 0xffffff : 0x000000);
      jerseyMat.emissiveIntensity = p.flashTimer > 0 ? 0.9 : 0;

      // Reset default limb rotations
      hips.position.y = 1.15;
      hips.rotation.set(0, 0, 0);
      leftArm.rotation.set(0, 0, 0.15);
      rightArm.rotation.set(0, 0, -0.15);
      leftLeg.rotation.set(0, 0, 0);
      rightLeg.rotation.set(0, 0, 0);

      const spd = Math.hypot(p.vx, p.vz);
      const run = Math.sin(p.animPhase);

      if (isSuperActor) {
        hips.position.y = 1.3;
        hips.rotation.x = -0.18;
        leftArm.rotation.x = -1.6;
        rightArm.rotation.x = -2.2;
        if (p.id === 'sing' || p.id === 'mui') rightLeg.rotation.x = -1.35;
      } else if (p.ko) {
        hips.position.y = 0.45;
        hips.rotation.x = -1.35;
        leftArm.rotation.x = -2.4;
        rightArm.rotation.x = -2.4;
      } else if (p.stunTimer > 0) {
        hips.rotation.x = -0.55;
        leftArm.rotation.x = -1.8;
        rightArm.rotation.x = -1.8;
      } else if (p.attackType === 'punch') {
        hips.rotation.y = 0.45;
        rightArm.rotation.x = -1.65;
        leftArm.rotation.x = 0.5;
      } else if (p.attackType === 'kick') {
        hips.rotation.x = -0.4;
        rightLeg.rotation.x = -1.55;
        leftLeg.rotation.x = 0.5;
        leftArm.rotation.x = -1.0;
        rightArm.rotation.x = -1.0;
      } else if (p.attackType === 'slide') {
        hips.position.y = 0.48;
        hips.rotation.x = -1.1;
        rightLeg.rotation.x = -0.4;
      } else if (p.charging) {
        hips.position.y = 1.02;
        leftArm.rotation.set(-0.6, 0, 0.75);
        rightArm.rotation.set(-0.6, 0, -0.75);
      } else if (spd > 1.0) {
        hips.position.y = 1.15 + Math.abs(run) * 0.1;
        hips.rotation.x = 0.14;
        leftLeg.rotation.x = run * 0.85;
        rightLeg.rotation.x = -run * 0.85;
        leftArm.rotation.x = -run * 0.75;
        rightArm.rotation.x = run * 0.75;
      }
    },
  };
}
