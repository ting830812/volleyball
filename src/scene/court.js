import * as THREE from 'three';

function createHardwoodTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  // Warm maple court base
  ctx.fillStyle = '#c88c52';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle wood planks
  const rows = 32;
  const rowH = canvas.height / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    let x = (r % 3) * -60;
    while (x < canvas.width) {
      const w = 130 + ((r * 37 + x * 13) % 90);
      const shade = ((r * 19 + Math.floor(x / 40) * 11) % 24) - 12;
      const cr = Math.min(255, Math.max(0, 206 + shade));
      const cg = Math.min(255, Math.max(0, 145 + Math.floor(shade * 0.8)));
      const cb = Math.min(255, Math.max(0, 86 + Math.floor(shade * 0.6)));
      ctx.fillStyle = `rgb(${cr},${cg},${cb})`;
      ctx.fillRect(x, y, w - 1, rowH - 1);

      // Subtle wood grain lines
      ctx.strokeStyle = 'rgba(110, 65, 28, 0.08)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y + rowH * 0.5);
      ctx.lineTo(x + w, y + rowH * 0.5);
      ctx.stroke();

      x += w;
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createNetMeshTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 128);

  ctx.strokeStyle = 'rgba(235, 240, 248, 0.72)';
  ctx.lineWidth = 2.2;
  const step = 16;
  for (let x = 0; x <= 256; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 128);
    ctx.stroke();
  }
  for (let y = 0; y <= 128; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9.2, 1.0);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createAntennaTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  const stripes = 10;
  const h = canvas.height / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#ef4444' : '#ffffff';
    ctx.fillRect(0, i * h, 16, h);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createZoneLabelPlane(text, subtext, colorHex) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 256, 256);

  // Circle badge
  ctx.beginPath();
  ctx.arc(128, 128, 86, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = colorHex;
  ctx.stroke();

  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.font = '700 72px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 128, 114);

  if (subtext) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.font = '600 28px "Noto Sans TC", system-ui, sans-serif';
    ctx.fillText(subtext, 128, 174);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    opacity: 0.72,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.45, 1.45), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.012;
  return mesh;
}

function createFloorWatermark(text, colorHex) {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, 768, 128);
  ctx.fillStyle = colorHex;
  ctx.font = '800 50px "Noto Sans TC", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 384, 64);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
    opacity: 0.45,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(6.0, 1.0), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.011;
  return mesh;
}

