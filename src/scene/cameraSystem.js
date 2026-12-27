import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

export function getBroadcastPresetForViewport() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const aspect = w / Math.max(1, h);

  // Portrait mobile: pull back & center on (0, 0.8, 0) so full 18m court fits horizontally!
  if (aspect < 0.85) {
    return {
      pos: [0.0, 17.5, 27.5],
      target: [0.0, 0.4, 0.0],
      fov: 56,
    };
  }
  // Compact / tablet or landscape mobile (sidebar collapsed by default)
  if (w <= 900) {
    return {
      pos: [0.0, 10.2, 18.8],
      target: [0.0, 1.0, 0.0],
      fov: 50,
    };
  }
  // Desktop with right sidebar open: shift target slightly right so full court sits cleanly left of sidebar
  return {
    pos: [2.4, 10.6, 19.6],
    target: [1.8, 1.2, 0.0],
    fov: 48,
  };
}

export const CAMERA_PRESETS = {
  broadcast: {
    label: '轉播主視角',
    pos: [2.4, 10.6, 19.6],
    target: [1.8, 1.2, 0.0],
  },
  tactical_top: {
    label: '高空戰術俯視',
    pos: [0.0, 19.5, 4.5],
    target: [0.0, 0.0, 0.0],
  },
  net_side: {
    label: '網口近景',
    pos: [0.0, 3.1, 8.6],
    target: [0.0, 2.1, -0.5],
  },
  left_end: {
    label: '左隊底線後方',
    pos: [-14.8, 5.2, 1.8],
    target: [1.5, 1.8, 0.0],
  },
  right_end: {
    label: '右隊底線後方',
    pos: [14.8, 5.2, -1.2],
    target: [-1.5, 1.8, 0.0],
  },
};

export class CameraSystem {
  constructor(camera, domElement) {
    this.camera = camera;
    this.domElement = domElement;

    this.controls = new OrbitControls(camera, domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.maxPolarAngle = Math.PI * 0.492; // stay above court floor
    this.controls.minDistance = 2.2;
    this.controls.maxDistance = 42;
    this.controls.rotateSpeed = 0.85;
    this.controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };

    this.mode = 'free'; // 'free' | 'follow_ball' | 'player_pov'
    this.povPlayerId = 'player_a';
    this.povStyle = 'first_person'; // 'first_person' | 'third_person'
    this.povLockBall = true;

    // Mouse look offset when in 1st-person POV
    this.povYawOffset = 0;
    this.povPitchOffset = 0;
    this.isDraggingPov = false;
    this.lastPointer = { x: 0, y: 0 };

    // Smoothly interpolated vectors
    this.smoothTarget = new THREE.Vector3(0, 1.5, 0);
    this.smoothPos = new THREE.Vector3(0, 8.8, 15.6);
    this.snapPovNextFrame = false;
    this.followOffset = new THREE.Vector3(0, 4.2, 8.8);
    this.transitionAlpha = 1;
    this.presetGoalPos = null;
    this.presetGoalTarget = null;

    // Bind pointer events for 1st-person look-around
    this._bindPovLookEvents();

    // Start in broadcast preset
    this.applyPreset('broadcast', true);
  }

  _bindPovLookEvents() {
    this.domElement.addEventListener('pointerdown', (e) => {
      if (this.mode === 'player_pov' && this.povStyle === 'first_person' && e.button === 0) {
        this.isDraggingPov = true;
        this.lastPointer.x = e.clientX;
        this.lastPointer.y = e.clientY;
      }
      // Cancel preset auto-glide if user manually orbits
      this.presetGoalPos = null;
      this.presetGoalTarget = null;
    });

    window.addEventListener('pointermove', (e) => {
      if (!this.isDraggingPov) return;
      const dx = e.clientX - this.lastPointer.x;
      const dy = e.clientY - this.lastPointer.y;
      this.lastPointer.x = e.clientX;
      this.lastPointer.y = e.clientY;

      this.povYawOffset -= dx * 0.0045;
      this.povPitchOffset = Math.max(-0.85, Math.min(0.85, this.povPitchOffset - dy * 0.004));
    });

    window.addEventListener('pointerup', () => {
      this.isDraggingPov = false;
    });

    this.domElement.addEventListener('dblclick', () => {
      this.povYawOffset = 0;
      this.povPitchOffset = 0;
    });
  }

