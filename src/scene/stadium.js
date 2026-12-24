import * as THREE from 'three';

export const FIELD_X = 32;
export const FIELD_Z = 18;
export const GOAL_HALF_W = 5.4;
export const GOAL_H = 4.2;
export const GOAL_DEPTH = 3.2;

function createTurfTexture() {
  const w = 2048, h = 1024;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');

  // Rich mowed grass stripes
  const stripes = 16;
  const sw = w / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#1d7a3e' : '#176632';
    ctx.fillRect(i * sw, 0, sw, h);
  }

  // Subtle grass blade noise for PBR realism
  for (let i = 0; i < 18000; i++) {
    const x = Math.random() * w;
    const y = Math.random() * h;
    ctx.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.06)';
    ctx.fillRect(x, y, 3, 2);
  }

  // Crisp pitch white lines
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.lineWidth = 8;
  const pad = 22;
  ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);

  // Center line & circle
  ctx.beginPath();
  ctx.moveTo(w / 2, pad);
  ctx.lineTo(w / 2, h - pad);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(w / 2, h / 2, 165, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, 12, 0, Math.PI * 2);
  ctx.fill();

  // Penalty boxes & 6-yard boxes
  const boxW = 290, boxH = 540;
  ctx.strokeRect(pad, (h - boxH) / 2, boxW, boxH);
  ctx.strokeRect(w - pad - boxW, (h - boxH) / 2, boxW, boxH);

  const smW = 115, smH = 290;
  ctx.strokeRect(pad, (h - smH) / 2, smW, smH);
  ctx.strokeRect(w - pad - smW, (h - smH) / 2, smW, smH);

  // Penalty arcs
  ctx.beginPath();
  ctx.arc(pad + 205, h / 2, 130, -0.68, 0.68);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(w - pad - 205, h / 2, 130, Math.PI - 0.68, Math.PI + 0.68);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function createBillboardTexture(text, bg, fg) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 96;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 512, 96);
  g.addColorStop(0, bg);
  g.addColorStop(1, '#111827');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 96);
  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 506, 90);
  ctx.font = '900 44px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = fg;
  ctx.fillText(text, 256, 50);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createNetTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 3;
  for (let i = 0; i <= 128; i += 16) {
    ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 128); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(128, i); ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(4, 2);
  return tex;
}