export function createCourt(scene) {
  const courtGroup = new THREE.Group();

  // ===== 1. GYMNASIUM OUTER FLOOR =====
  const gymFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 48),
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.85,
      metalness: 0.05,
    })
  );
  gymFloor.rotation.x = -Math.PI / 2;
  gymFloor.position.y = -0.02;
  gymFloor.receiveShadow = true;
  courtGroup.add(gymFloor);

  // ===== 2. FREE ZONE APRON (25m x 16m) =====
  const freeZone = new THREE.Mesh(
    new THREE.PlaneGeometry(25, 16),
    new THREE.MeshStandardMaterial({
      color: 0x1e5c73,
      roughness: 0.65,
      metalness: 0.05,
    })
  );
  freeZone.rotation.x = -Math.PI / 2;
  freeZone.position.y = -0.005;
  freeZone.receiveShadow = true;
  courtGroup.add(freeZone);

  // ===== 3. OFFICIAL PLAYING COURT (18m x 9m) =====
  const woodTex = createHardwoodTexture();
  const playingCourt = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 9),
    new THREE.MeshStandardMaterial({
      map: woodTex,
      roughness: 0.48,
      metalness: 0.04,
    })
  );
  playingCourt.rotation.x = -Math.PI / 2;
  playingCourt.position.y = 0;
  playingCourt.receiveShadow = true;
  courtGroup.add(playingCourt);

  // Subtle team-side tint strips outside baselines so Left vs Right is instantly clear
  const leftStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(0.35, 9.05),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.55 })
  );
  leftStrip.rotation.x = -Math.PI / 2;
  leftStrip.position.set(-9.35, 0.004, 0);
  courtGroup.add(leftStrip);

  const rightStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(0.35, 9.05),
    new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.55 })
  );
  rightStrip.rotation.x = -Math.PI / 2;
  rightStrip.position.set(9.35, 0.004, 0);
  courtGroup.add(rightStrip);

  // ===== 4. WHITE FIVB COURT LINES (5cm wide) =====
  const lineMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
  const lw = 0.06;

  function addLine(w, d, x, z) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), lineMat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.006, z);
    courtGroup.add(m);
  }

  // Sidelines (18m)
  addLine(18 + lw, lw, 0, -4.5);
  addLine(18 + lw, lw, 0, 4.5);
  // Endlines (9m)
  addLine(lw, 9 + lw, -9, 0);
  addLine(lw, 9 + lw, 9, 0);
  // Center line (under net)
  addLine(lw, 9, 0, 0);
  // Attack lines (3m from center)
  addLine(lw, 9, -3, 0);
  addLine(lw, 9, 3, 0);

  // Dashed extensions for 3m attack lines outside sidelines
  for (const side of [-1, 1]) {
    for (const x of [-3, 3]) {
      for (let i = 0; i < 4; i++) {
        addLine(lw, 0.22, x, side * (4.72 + i * 0.36));
      }
    }
  }

  // ===== 5. ZONE OVERLAYS (TOGGLEABLE) =====
  const zoneOverlayGroup = new THREE.Group();

  // Left team zones (facing +X): Z4 far-left (-Z), Z3 center, Z2 near-right (+Z)
  const leftZones = [
    { label: 'Z4', sub: '前左/遠側', x: -1.5, z: -3.0 },
    { label: 'Z3', sub: '網中', x: -1.5, z: 0.0 },
    { label: 'Z2', sub: '前右/近側', x: -1.5, z: 3.0 },
    { label: 'Z5', sub: '後左/遠側', x: -6.2, z: -3.0 },
    { label: 'Z6', sub: '後中', x: -6.2, z: 0.0 },
    { label: 'Z1', sub: '後右/近側', x: -6.2, z: 3.0 },
  ];
  for (const z of leftZones) {
    const p = createZoneLabelPlane(z.label, z.sub, 'rgba(56, 189, 248, 0.85)');
    p.position.set(z.x, 0.012, z.z);
    zoneOverlayGroup.add(p);
  }

  // Right team zones (facing -X): Z2 far-right (-Z), Z3 center, Z4 near-left (+Z)
  const rightZones = [
    { label: 'Z2', sub: '前右/遠側', x: 1.5, z: -3.0 },
    { label: 'Z3', sub: '網中', x: 1.5, z: 0.0 },
    { label: 'Z4', sub: '前左/近側', x: 1.5, z: 3.0 },
    { label: 'Z1', sub: '後右/發球', x: 6.2, z: -3.0 },
    { label: 'Z6', sub: '後中', x: 6.2, z: 0.0 },
    { label: 'Z5', sub: '後左/近側', x: 6.2, z: 3.0 },
  ];
  for (const z of rightZones) {
    const p = createZoneLabelPlane(z.label, z.sub, 'rgba(249, 115, 22, 0.85)');
    p.position.set(z.x, 0.012, z.z);
    zoneOverlayGroup.add(p);
  }

  // Team side & foreground/far watermarks outside court
  const leftLabel = createFloorWatermark('左隊 LEFT', 'rgba(56, 189, 248, 0.85)');
  leftLabel.position.set(-4.5, 0.012, 5.55);
  zoneOverlayGroup.add(leftLabel);

  const rightLabel = createFloorWatermark('右隊 RIGHT', 'rgba(249, 115, 22, 0.85)');
  rightLabel.position.set(4.5, 0.012, 5.55);
  zoneOverlayGroup.add(rightLabel);

  const farLabel = createFloorWatermark('▲ 遠側 FAR SIDE', 'rgba(226, 232, 240, 0.55)');
  farLabel.position.set(0, 0.012, -5.55);
  zoneOverlayGroup.add(farLabel);

  const nearLabel = createFloorWatermark('▼ 前景近側 NEAR SIDE', 'rgba(226, 232, 240, 0.55)');
  nearLabel.position.set(0, 0.012, 6.45);
  zoneOverlayGroup.add(nearLabel);

  courtGroup.add(zoneOverlayGroup);

  // ===== 6. VOLLEYBALL NET & POSTS =====
  const netHeight = 2.40;
  const netBottom = 1.40;
  const netGroup = new THREE.Group();

  // Net mesh
  const netTex = createNetMeshTexture();
  const netMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(9.4, netHeight - netBottom),
    new THREE.MeshStandardMaterial({
      map: netTex,
      transparent: true,
      alphaTest: 0.08,
      side: THREE.DoubleSide,
      roughness: 0.9,
    })
  );
  netMesh.rotation.y = Math.PI / 2;
  netMesh.position.set(0, (netHeight + netBottom) / 2, 0);
  netGroup.add(netMesh);

  // White top tape (7cm) & bottom tape (5cm)
  const tapeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 });
  const topTape = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.075, 9.5), tapeMat);
  topTape.position.set(0, netHeight - 0.035, 0);
  topTape.castShadow = true;
  netGroup.add(topTape);

  const bottomTape = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.05, 9.5), tapeMat);
  bottomTape.position.set(0, netBottom + 0.025, 0);
  netGroup.add(bottomTape);

  // Side white bands at z = ±4.5
  for (const side of [-1, 1]) {
    const sideBand = new THREE.Mesh(new THREE.BoxGeometry(0.03, netHeight - netBottom, 0.055), tapeMat);
    sideBand.position.set(0, (netHeight + netBottom) / 2, side * 4.5);
    netGroup.add(sideBand);
  }

  // Antennae (red/white striped, 1.8m total extending 0.8m above net)
  const antTex = createAntennaTexture();
  const antMat = new THREE.MeshStandardMaterial({ map: antTex, roughness: 0.4 });
  for (const side of [-1, 1]) {
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.8, 12), antMat);
    antenna.position.set(0, netHeight - 0.1, side * 4.5);
    netGroup.add(antenna);
  }

  // Padded Steel Posts at z = ±5.15
  const postSteelMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.65, roughness: 0.3 });
  const padMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.7 });
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 2.58, 16), postSteelMat);
    post.position.set(0, 1.29, side * 5.15);
    post.castShadow = true;
    netGroup.add(post);

    const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 1.9, 16), padMat);
    pad.position.set(0, 0.96, side * 5.15);
    pad.castShadow = true;
    netGroup.add(pad);
  }

  // Referee stand on far side
  const refStandMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.4, roughness: 0.6 });
  const refPlatform = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.06, 0.65), refStandMat);
  refPlatform.position.set(0, 1.25, -5.65);
  netGroup.add(refPlatform);
  for (const dx of [-0.32, 0.32]) {
    for (const dz of [-0.28, 0.28]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.25, 8), refStandMat);
      leg.position.set(dx, 0.625, -5.65 + dz);
      netGroup.add(leg);
    }
  }

  courtGroup.add(netGroup);

  // ===== 7. STADIUM LIGHTING & ATMOSPHERE =====
  const ambientLight = new THREE.AmbientLight(0xdbeafe, 0.75);
  scene.add(ambientLight);

  const hemiLight = new THREE.HemisphereLight(0xf8fafc, 0x334155, 0.55);
  hemiLight.position.set(0, 18, 0);
  scene.add(hemiLight);

  const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.25);
  keyLight.position.set(6, 16, 10);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.width = 2048;
  keyLight.shadow.mapSize.height = 2048;
  keyLight.shadow.camera.near = 2;
  keyLight.shadow.camera.far = 42;
  keyLight.shadow.camera.left = -14;
  keyLight.shadow.camera.right = 14;
  keyLight.shadow.camera.top = 10;
  keyLight.shadow.camera.bottom = -10;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);

  const fillLight = new THREE.DirectionalLight(0xbae6fd, 0.45);
  fillLight.position.set(-10, 12, -8);
  scene.add(fillLight);

  scene.add(courtGroup);

  return {
    courtGroup,
    zoneOverlayGroup,
    setZonesVisible(visible) {
      zoneOverlayGroup.visible = visible;
    },
  };
}