  setMode(mode, options = {}) {
    this.mode = mode;
    this.presetGoalPos = null;
    this.presetGoalTarget = null;

    if (options.playerId) {
      this.povPlayerId = options.playerId;
    }
    if (options.povStyle) {
      this.povStyle = options.povStyle;
    }

    if (mode === 'free') {
      this.controls.enabled = true;
      this.controls.enablePan = true;
      this.controls.minDistance = 2.2;
      this.controls.maxDistance = 42;
      const vp = getBroadcastPresetForViewport();
      this.camera.fov = vp.fov;
      this.camera.updateProjectionMatrix();
    } else if (mode === 'follow_ball') {
      this.controls.enabled = true;
      this.controls.enablePan = false;
      this.controls.minDistance = 3.2;
      this.controls.maxDistance = 26;
      const isPortrait = window.innerWidth / Math.max(1, window.innerHeight) < 0.85;
      this.camera.fov = isPortrait ? 58 : 50;
      this.camera.updateProjectionMatrix();
      const offset = this.camera.position.clone().sub(this.controls.target);
      if (offset.length() < 4 || offset.length() > 22) {
        this.followOffset.set(0, isPortrait ? 6.5 : 4.4, isPortrait ? 13.5 : 8.6);
      } else {
        this.followOffset.copy(offset);
      }
    } else if (mode === 'player_pov') {
      this.povYawOffset = 0;
      this.povPitchOffset = 0;
      if (this.povStyle === 'first_person') {
        this.controls.enabled = false;
        this.camera.fov = 68; // immersive wide athletic FOV
        this.camera.updateProjectionMatrix();
      } else {
        this.controls.enabled = true;
        this.controls.enablePan = false;
        this.controls.minDistance = 2.4;
        this.controls.maxDistance = 12;
        this.camera.fov = 54;
        this.camera.updateProjectionMatrix();
      }
    }
  }

  setPovStyle(style) {
    this.povStyle = style;
    if (this.mode === 'player_pov') {
      this.setMode('player_pov', { povStyle: style });
    }
  }

  setPovLockBall(lock) {
    this.povLockBall = lock;
    if (lock) {
      this.povYawOffset = 0;
      this.povPitchOffset = 0;
    }
  }

  applyPreset(presetKey, instant = false) {
    let preset = CAMERA_PRESETS[presetKey];
    if (!preset) return;
    if (presetKey === 'broadcast') {
      preset = getBroadcastPresetForViewport();
    }
    if (this.mode !== 'free') {
      this.setMode('free');
    }
    if (preset.fov) {
      this.camera.fov = preset.fov;
      this.camera.updateProjectionMatrix();
    }
    if (instant) {
      this.camera.position.set(...preset.pos);
      this.controls.target.set(...preset.target);
      this.controls.update();
      this.presetGoalPos = null;
      this.presetGoalTarget = null;
    } else {
      this.presetGoalPos = new THREE.Vector3(...preset.pos);
      this.presetGoalTarget = new THREE.Vector3(...preset.target);
    }
  }

