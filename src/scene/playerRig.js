import * as THREE from 'three';
import { TEAM_INFO } from '../data/players.js';
import { getPlayerColor } from '../ui/nameHighlighter.js';

function createPlayerLabelSprite(name, zone, teamAccent, nameColor = '#f8fafc') {
  const canvas = document.createElement('canvas');
  canvas.width = 280;
  canvas.height = 84;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Rounded pill background
  const r = 24;
  const x = 14, y = 14, w = 252, h = 56;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = teamAccent;
  ctx.stroke();

  // Zone badge circle on left
  ctx.beginPath();
  ctx.arc(46, 42, 18, 0, Math.PI * 2);
  ctx.fillStyle = teamAccent;
  ctx.fill();
  ctx.fillStyle = '#0f172a';
  ctx.font = '800 22px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(zone), 46, 43);

  // Player name (bold + distinct player color, auto-scaled for longer labels)
  const fontSize = name.length >= 6 ? 22 : name.length >= 4 ? 25 : 29;
  ctx.fillStyle = nameColor;
  ctx.font = `800 ${fontSize}px "Noto Sans TC", system-ui, sans-serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, 76, 43);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(1.55, 0.46, 1);
  sprite.renderOrder = 10;
  return sprite;
}

export class PlayerRig {
  constructor(playerData) {
    this.data = playerData;
    this.teamInfo = TEAM_INFO[playerData.team];
    this.scale = playerData.height / 1.78;

    this.root = new THREE.Group();
    this.root.userData.playerId = playerData.id;

    // Ground highlight ring (stays on floor even when jumping)
    const ringGeo = new THREE.RingGeometry(0.32, 0.42, 32);
    this.ringMat = new THREE.MeshBasicMaterial({
      color: this.teamInfo.ringHex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.55,
    });
    this.floorRing = new THREE.Mesh(ringGeo, this.ringMat);
    this.floorRing.rotation.x = -Math.PI / 2;
    this.floorRing.position.y = 0.015;
    this.root.add(this.floorRing);

    // Subtle shadow disc on floor
    this.shadowDisc = new THREE.Mesh(
      new THREE.CircleGeometry(0.34, 24),
      new THREE.MeshBasicMaterial({
        color: 0x000000,
        transparent: true,
        opacity: 0.32,
        depthWrite: false,
      })
    );
    this.shadowDisc.rotation.x = -Math.PI / 2;
    this.shadowDisc.position.y = 0.012;
    this.root.add(this.shadowDisc);

    // Body root (moves vertically with jump height & rotates yaw)
    this.bodyRoot = new THREE.Group();
    this.bodyRoot.scale.setScalar(this.scale);
    this.root.add(this.bodyRoot);

    const skinMat = new THREE.MeshStandardMaterial({ color: playerData.skinColor, roughness: 0.65 });
    const shirtMat = new THREE.MeshStandardMaterial({ color: playerData.shirtColor, roughness: 0.6 });
    const shortsMat = new THREE.MeshStandardMaterial({ color: playerData.shortsColor, roughness: 0.7 });
    const shoeMat = new THREE.MeshStandardMaterial({ color: playerData.shoeColor, roughness: 0.5 });
    const socksMat = new THREE.MeshStandardMaterial({ color: playerData.socksColor, roughness: 0.7 });
    const hairMat = new THREE.MeshStandardMaterial({ color: playerData.hairColor, roughness: 0.8 });
    const sleeveMat = new THREE.MeshStandardMaterial({ color: 0x14171c, roughness: 0.75 });

    // Pelvis / Hips pivot (at y = 0.94m)
    this.hips = new THREE.Group();
    this.hips.position.y = 0.94;
    this.bodyRoot.add(this.hips);

    const pelvisMesh = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.16, 0.20), shortsMat);
    pelvisMesh.castShadow = true;
    this.hips.add(pelvisMesh);

    // Torso pivot
    this.torso = new THREE.Group();
    this.torso.position.y = 0.08;
    this.hips.add(this.torso);

    const chestMesh = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.46, 0.22), shirtMat);
    chestMesh.position.y = 0.23;
    chestMesh.castShadow = true;
    this.torso.add(chestMesh);

    // Optional front/shoulder white accent pattern
    if (playerData.shirtAccent) {
      const accent = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.10, 0.226),
        new THREE.MeshStandardMaterial({ color: playerData.shirtAccent, roughness: 0.5 })
      );
      accent.position.set(0.04, 0.30, 0);
      this.torso.add(accent);
    }

    // Team collar band for quick recognition
    const collar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.085, 0.095, 0.04, 14),
      new THREE.MeshStandardMaterial({ color: this.teamInfo.accentHex, roughness: 0.4 })
    );
    collar.position.y = 0.47;
    this.torso.add(collar);

    // Head pivot (for looking at the ball and hiding during 1st-person POV)
    this.headGroup = new THREE.Group();
    this.headGroup.position.set(0, 0.52, 0);
    this.torso.add(this.headGroup);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.08, 12), skinMat);
    neck.position.y = 0.02;
    this.headGroup.add(neck);

    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.115, 18, 16), skinMat);
    headMesh.position.y = 0.135;
    headMesh.castShadow = true;
    this.headGroup.add(headMesh);

    // Hair cap
    const hairCap = new THREE.Mesh(
      new THREE.SphereGeometry(0.121, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
      hairMat
    );
    hairCap.position.y = 0.145;
    hairCap.rotation.x = -0.18;
    this.headGroup.add(hairCap);

    // Ponytail for female players
    if (playerData.ponytail) {
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.052, 0.20, 10), hairMat);
      tail.position.set(0, 0.12, -0.15);
      tail.rotation.x = -2.1;
      this.headGroup.add(tail);
    }

    // Eye marker (used for 1st-person camera exact mounting)
    this.eyeAnchor = new THREE.Object3D();
    this.eyeAnchor.position.set(0, 0.15, 0.12);
    this.headGroup.add(this.eyeAnchor);

    // ===== ARMS =====
    const forearmMat = playerData.longSleeve
      ? shirtMat
      : playerData.armSleeves
      ? sleeveMat
      : skinMat;

    const buildArm = (side) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.22, 0.42, 0);
      this.torso.add(shoulder);

      // Short sleeve cap
      const sleeveCap = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.05, 0.16, 10), shirtMat);
      sleeveCap.position.y = -0.08;
      sleeveCap.castShadow = true;
      shoulder.add(sleeveCap);

      // Upper arm
      const upperArm = new THREE.Mesh(
        new THREE.CylinderGeometry(0.044, 0.04, 0.26, 10),
        playerData.longSleeve ? shirtMat : skinMat
      );
      upperArm.position.y = -0.16;
      upperArm.castShadow = true;
      shoulder.add(upperArm);

      // Elbow pivot
      const elbow = new THREE.Group();
      elbow.position.y = -0.28;
      shoulder.add(elbow);

      const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.032, 0.26, 10), forearmMat);
      forearm.position.y = -0.13;
      forearm.castShadow = true;
      elbow.add(forearm);

      const hand = new THREE.Mesh(new THREE.SphereGeometry(0.038, 10, 10), skinMat);
      hand.position.y = -0.27;
      elbow.add(hand);

      return { shoulder, elbow };
    };

    // Facing +Z in Three.js right-handed space:
    //   +X is anatomical LEFT, -X is anatomical RIGHT
    this.leftArm = buildArm(1);
    this.rightArm = buildArm(-1);

    // ===== LEGS =====
    const buildLeg = (side) => {
      const hip = new THREE.Group();
      hip.position.set(side * 0.10, -0.05, 0);
      this.hips.add(hip);

      const thighMat = shortsMat;
      const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.056, 0.42, 10), thighMat);
      thigh.position.y = -0.21;
      thigh.castShadow = true;
      hip.add(thigh);

      const knee = new THREE.Group();
      knee.position.y = -0.42;
      hip.add(knee);

      // Optional knee pads (+X is anatomical LEFT, -X is anatomical RIGHT)
      if ((playerData.kneePadLeft && side === 1) || (playerData.kneePadRight && side === -1)) {
        const pad = new THREE.Mesh(
          new THREE.CylinderGeometry(0.062, 0.058, 0.11, 12),
          new THREE.MeshStandardMaterial({ color: playerData.kneePadLightGray ? 0x94a3b8 : 0x161920, roughness: 0.7 })
        );
        pad.position.y = -0.02;
        knee.add(pad);
      }

      const shinMat = playerData.longPants ? shortsMat : skinMat;
      const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.050, 0.038, 0.36, 10), shinMat);
      shin.position.y = -0.18;
      shin.castShadow = true;
      knee.add(shin);

      if (!playerData.longPants) {
        const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.039, 0.14, 10), socksMat);
        sock.position.y = -0.34;
        knee.add(sock);
      }

      const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.075, 0.21), shoeMat);
      shoe.position.set(0, -0.43, 0.045);
      shoe.castShadow = true;
      knee.add(shoe);

      return { hip, knee };
    };

    this.leftLeg = buildLeg(1);
    this.rightLeg = buildLeg(-1);

    // Clickable invisible hitbox cylinder for easy mouse selection
    const hitMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.36, 1.85, 10),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    hitMesh.position.y = 0.95;
    hitMesh.userData.playerId = playerData.id;
    this.bodyRoot.add(hitMesh);
    this.hitMesh = hitMesh;

    // Floating nametag sprite
    this.labelSprite = createPlayerLabelSprite(
      playerData.name,
      playerData.zone,
      this.teamInfo.accent,
      getPlayerColor(playerData.id)
    );
    this.labelSprite.position.set(0, 2.22, 0);
    this.root.add(this.labelSprite);

    // State tracking for smooth motion
    this.currentYaw = playerData.team === 'left' ? Math.PI / 2 : -Math.PI / 2;
    this.prevPos = new THREE.Vector3();
    this.initialized = false;
    this.lastT = -999;
    this.walkCycle = 0;
    this.userLabelsEnabled = true;
    this.povLabelSuppressed = false;
  }

  setLabelVisible(visible) {
    this.userLabelsEnabled = visible;
    this.labelSprite.visible = this.userLabelsEnabled && !this.povLabelSuppressed;
  }

  setZone(zone) {
    if (this.currentZone === zone) return;
    this.currentZone = zone;
    this.data.zone = zone;
    const oldPos = this.labelSprite.position.clone();
    const oldVis = this.labelSprite.visible;
    if (this.labelSprite.material.map) this.labelSprite.material.map.dispose();
    this.labelSprite.material.dispose();
    this.root.remove(this.labelSprite);

    this.labelSprite = createPlayerLabelSprite(
      this.data.name,
      zone,
      this.teamInfo.accent,
      getPlayerColor(this.data.id)
    );
    this.labelSprite.position.copy(oldPos);
    this.labelSprite.visible = oldVis;
    this.root.add(this.labelSprite);
  }

  resetMotionState() {
    this.initialized = false;
    this.lastT = -999;
  }

  setPovSuppressedLabel(suppressed) {
    this.povLabelSuppressed = suppressed;
    this.labelSprite.visible = this.userLabelsEnabled && !this.povLabelSuppressed;
  }

  setHeadVisible(visible) {
    this.headGroup.visible = visible;
  }

  setHighlight(isActive, isSelectedPov) {
    if (isSelectedPov) {
      this.ringMat.color.setHex(0xfef08a);
      this.ringMat.opacity = 0.95;
      this.floorRing.scale.setScalar(1.22);
    } else if (isActive) {
      this.ringMat.color.setHex(this.teamInfo.ringHex);
      this.ringMat.opacity = 0.92;
      this.floorRing.scale.setScalar(1.16);
    } else {
      this.ringMat.color.setHex(this.teamInfo.ringHex);
      this.ringMat.opacity = 0.38;
      this.floorRing.scale.setScalar(1.0);
    }
  }

  getEyeWorldPosition(target = new THREE.Vector3()) {
    this.root.updateMatrixWorld(true);
    return this.eyeAnchor.getWorldPosition(target);
  }

  getShoulderWorldPosition(target = new THREE.Vector3()) {
    this.root.updateMatrixWorld(true);
    const local = new THREE.Vector3(0, 1.68 * this.scale, 0);
    return local.applyMatrix4(this.bodyRoot.matrixWorld);
  }

  getForwardDirection(target = new THREE.Vector3()) {
    target.set(Math.sin(this.currentYaw), 0, Math.cos(this.currentYaw)).normalize();
    return target;
  }

  update(state, ballPos, t, dt = 0.016) {
    const { x, y, z, pose } = state;

    // Move root on floor, lift bodyRoot by jump height y
    this.root.position.set(x, 0, z);
    this.bodyRoot.position.y = y;

    // Shadow shrinks slightly as player jumps higher
    const shadowScale = Math.max(0.55, 1.0 - y * 0.4);
    this.shadowDisc.scale.setScalar(shadowScale);
    this.shadowDisc.material.opacity = Math.max(0.12, 0.32 - y * 0.18);

    // Label floats above player
    this.labelSprite.position.y = (2.15 * this.scale) + y;

    // Compute horizontal speed for leg stride
    let moveSpeed = 0;
    if (this.initialized && dt > 0.0001) {
      const dx = x - this.prevPos.x;
      const dz = z - this.prevPos.z;
      moveSpeed = Math.sqrt(dx * dx + dz * dz) / Math.max(0.016, dt);
    }
    this.prevPos.set(x, y, z);
    this.initialized = true;

    if (moveSpeed > 0.35 && y < 0.05) {
      this.walkCycle = t * 11.0;
    }

    // Target yaw: face net/cross-court during block/serve/spike, otherwise track ball
    let targetYaw;
    if (pose === 'block') {
      targetYaw = this.data.team === 'left' ? Math.PI / 2 : -Math.PI / 2;
    } else if (pose === 'serve_toss' || pose === 'serve_hit') {
      targetYaw = -Math.PI / 2 + 0.20;
    } else if (pose === 'spike_load' || pose === 'spike_hit') {
      // Face cross-court into the opponent's half so right-hand strike lines up cleanly
      if (this.data.team === 'left') {
        targetYaw = z < 0 ? 0.96 : 1.96;
      } else {
        targetYaw = z < 0 ? -0.96 : -1.96;
      }
    } else {
      const dx = ballPos.x - x;
      const dz = ballPos.z - z;
      if (dx * dx + dz * dz > 0.04) {
        targetYaw = Math.atan2(dx, dz);
      } else {
        targetYaw = this.data.team === 'left' ? Math.PI / 2 : -Math.PI / 2;
      }
    }

    // Detect timeline seek/scrub jump so pose & yaw snap immediately without lag
    const isSeek = !this.initialized || Math.abs(t - this.lastT) > 0.18;
    this.lastT = t;

    // Shortest-angle lerp for yaw
    let diff = targetYaw - this.currentYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.currentYaw += diff * (isSeek ? 1.0 : 0.25);
    this.bodyRoot.rotation.y = this.currentYaw;

    // Apply articulated pose angles
    this.applyPose(pose, t, y, moveSpeed, isSeek);
  }

  applyPose(pose, t, jumpY, moveSpeed, snap = false) {
    // Target joint angles (radians)
    // Convention (facing +Z, +Y up):
    //   shX < 0 swings arm FORWARD (+Z) and UP (+Y); -1.57 = horizontal forward, -3.14 = straight up
    //   Left arm (+X):  lShZ > 0 moves OUTWARD, lShZ < 0 moves INWARD toward centerline
    //   Right arm (-X): rShZ < 0 moves OUTWARD, rShZ > 0 moves INWARD toward centerline
    let hipsY = 0.94;
    let torsoPitch = 0.08;
    let lShX = 0.15, lShZ = 0.12, lElX = -0.35;
    let rShX = 0.15, rShZ = -0.12, rElX = -0.35;
    let lHipX = 0, lKneeX = 0.08;
    let rHipX = 0, rKneeX = 0.08;

    const stride = moveSpeed > 0.35 && jumpY < 0.05 ? Math.sin(this.walkCycle) * 0.42 : 0;

    switch (pose) {
      case 'ready':
        hipsY = 0.84;
        torsoPitch = 0.28;
        lShX = -0.65; lShZ = 0.22; lElX = -0.75;
        rShX = -0.65; rShZ = -0.22; rElX = -0.75;
        lHipX = -0.38 + stride; lKneeX = 0.62;
        rHipX = -0.38 - stride; rKneeX = 0.62;
        break;

      case 'approach':
        hipsY = 0.88;
        torsoPitch = 0.22;
        lShX = -stride * 0.8; lShZ = 0.18; lElX = -0.7;
        rShX = stride * 0.8; rShZ = -0.18; rElX = -0.7;
        lHipX = -0.25 + stride * 1.1; lKneeX = 0.45 + Math.max(0, -stride * 0.6);
        rHipX = -0.25 - stride * 1.1; rKneeX = 0.45 + Math.max(0, stride * 0.6);
        break;

      case 'serve_toss':
        hipsY = 0.92;
        torsoPitch = -0.05;
        // Left hand tosses ball up; right arm pulls back ready to strike
        lShX = -1.45; lShZ = 0.08; lElX = -0.20;
        rShX = -2.25; rShZ = -0.28; rElX = -1.10;
        lHipX = -0.18; lKneeX = 0.22;
        rHipX = 0.15; rKneeX = 0.18;
        break;

      case 'serve_hit':
        hipsY = 0.95;
        torsoPitch = 0.12;
        // Right arm swings high overhead to contact serve!
        lShX = -0.35; lShZ = 0.20; lElX = -0.45;
        rShX = -2.72; rShZ = -0.06; rElX = -0.10;
        lHipX = -0.22; lKneeX = 0.12;
        rHipX = 0.20; rKneeX = 0.15;
        break;

      case 'receive':
        hipsY = 0.76;
        torsoPitch = 0.45;
        // Straight locked arms extended forward with wrists/forearms joined at centerline
        lShX = -1.55; lShZ = -0.36; lElX = 0.0;
        rShX = -1.55; rShZ = 0.36; rElX = 0.0;
        lHipX = -0.62; lKneeX = 0.96;
        rHipX = -0.54; rKneeX = 0.88;
        break;

      case 'dig_step':
        hipsY = 0.66;
        torsoPitch = 0.56;
        // Lunging side-step forearm platform clearly out in front of torso
        lShX = -1.62; lShZ = -0.36; lElX = 0.0;
        rShX = -1.62; rShZ = 0.36; rElX = 0.0;
        lHipX = -0.82; lKneeX = 1.18;
        rHipX = -0.46; rKneeX = 0.82;
        break;

      case 'dig_low':
        hipsY = 0.48;
        torsoPitch = 0.78;
        // Deep low defensive crouch with arms stretched forward near wrist/forearm contact zone
        lShX = -1.78; lShZ = -0.36; lElX = 0.0;
        rShX = -1.78; rShZ = 0.36; rElX = 0.0;
        lHipX = -1.12; lKneeX = 1.56;
        rHipX = -0.96; rKneeX = 1.46;
        break;

      case 'set':
      case 'jump_set':
        hipsY = pose === 'jump_set' ? 0.94 : 0.88;
        torsoPitch = -0.08;
        // Both hands raised above forehead in triangle setting window
        lShX = -2.42; lShZ = 0.24; lElX = -0.85;
        rShX = -2.42; rShZ = -0.24; rElX = -0.85;
        lHipX = pose === 'jump_set' ? 0.15 : -0.25;
        lKneeX = pose === 'jump_set' ? 0.35 : 0.42;
        rHipX = pose === 'jump_set' ? 0.15 : -0.25;
        rKneeX = pose === 'jump_set' ? 0.35 : 0.42;
        break;

      case 'spike_load':
        hipsY = 0.72;
        torsoPitch = 0.38;
        // Both arms swung back for explosive takeoff
        lShX = 0.85; lShZ = 0.18; lElX = -0.25;
        rShX = 0.85; rShZ = -0.18; rElX = -0.25;
        lHipX = -0.75; lKneeX = 1.25;
        rHipX = -0.75; rKneeX = 1.25;
        break;

      case 'spike_hit':
        hipsY = 0.96;
        torsoPitch = -0.10;
        // Right hitting arm high overhead smashing through; left guide arm pulling down
        lShX = -1.05; lShZ = 0.28; lElX = -0.85;
        rShX = -2.90; rShZ = -0.10; rElX = -0.10;
        lHipX = 0.28; lKneeX = 0.82;
        rHipX = 0.22; rKneeX = 0.76;
        break;

      case 'block':
        hipsY = 0.95;
        torsoPitch = 0.06;
        // Both arms straight up reaching over net!
        lShX = -3.02; lShZ = 0.08; lElX = -0.04;
        rShX = -3.02; rShZ = -0.08; rElX = -0.04;
        lHipX = -0.05; lKneeX = 0.15;
        rHipX = -0.05; rKneeX = 0.15;
        break;

      case 'celebrate': {
        const bounce = Math.abs(Math.sin(t * 7.5)) * 0.08;
        hipsY = 0.94 + bounce;
        torsoPitch = -0.08;
        lShX = -2.85; lShZ = 0.45; lElX = -0.35;
        rShX = -2.85; rShZ = -0.45; rElX = -0.35;
        lHipX = -0.08; lKneeX = 0.16;
        rHipX = -0.08; rKneeX = 0.16;
        break;
      }

      case 'dejected':
        hipsY = 0.74;
        torsoPitch = 0.55;
        lShX = -0.25; lShZ = 0.15; lElX = -0.45;
        rShX = -0.25; rShZ = -0.15; rElX = -0.45;
        lHipX = -0.58; lKneeX = 1.05;
        rHipX = -0.58; rKneeX = 1.05;
        break;

      default: // idle
        hipsY = 0.93;
        torsoPitch = 0.05;
        lShX = 0.05; lShZ = 0.12; lElX = -0.22;
        rShX = 0.05; rShZ = -0.12; rElX = -0.22;
        lHipX = 0; lKneeX = 0.08;
        rHipX = 0; rKneeX = 0.08;
        break;
    }

    const k = snap ? 1.0 : 0.32;
    const lerp = (a, b) => a + (b - a) * k;

    this.hips.position.y = lerp(this.hips.position.y, hipsY);
    this.torso.rotation.x = lerp(this.torso.rotation.x, torsoPitch);

    this.leftArm.shoulder.rotation.x = lerp(this.leftArm.shoulder.rotation.x, lShX);
    this.leftArm.shoulder.rotation.z = lerp(this.leftArm.shoulder.rotation.z, lShZ);
    this.leftArm.elbow.rotation.x = lerp(this.leftArm.elbow.rotation.x, lElX);

    this.rightArm.shoulder.rotation.x = lerp(this.rightArm.shoulder.rotation.x, rShX);
    this.rightArm.shoulder.rotation.z = lerp(this.rightArm.shoulder.rotation.z, rShZ);
    this.rightArm.elbow.rotation.x = lerp(this.rightArm.elbow.rotation.x, rElX);

    this.leftLeg.hip.rotation.x = lerp(this.leftLeg.hip.rotation.x, lHipX);
    this.leftLeg.knee.rotation.x = lerp(this.leftLeg.knee.rotation.x, lKneeX);

    this.rightLeg.hip.rotation.x = lerp(this.rightLeg.hip.rotation.x, rHipX);
    this.rightLeg.knee.rotation.x = lerp(this.rightLeg.knee.rotation.x, rKneeX);
  }
}