export function buildStadium(scene) {
  const group = new THREE.Group();
  scene.add(group);

  // 1. Lighting Rig (Night Stadium PBR + Rim + Shadows)
  const hemi = new THREE.HemisphereLight(0xdbeafe, 0x064e3b, 0.72);
  scene.add(hemi);

  const mainDir = new THREE.DirectionalLight(0xfff7ed, 1.55);
  mainDir.position.set(16, 36, 22);
  mainDir.castShadow = true;
  mainDir.shadow.mapSize.set(512, 512);
  mainDir.shadow.camera.left = -38;
  mainDir.shadow.camera.right = 38;
  mainDir.shadow.camera.top = 24;
  mainDir.shadow.camera.bottom = -24;
  mainDir.shadow.camera.near = 5;
  mainDir.shadow.camera.far = 90;
  mainDir.shadow.bias = -0.001;
  scene.add(mainDir);

  // SF6-style colorful rim backlights
  const rimLeft = new THREE.DirectionalLight(0xf59e0b, 0.75);
  rimLeft.position.set(-34, 14, -22);
  scene.add(rimLeft);

  const rimRight = new THREE.DirectionalLight(0x38bdf8, 0.75);
  rimRight.position.set(34, 14, -22);
  scene.add(rimRight);

  // Dramatic Super Cutscene Spotlight (normally off)
  const superSpot = new THREE.SpotLight(0xffffff, 0, 45, Math.PI / 5, 0.4, 1);
  superSpot.position.set(0, 14, 10);
  scene.add(superSpot);
  scene.add(superSpot.target);

  // 2. Outer Stadium Apron & Running Track
  const apron = new THREE.Mesh(
    new THREE.PlaneGeometry(108, 72),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.92, metalness: 0.05 })
  );
  apron.rotation.x = -Math.PI / 2;
  apron.position.y = -0.06;
  apron.receiveShadow = true;
  group.add(apron);

  // 3. PBR Turf Pitch
  const turfTex = createTurfTexture();
  const pitch = new THREE.Mesh(
    new THREE.PlaneGeometry(FIELD_X * 2 + 1.5, FIELD_Z * 2 + 1.5),
    new THREE.MeshStandardMaterial({ map: turfTex, roughness: 0.86, metalness: 0.04 })
  );
  pitch.rotation.x = -Math.PI / 2;
  pitch.receiveShadow = true;
  group.add(pitch);

  // 4. 3D Goals with Mesh Nets
  const postMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3, metalness: 0.5 });
  const netTex = createNetTexture();
  const netMat = new THREE.MeshStandardMaterial({
    map: netTex,
    transparent: true,
    opacity: 0.72,
    side: THREE.DoubleSide,
    roughness: 0.8,
  });

  for (const side of [-1, 1]) {
    const goal = new THREE.Group();
    const gx = side * FIELD_X;
    const postGeo = new THREE.CylinderGeometry(0.14, 0.14, GOAL_H, 12);
    const p1 = new THREE.Mesh(postGeo, postMat);
    p1.position.set(gx, GOAL_H / 2, -GOAL_HALF_W);
    p1.castShadow = true;
    const p2 = p1.clone();
    p2.position.z = GOAL_HALF_W;

    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, GOAL_HALF_W * 2 + 0.2, 12), postMat);
    bar.rotation.x = Math.PI / 2;
    bar.position.set(gx, GOAL_H, 0);
    bar.castShadow = true;

    // Back net, top net, side nets
    const backNet = new THREE.Mesh(new THREE.PlaneGeometry(GOAL_HALF_W * 2, GOAL_H), netMat);
    backNet.position.set(gx + side * GOAL_DEPTH, GOAL_H / 2, 0);
    backNet.rotation.y = Math.PI / 2;

    const topNet = new THREE.Mesh(new THREE.PlaneGeometry(GOAL_DEPTH, GOAL_HALF_W * 2), netMat);
    topNet.position.set(gx + side * (GOAL_DEPTH / 2), GOAL_H, 0);
    topNet.rotation.x = Math.PI / 2;

    const sideNet1 = new THREE.Mesh(new THREE.PlaneGeometry(GOAL_DEPTH, GOAL_H), netMat);
    sideNet1.position.set(gx + side * (GOAL_DEPTH / 2), GOAL_H / 2, -GOAL_HALF_W);
    const sideNet2 = sideNet1.clone();
    sideNet2.position.z = GOAL_HALF_W;

    goal.add(p1, p2, bar, backNet, topNet, sideNet1, sideNet2);
    group.add(goal);
  }

  // 5. Movie Easter-Egg 3D LED Billboards
  const boards = [
    { x: -24, text: '少林功夫好嘢', bg: '#b91c1c', fg: '#fef08a' },
    { x: -8,  text: '甜在心饅頭',   bg: '#d97706', fg: '#ffffff' },
    { x: 8,   text: 'SF6 × 少林盃', bg: '#1d4ed8', fg: '#ffffff' },
    { x: 24,  text: '汽車維修員專賣', bg: '#15803d', fg: '#fef08a' },
  ];
  for (const b of boards) {
    const tex = createBillboardTexture(b.text, b.bg, b.fg);
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(15.6, 2.2, 0.35),
      new THREE.MeshStandardMaterial({ map: tex, emissive: 0x222222, emissiveMap: tex, emissiveIntensity: 0.45, roughness: 0.4 })
    );
    mesh.position.set(b.x, 1.1, -FIELD_Z - 1.8);
    group.add(mesh);
  }

  // 6. Double-Tiered Concrete Stands + Canopy Roof
  const standMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9 });
  for (let tier = 0; tier < 5; tier++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(82, 1.8, 2.5), standMat);
    step.position.set(0, 1.0 + tier * 1.9, -FIELD_Z - 4.0 - tier * 2.4);
    step.receiveShadow = true;
    group.add(step);
  }
  const roof = new THREE.Mesh(
    new THREE.BoxGeometry(86, 0.8, 12),
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.6, metalness: 0.3 })
  );
  roof.position.set(0, 14.2, -FIELD_Z - 11.5);
  roof.rotation.x = 0.14;
  group.add(roof);

  // 7. InstancedMesh 3D Cheering Crowd (lightweight ~110 spectators)
  const crowdGeo = new THREE.CapsuleGeometry(0.34, 0.58, 3, 6);
  const crowdMat = new THREE.MeshStandardMaterial({ roughness: 0.75 });
  const crowdData = [];
  const palette = [0xf59e0b, 0xef4444, 0x38bdf8, 0x22c55e, 0xeab308, 0xf472b6, 0xe2e8f0, 0xa855f7];
  for (let row = 0; row < 4; row++) {
    for (let x = -36; x <= 36; x += 2.6) {
      crowdData.push({
        x: x + (Math.random() - 0.5) * 0.5,
        baseY: 2.3 + row * 1.9,
        z: -FIELD_Z - 4.0 - row * 2.4,
        phase: Math.random() * Math.PI * 2,
        color: new THREE.Color(palette[Math.floor(Math.random() * palette.length)]),
      });
    }
  }
  const crowdMesh = new THREE.InstancedMesh(crowdGeo, crowdMat, crowdData.length);
  const dummy = new THREE.Object3D();
  crowdData.forEach((c, i) => {
    dummy.position.set(c.x, c.baseY, c.z);
    dummy.updateMatrix();
    crowdMesh.setMatrixAt(i, dummy.matrix);
    crowdMesh.setColorAt(i, c.color);
  });
  crowdMesh.instanceMatrix.needsUpdate = true;
  if (crowdMesh.instanceColor) crowdMesh.instanceColor.needsUpdate = true;
  group.add(crowdMesh);

  // 8. 4 Floodlight Towers + Volumetric Light Cones
  const towerPositions = [
    [-36, -FIELD_Z - 8],
    [36, -FIELD_Z - 8],
    [-36, FIELD_Z + 8],
    [36, FIELD_Z + 8],
  ];
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.6, roughness: 0.4 });
  const lampMat = new THREE.MeshBasicMaterial({ color: 0xfef9c3 });
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xfef9c3,
    transparent: true,
    opacity: 0.065,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  for (const [tx, tz] of towerPositions) {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.42, 23, 8), poleMat);
    pole.position.set(tx, 11.5, tz);
    group.add(pole);

    const head = new THREE.Mesh(new THREE.BoxGeometry(4.2, 1.5, 0.8), lampMat);
    head.position.set(tx, 23, tz);
    head.lookAt(0, 0, 0);
    group.add(head);

    if (tz < 0) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(13, 30, 12, 1, true), beamMat);
      cone.position.set(tx * 0.65, 11, tz * 0.45);
      cone.rotation.z = tx > 0 ? 0.42 : -0.42;
      cone.rotation.x = 0.45;
      group.add(cone);
    }
  }

  let crowdFrame = 0;
  return {
    lights: { hemi, mainDir, rimLeft, rimRight, superSpot },
    updateCrowd(time, excited) {
      crowdFrame++;
      if (crowdFrame % 3 !== 0) return;
      const amp = excited > 0 ? 0.55 : 0.12;
      const spd = excited > 0 ? 14 : 4.5;
      for (let i = 0; i < crowdData.length; i++) {
        const c = crowdData[i];
        dummy.position.set(c.x, c.baseY + Math.abs(Math.sin(time * spd + c.phase)) * amp, c.z);
        dummy.updateMatrix();
        crowdMesh.setMatrixAt(i, dummy.matrix);
      }
      crowdMesh.instanceMatrix.needsUpdate = true;
    },
    setSuperLighting(active, targetPos = null, colorHex = '#f59e0b') {
      if (active && targetPos) {
        hemi.intensity = 0.14;
        mainDir.intensity = 0.2;
        superSpot.intensity = 85;
        superSpot.color.set(colorHex);
        superSpot.position.set(targetPos.x, targetPos.y + 11, targetPos.z + 6);
        superSpot.target.position.copy(targetPos);
      } else {
        hemi.intensity = 0.72;
        mainDir.intensity = 1.55;
        superSpot.intensity = 0;
      }
    },
  };
}