  update(ballPos, playerRigs) {
    // Make sure all player heads are visible unless we're inside a player's 1st-person eyes;
    // also suppress the POV player's own floating nameplate so it never blocks their view!
    for (const [id, rig] of Object.entries(playerRigs)) {
      const isPovPlayer = this.mode === 'player_pov' && id === this.povPlayerId;
      const hideHead = isPovPlayer && this.povStyle === 'first_person';
      rig.setHeadVisible(!hideHead);
      rig.setPovSuppressedLabel(isPovPlayer);
    }

    if (this.mode === 'free') {
      if (this.presetGoalPos && this.presetGoalTarget) {
        this.camera.position.lerp(this.presetGoalPos, 0.12);
        this.controls.target.lerp(this.presetGoalTarget, 0.12);
        if (
          this.camera.position.distanceTo(this.presetGoalPos) < 0.04 &&
          this.controls.target.distanceTo(this.presetGoalTarget) < 0.04
        ) {
          this.presetGoalPos = null;
          this.presetGoalTarget = null;
        }
      }
      this.controls.update();
      return;
    }

    if (this.mode === 'follow_ball') {
      // Keep user's current spherical offset around target so mouse orbit & zoom still work!
      const currentOffset = this.camera.position.clone().sub(this.controls.target);

      const desiredTarget = new THREE.Vector3(
        ballPos.x * 0.88,
        Math.max(1.15, ballPos.y * 0.78),
        ballPos.z * 0.82
      );

      this.controls.target.lerp(desiredTarget, 0.11);
      this.camera.position.copy(this.controls.target).add(currentOffset);
      // Keep camera softly above floor
      if (this.camera.position.y < 1.1) this.camera.position.y = 1.1;
      this.controls.update();
      return;
    }

    if (this.mode === 'player_pov') {
      const rig = playerRigs[this.povPlayerId];
      if (!rig) return;

      if (this.povStyle === 'first_person') {
        const eyePos = rig.getEyeWorldPosition(new THREE.Vector3());
        // Slightly forward of face so torso never enters near plane
        const fwd = rig.getForwardDirection(new THREE.Vector3());
        eyePos.addScaledVector(fwd, 0.06);

        let baseLookTarget;
        if (this.povLockBall) {
          baseLookTarget = new THREE.Vector3(ballPos.x, Math.max(0.4, ballPos.y), ballPos.z);
        } else {
          baseLookTarget = eyePos.clone().addScaledVector(fwd, 8.0);
          baseLookTarget.y = 1.85;
        }

        // Apply user drag yaw/pitch offset around base direction
        const dir = baseLookTarget.clone().sub(eyePos).normalize();
        const spherical = new THREE.Spherical().setFromVector3(dir);
        spherical.theta += this.povYawOffset;
        spherical.phi = Math.max(0.25, Math.min(Math.PI - 0.25, spherical.phi + this.povPitchOffset));
        const finalDir = new THREE.Vector3().setFromSpherical(spherical);
        const lookAtPoint = eyePos.clone().addScaledVector(finalDir, 10);

        this.smoothPos.lerp(eyePos, 0.35);
        this.smoothTarget.lerp(lookAtPoint, 0.22);
        this.camera.position.copy(this.smoothPos);
        this.camera.lookAt(this.smoothTarget);
      } else {
        // Third-person over-the-shoulder / behind-player cam looking toward the ball & net!
        const shoulderPos = rig.getShoulderWorldPosition(new THREE.Vector3());
        const toBall = new THREE.Vector3(ballPos.x - shoulderPos.x, 0, ballPos.z - shoulderPos.z);
        if (toBall.lengthSq() < 0.04) {
          toBall.set(rig.data.team === 'left' ? 1 : -1, 0, 0);
        } else {
          toBall.normalize();
        }

        // Desired camera sits 3.4m behind player and 1.15m above shoulder
        const desiredCam = shoulderPos
          .clone()
          .addScaledVector(toBall, -3.5)
          .add(new THREE.Vector3(0, 1.15, 0));

        const desiredLook = new THREE.Vector3(
          shoulderPos.x * 0.35 + ballPos.x * 0.65,
          Math.max(1.2, shoulderPos.y * 0.4 + ballPos.y * 0.6),
          shoulderPos.z * 0.35 + ballPos.z * 0.65
        );

        this.controls.target.lerp(desiredLook, 0.14);
        this.camera.position.lerp(desiredCam, 0.10);
        this.controls.update();
      }
    }
  }
}
