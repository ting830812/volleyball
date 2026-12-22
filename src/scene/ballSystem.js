import * as THREE from 'three';
import { evaluateBallAtTime } from '../data/rallyEngine.js';

function createMikasaTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  // Authentic Mikasa blue & yellow swirling panels
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 0, 512, 256);

  ctx.fillStyle = '#1d4ed8';
  for (let i = 0; i < 4; i++) {
    const x0 = i * 128;
    ctx.beginPath();
    ctx.moveTo(x0, 0);
    ctx.bezierCurveTo(x0 + 48, 85, x0 + 82, 170, x0 + 128, 256);
    ctx.lineTo(x0 + 64, 256);
    ctx.bezierCurveTo(x0 + 26, 170, x0 - 10, 85, x0 - 52, 0);
    ctx.closePath();
    ctx.fill();
  }

  // Crisp dark panel seam lines
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
  ctx.lineWidth = 4;
  for (let i = 0; i < 4; i++) {
    const x0 = i * 128;
    ctx.beginPath();
    ctx.moveTo(x0, 0);
    ctx.bezierCurveTo(x0 + 48, 85, x0 + 82, 170, x0 + 128, 256);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class BallSystem {
  constructor(scene, rally) {
    this.scene = scene;
    this.rally = rally;

    // ===== 1. 3D VOLLEYBALL MESH =====
    const ballTex = createMikasaTexture();
    this.ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.115, 28, 20),
      new THREE.MeshStandardMaterial({
        map: ballTex,
        roughness: 0.35,
        metalness: 0.05,
        emissive: 0x3b2f06,
        emissiveIntensity: 0.18,
      })
    );
    this.ballMesh.castShadow = true;
    scene.add(this.ballMesh);

    // Subtle glowing aura around ball for visibility from afar
    this.ballGlow = new THREE.Mesh(
      new THREE.SphereGeometry(0.165, 16, 12),
      new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      })
    );
    this.ballMesh.add(this.ballGlow);

    // ===== 2. FLOOR DROP SHADOW & HEIGHT LINE =====
    this.groundShadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.22, 24),
      new THREE.MeshBasicMaterial({
        color: 0x020617,
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      })
    );
    this.groundShadow.rotation.x = -Math.PI / 2;
    this.groundShadow.position.y = 0.014;
    scene.add(this.groundShadow);

    // Subtle vertical height drop indicator ring on court
    this.groundTargetRing = new THREE.Mesh(
      new THREE.RingGeometry(0.22, 0.27, 24),
      new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      })
    );
    this.groundTargetRing.rotation.x = -Math.PI / 2;
    this.groundTargetRing.position.y = 0.016;
    scene.add(this.groundTargetRing);

    // ===== 3. ACTIVE DYNAMIC TRAIL (last 1.0s) =====
    this.trailSamples = 48;
    const trailPositions = new Float32Array(this.trailSamples * 3);
    const trailColors = new Float32Array(this.trailSamples * 3);
    this.trailGeo = new THREE.BufferGeometry();
    this.trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPositions, 3));
    this.trailGeo.setAttribute('color', new THREE.BufferAttribute(trailColors, 3));
    this.trailLine = new THREE.Line(
      this.trailGeo,
      new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.95,
      })
    );
    scene.add(this.trailLine);

    // Volumetric glowing trail beads so trail is thick & crisp on all GPUs (WebGL lineWidth is often 1px)
    this.trailBeadCount = 30;
    this.trailBeads = [];
    const beadGeo = new THREE.SphereGeometry(0.055, 8, 8);
    for (let i = 0; i < this.trailBeadCount; i++) {
      const frac = i / (this.trailBeadCount - 1);
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfacc15,
        transparent: true,
        opacity: frac * 0.72,
        depthWrite: false,
      });
      const bead = new THREE.Mesh(beadGeo, mat);
      bead.scale.setScalar(0.3 + frac * 0.95);
      scene.add(bead);
      this.trailBeads.push(bead);
    }

    // ===== 4. FULL-RALLY PREVIEW ARC GROUP (TOGGLEABLE) =====
    this.fullArcGroup = new THREE.Group();
    this.buildFullTrajectoryArcs();
    scene.add(this.fullArcGroup);

    // ===== 5. IMPACT / TOUCH PULSE RING =====
    this.impactRing = new THREE.Mesh(
      new THREE.RingGeometry(0.18, 0.30, 32),
      new THREE.MeshBasicMaterial({
        color: 0xf43f5e,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      })
    );
    this.impactRing.rotation.x = -Math.PI / 2;
    this.impactRing.position.y = 0.025;
    scene.add(this.impactRing);

    this.trailMode = 'trail'; // 'trail' | 'full' | 'off'
  }

  buildFullTrajectoryArcs() {
    for (const seg of this.rally.ballSegments) {
      if (seg.type === 'toss') continue;
      const pts = [];
      const steps = 28;
      for (let i = 0; i <= steps; i++) {
        const tt = seg.t0 + ((seg.t1 - seg.t0) * i) / steps;
        const p = evaluateBallAtTime(this.rally, tt);
        pts.push(new THREE.Vector3(p.x, p.y, p.z));
      }

      const curve = new THREE.CatmullRomCurve3(pts);
      const tubeGeo = new THREE.TubeGeometry(curve, 28, seg.type === 'kill' || seg.type === 'spike' ? 0.032 : 0.022, 8, false);
      const tubeMat = new THREE.MeshBasicMaterial({
        color: seg.color,
        transparent: true,
        opacity: seg.type === 'dead' ? 0.32 : 0.52,
        depthWrite: false,
      });
      const tube = new THREE.Mesh(tubeGeo, tubeMat);
      this.fullArcGroup.add(tube);

      // Contact node sphere at start of each real touch
      const node = new THREE.Mesh(
        new THREE.SphereGeometry(0.085, 12, 12),
        new THREE.MeshBasicMaterial({ color: seg.color, transparent: true, opacity: 0.8 })
      );
      node.position.set(seg.startPos[0], seg.startPos[1], seg.startPos[2]);
      this.fullArcGroup.add(node);
    }
    this.fullArcGroup.visible = this.trailMode === 'full';
  }

  setRally(newRally) {
    this.rally = newRally;
    // Dispose & rebuild full-rally preview arcs for the newly selected rally
    while (this.fullArcGroup.children.length > 0) {
      const child = this.fullArcGroup.children[0];
      if (child.geometry) child.geometry.dispose();
      if (child.material) child.material.dispose();
      this.fullArcGroup.remove(child);
    }
    this.buildFullTrajectoryArcs();
  }

  setTrailMode(mode) {
    this.trailMode = mode;
    const showDynamic = mode === 'trail' || mode === 'full';
    this.trailLine.visible = showDynamic;
    for (const b of this.trailBeads) b.visible = showDynamic;
    this.fullArcGroup.visible = mode === 'full';
  }

  update(t) {
    const state = evaluateBallAtTime(this.rally, t);

    // Update ball position
    this.ballMesh.position.set(state.x, state.y, state.z);

    // Deterministic spin based on time & segment spin rate (works cleanly when scrubbing!)
    const spin = state.segment.spin || [0, 0, -4];
    this.ballMesh.rotation.set(
      t * spin[0],
      t * spin[1],
      t * spin[2]
    );

    // Update ground projection shadow & ring
    this.groundShadow.position.set(state.x, 0.014, state.z);
    const heightScale = Math.max(0.45, 1.15 - state.y * 0.14);
    this.groundShadow.scale.setScalar(heightScale);
    this.groundShadow.material.opacity = Math.max(0.12, 0.48 - state.y * 0.065);

    this.groundTargetRing.position.set(state.x, 0.016, state.z);
    this.groundTargetRing.material.color.setHex(state.segment.color);
    this.groundTargetRing.material.opacity = state.y > 0.25 ? 0.55 : 0.9;

    // Update dynamic trail (past 0.95 seconds)
    if (this.trailMode !== 'off') {
      const windowSec = 0.95;
      const posAttr = this.trailGeo.attributes.position;
      const colAttr = this.trailGeo.attributes.color;
      const tmpColor = new THREE.Color();

      for (let i = 0; i < this.trailSamples; i++) {
        const frac = i / (this.trailSamples - 1);
        const sampleT = Math.max(0, t - windowSec * (1 - frac));
        const s = evaluateBallAtTime(this.rally, sampleT);
        posAttr.setXYZ(i, s.x, s.y, s.z);
        tmpColor.setHex(s.segment.color);
        colAttr.setXYZ(i, tmpColor.r * frac, tmpColor.g * frac, tmpColor.b * frac);
      }
      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;

      for (let i = 0; i < this.trailBeadCount; i++) {
        const frac = i / (this.trailBeadCount - 1);
        const sampleT = Math.max(0, t - windowSec * (1 - frac));
        const s = evaluateBallAtTime(this.rally, sampleT);
        const bead = this.trailBeads[i];
        bead.position.set(s.x, s.y, s.z);
        bead.material.color.setHex(s.segment.color);
        bead.visible = t > 0.02 && sampleT < t;
      }
    }

    // Pulse ring on court near any recent event contact
    let activePulse = null;
    for (const ev of this.rally.events) {
      const age = t - ev.t;
      if (age >= 0 && age <= 0.65) {
        activePulse = { ev, age };
      }
    }

    if (activePulse) {
      const p = activePulse.age / 0.65;
      this.impactRing.visible = true;
      this.impactRing.position.set(activePulse.ev.impactPos[0], 0.024, activePulse.ev.impactPos[2]);
      const ringScale = 1.0 + p * (activePulse.ev.tagType === 'score' || activePulse.ev.tagType === 'kill' ? 4.8 : 2.8);
      this.impactRing.scale.setScalar(ringScale);
      this.impactRing.material.opacity = (1 - p) * 0.85;
      this.impactRing.material.color.setHex(
        activePulse.ev.tagType === 'score' || activePulse.ev.tagType === 'kill'
          ? 0xf43f5e
          : activePulse.ev.team === 'left'
          ? 0x38bdf8
          : 0xf97316
      );
    } else {
      this.impactRing.visible = false;
    }

    return state;
  }
}
