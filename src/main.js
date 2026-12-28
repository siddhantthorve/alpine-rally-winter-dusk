import * as THREE from 'three';
import { clamp, smoothstep } from './noise.js';
import {
  createRoadTextures,
  createSnowTerrainTextures,
  createPineBoughTexture,
  createBarkTextures,
  createRockTextures,
  createAODiscTexture,
  createIceNormalTexture,
  createSoftParticleTexture,
  createTireTrackDecalTexture,
} from './textures.js';
import { createEveningSky } from './sky.js';
import { buildTrack } from './track.js';
import { buildWorld } from './world.js';
import { createPlanarLakes } from './reflections.js';
import { RALLY_ROSTER, createRallyCarMesh, SnowSpraySystem, TireTrackPool } from './cars.js';
import { createPostFX } from './postfx.js';
import { RallyAudio } from './audio.js';

// ---- DOM References ----
const container = document.getElementById('game-container');
const startScreen = document.getElementById('start-screen');
const btnStart = document.getElementById('btn-start');
const countdownEl = document.getElementById('countdown');
const hudEl = document.getElementById('hud');
const hudPosEl = document.getElementById('hud-pos');
const hudSpeedEl = document.getElementById('hud-speed');
const rpmSegs = Array.from(document.querySelectorAll('#rpm-bar .seg'));
const rankingListEl = document.getElementById('ranking-list');
const hudTimerEl = document.getElementById('hud-timer');
const hudSurfaceEl = document.getElementById('hud-surface');
const boostFillEl = document.getElementById('boost-fill');
const progressFillEl = document.getElementById('progress-fill');
const btnAudio = document.getElementById('btn-audio');
const btnCam = document.getElementById('btn-cam');
const finishScreen = document.getElementById('finish-screen');
const finishBadgeEl = document.getElementById('finish-badge');
const finishTitleEl = document.getElementById('finish-title');
const finishTimeEl = document.getElementById('finish-time');
const finishTopEl = document.getElementById('finish-top');
const finishStandingsEl = document.getElementById('finish-standings');
const btnRestart = document.getElementById('btn-restart');
const controlsHintEl = document.getElementById('controls-hint');

// ---- Renderer & Scene ----
const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
// FilmGradePass handles ACES filmic tone mapping & sRGB output once at the end!
renderer.toneMapping = THREE.NoToneMapping;
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
// Soft warm-mauve / cool-blue evening atmospheric valley fog matching the reference image
scene.fog = new THREE.FogExp2(0xc4b2aa, 0.00145);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.25, 2800);

// Low golden-hour sun positioned ahead down the alpine valley so sunlight glints down the icy ruts!
const sunDir = new THREE.Vector3(0.11, 0.22, -0.97).normalize();

// Procedural HDRI Evening Sky Dome + PMREM Environment Lighting
const sky = createEveningSky(renderer, sunDir);
scene.add(sky.mesh);
scene.environment = sky.envMap;

// Three-point evening winter lighting + soft PCF shadows
const hemiLight = new THREE.HemisphereLight(0xb2bfd9, 0x5c6880, 0.95);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight(0xffc387, 3.15);
sunLight.position.copy(sunDir).multiplyScalar(140);
sunLight.castShadow = true;
sunLight.shadow.mapSize.set(2048, 2048);
sunLight.shadow.camera.near = 10;
sunLight.shadow.camera.far = 360;
const shadowExtent = 78;
sunLight.shadow.camera.left = -shadowExtent;
sunLight.shadow.camera.right = shadowExtent;
sunLight.shadow.camera.top = shadowExtent;
sunLight.shadow.camera.bottom = -shadowExtent;
sunLight.shadow.bias = -0.0005;
sunLight.shadow.normalBias = 0.04;
sunLight.shadow.radius = 2.6;
scene.add(sunLight);
scene.add(sunLight.target);

// Subtle cool alpine bounce rim from behind so the rear orange rally bumper gleams softly
const rimLight = new THREE.DirectionalLight(0x88a8dc, 0.65);
rimLight.position.set(-40, 38, 95);
scene.add(rimLight);

// ---- Procedural PBR Assets ----
const roadTextures = createRoadTextures(512);
const terrainTextures = createSnowTerrainTextures(512);
const pineBoughTex = createPineBoughTexture(256);
const barkTextures = createBarkTextures(256);
const rockTextures = createRockTextures(256);
const aoTex = createAODiscTexture(256);
const iceNormalTex = createIceNormalTexture(256);
const particleTex = createSoftParticleTexture(128);
const tireDecalTex = createTireTrackDecalTexture(128, 128);

// ---- World Assembly ----
const track = buildTrack(scene, roadTextures, aoTex);
const world = buildWorld(scene, track, terrainTextures, pineBoughTex, barkTextures, rockTextures, aoTex, particleTex);
const lakes = createPlanarLakes(scene, track.lakeZones, iceNormalTex, sunDir);
const snowSpray = new SnowSpraySystem(scene, particleTex, 400);
const tireTracks = new TireTrackPool(scene, tireDecalTex, 280);
const postfx = createPostFX(renderer, scene, camera, window.innerWidth, window.innerHeight);
const audio = new RallyAudio();

// ---- Input ----
const keys = new Set();
window.addEventListener('keydown', (e) => {
  const code = e.code;
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
    e.preventDefault();
  }
  keys.add(code);
  if (code === 'KeyC') cycleCamera();
  if (code === 'KeyM') toggleAudio();
  if (code === 'KeyR' && gameState === 'RACING') resetPlayerToRoad();
});
window.addEventListener('keyup', (e) => keys.delete(e.code));

// ---- Camera Modes ----
const CAM_MODES = ['CHASE', 'CLOSE', 'BUMPER'];
let camModeIdx = 0;
function cycleCamera() {
  camModeIdx = (camModeIdx + 1) % CAM_MODES.length;
  btnCam.textContent = `CAM: ${CAM_MODES[camModeIdx]}`;
}
function toggleAudio() {
  audio.init();
  const on = audio.toggle();
  btnAudio.textContent = on ? 'SFX: ON' : 'SFX: OFF';
}
btnCam.addEventListener('click', cycleCamera);
btnAudio.addEventListener('click', toggleAudio);

// ---- Racers State ----
const MAX_SPEED_MS = 53.5; // ~120 mph top rally speed
const BOOST_BONUS_MS = 14.0;
const racers = RALLY_ROSTER.map((spec, idx) => {
  const visual = createRallyCarMesh(spec, aoTex);
  scene.add(visual.root);
  return {
    spec,
    idx,
    visual,
    pos: new THREE.Vector3(),
    yaw: 0,
    speed: 0,
    velX: 0,
    velZ: 0,
    steerAngle: 0,
    driftAngle: 0,
    bodyRoll: 0,
    bodyPitch: 0,
    wheelSpin: 0,
    boost: 0.65,
    boosting: false,
    progressDist: 0,
    sampleIdx: 10,
    lateral: 0,
    surface: 'SNOW',
    finished: false,
    finishTime: 0,
    topSpeedMph: 0,
    sprayAccum: 0,
    decalAccum: 0,
    // AI tuning
    aiTargetLane: ((idx % 2 === 0 ? -1 : 1) * (1.2 + (idx % 3) * 1.1)),
    aiLaneTimer: 1.5 + idx * 0.7,
  };
});
const player = racers[0];

// Position everyone on staggered rally starting grid just behind startDist
function placeOnGrid() {
  tireTracks.clear();
  const gridOffsets = [
    { back: 12, lat:  0.0 }, // Player (#56) starts center-rear row for an exciting overtaking race!
    { back:  6, lat: -2.6 },
    { back:  6, lat:  2.6 },
    { back:  0, lat: -2.6 },
    { back:  0, lat:  2.6 },
    { back: -6, lat:  0.0 },
  ];
  for (let i = 0; i < racers.length; i++) {
    const r = racers[i];
    const g = gridOffsets[i];
    const dist = Math.max(8, track.startDist - g.back);
    const t = clamp(dist / track.totalLength, 0, 1);
    const sp = track.curve.getPointAt(t);
    const tan = track.curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3().crossVectors(tan, new THREE.Vector3(0, 1, 0)).normalize();

    r.pos.copy(sp).addScaledVector(right, g.lat);
    r.pos.y = sp.y;
    r.yaw = Math.atan2(-tan.x, -tan.z);
    r.speed = 0;
    r.velX = 0;
    r.velZ = 0;
    r.steerAngle = 0;
    r.driftAngle = 0;
    r.bodyRoll = 0;
    r.bodyPitch = 0;
    r.boost = 0.65;
    r.boosting = false;
    r.progressDist = dist;
    r.sampleIdx = Math.floor(t * (track.samples.length - 1));
    r.lateral = g.lat;
    r.surface = 'SNOW';
    r.finished = false;
    r.finishTime = 0;
    r.topSpeedMph = 0;
    r.visual.root.position.copy(r.pos);
    r.visual.root.rotation.set(0, r.yaw, 0);
    r.visual.setBraking(false);
    r.visual.setBoostFlame(0);
  }
}

function resetPlayerToRoad() {
  const q = track.getClosestSample(player.pos.x, player.pos.z, player.sampleIdx);
  player.pos.copy(q.sample.pos);
  player.yaw = Math.atan2(-q.sample.tangent.x, -q.sample.tangent.z);
  player.speed *= 0.35;
  player.velX = 0;
  player.velZ = 0;
  player.driftAngle = 0;
}

// ---- Game State ----
let gameState = 'MENU'; // 'MENU' | 'COUNTDOWN' | 'RACING' | 'FINISHED'
let countdownTimer = 0;
let lastCountdownNum = 4;
let raceTime = 0;
let worldTime = 0;
let finishOrbitAngle = 0;
let playerRank = 6;
let currentCameraPos = new THREE.Vector3();
let currentLookAt = new THREE.Vector3();

function startRaceSequence() {
  audio.init();
  placeOnGrid();
  raceTime = 0;
  countdownTimer = 3.2;
  lastCountdownNum = 4;
  gameState = 'COUNTDOWN';
  startScreen.classList.add('hidden');
  finishScreen.classList.add('hidden');
  hudEl.classList.remove('hidden');
  countdownEl.classList.remove('hidden');
  controlsHintEl.style.opacity = '1';
  updateRankingBoard();
}

btnStart.addEventListener('click', startRaceSequence);
btnRestart.addEventListener('click', startRaceSequence);

// ---- Ordinal helper ----
function ordinal(n) {
  if (n === 1) return '1ST';
  if (n === 2) return '2ND';
  if (n === 3) return '3RD';
  return `${n}TH`;
}
function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.floor((sec % 1) * 100);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms).padStart(2, '0')}`;
}

// ---- Physics & AI Step ----
function stepRacer(r, dt, canMove) {
  const q = track.getClosestSample(r.pos.x, r.pos.z, r.sampleIdx);
  r.sampleIdx = q.idx;
  r.lateral = q.lateral;
  r.progressDist = q.dist;
  r.surface = track.getSurfaceType(r.pos.x, r.pos.z, q.lateral);

  let throttle = 0;
  let brake = 0;
  let steerInput = 0;
  let handbrake = false;
  let wantBoost = false;

  if (canMove && !r.finished) {
    if (r.spec.isPlayer) {
      if (keys.has('KeyW') || keys.has('ArrowUp')) throttle = 1;
      if (keys.has('KeyS') || keys.has('ArrowDown')) brake = 1;
      if (keys.has('KeyA') || keys.has('ArrowLeft')) steerInput += 1;
      if (keys.has('KeyD') || keys.has('ArrowRight')) steerInput -= 1;
      handbrake = keys.has('Space');
      wantBoost = (keys.has('ShiftLeft') || keys.has('ShiftRight')) && r.boost > 0.04;
    } else {
      // Competitive AI driver following lookahead along track spline
      r.aiLaneTimer -= dt;
      if (r.aiLaneTimer <= 0) {
        r.aiLaneTimer = 1.6 + Math.random() * 2.5;
        r.aiTargetLane = (Math.random() - 0.5) * (track.roadHalfWidth * 1.12);
      }
      const lookIdx = Math.min(track.samples.length - 1, q.idx + 11);
      const farIdx = Math.min(track.samples.length - 1, q.idx + 22);
      const sp = track.samples[lookIdx];
      const spFar = track.samples[farIdx];
      const targetPt = sp.pos.clone().addScaledVector(sp.right, r.aiTargetLane);

      const toX = targetPt.x - r.pos.x;
      const toZ = targetPt.z - r.pos.z;
      const desiredYaw = Math.atan2(-toX, -toZ);
      let yawErr = desiredYaw - r.yaw;
      while (yawErr > Math.PI) yawErr -= Math.PI * 2;
      while (yawErr < -Math.PI) yawErr += Math.PI * 2;

      steerInput = clamp(yawErr * 2.1, -1, 1);

      // Gentle corner slowdown based on upcoming curvature
      const dotAhead = sp.tangent.dot(spFar.tangent);
      const cornerFactor = smoothstep(0.84, 0.99, dotAhead);

      // Mild competitive rubber-banding so the race stays tense & thrilling!
      const deltaToPlayer = player.progressDist - r.progressDist;
      const rubber = clamp(deltaToPlayer / 180, -0.09, 0.13);
      const paceTarget = (r.spec.aiPace + rubber) * MAX_SPEED_MS * (0.72 + 0.28 * cornerFactor);

      throttle = r.speed < paceTarget ? 1.0 : 0.25;
      brake = r.speed > paceTarget + 4 ? 0.5 : 0.0;
      wantBoost = deltaToPlayer > 55 && r.boost > 0.35 && cornerFactor > 0.9;
    }
  } else if (r.finished) {
    // Gentle coast after crossing the finish line
    throttle = 0;
    brake = r.speed > 14 ? 0.45 : 0.15;
  }

  // Surface grip & drag tuning
  let maxSpd = MAX_SPEED_MS;
  let drag = 0.26;
  let grip = 6.2;
  if (r.surface === 'DEEP SNOW') {
    maxSpd *= 0.68;
    drag = 0.85;
    grip = 4.5;
  } else if (r.surface === 'ICE RUT') {
    maxSpd *= 1.04;
    grip = 4.2;
  } else if (r.surface === 'MELTWATER') {
    maxSpd *= 0.96;
    grip = 3.6;
  }

  // Turbo boost system
  r.boosting = wantBoost && throttle > 0.1;
  if (r.boosting) {
    maxSpd += BOOST_BONUS_MS;
    r.boost = Math.max(0, r.boost - dt * 0.32);
  } else if (canMove) {
    const driftingNow = Math.abs(r.driftAngle) > 0.12 || handbrake;
    r.boost = Math.min(1.0, r.boost + dt * (driftingNow ? 0.18 : 0.035));
  }

  // Acceleration / braking
  const accelRate = r.boosting ? 34.0 : 21.5;
  if (throttle > 0) r.speed += accelRate * throttle * dt;
  if (brake > 0) {
    if (r.speed > 2) r.speed -= 34.0 * brake * dt;
    else r.speed = Math.max(-14, r.speed - 14.0 * brake * dt);
  }
  r.speed -= r.speed * drag * dt;
  if (handbrake) r.speed *= Math.max(0, 1 - 1.15 * dt);
  r.speed = clamp(r.speed, -14, maxSpd);

  // Steering & tactile rally drift angle
  r.steerAngle += (steerInput * 0.52 - r.steerAngle) * Math.min(1, dt * 11);
  const speedFactor = clamp(Math.abs(r.speed) / 14, 0, 1);
  const dirSign = r.speed >= -0.5 ? 1 : -1;
  const turnRate = (handbrake ? 2.55 : 1.72) * speedFactor * dirSign;
  r.yaw += r.steerAngle * turnRate * dt * 1.45;

  // Drift slip angle builds gracefully on ice, meltwater, and handbrake turns
  const targetSlip = (handbrake ? 0.42 : r.surface === 'ICE RUT' || r.surface === 'MELTWATER' ? 0.19 : 0.11)
    * -steerInput * speedFactor;
  r.driftAngle += (targetSlip - r.driftAngle) * Math.min(1, dt * (handbrake ? 4.5 : 5.5));

  // Forward heading + lateral velocity blending for juicy rally slides!
  const headingX = -Math.sin(r.yaw);
  const headingZ = -Math.cos(r.yaw);
  const targetVX = headingX * r.speed;
  const targetVZ = headingZ * r.speed;
  const latGrip = handbrake ? 2.2 : grip;
  r.velX += (targetVX - r.velX) * Math.min(1, latGrip * dt);
  r.velZ += (targetVZ - r.velZ) * Math.min(1, latGrip * dt);

  r.pos.x += r.velX * dt;
  r.pos.z += r.velZ * dt;

  // Soft snow-bank guardrail keeping cars inside the scenic forested corridor
  const maxBank = track.roadHalfWidth + 2.8;
  const q2 = track.getClosestSample(r.pos.x, r.pos.z, r.sampleIdx);
  if (q2.absLateral > maxBank) {
    const sign = Math.sign(q2.lateral);
    const excess = q2.absLateral - maxBank;
    r.pos.x -= q2.sample.right.x * sign * excess;
    r.pos.z -= q2.sample.right.z * sign * excess;
    r.speed *= 0.88;
    r.velX *= 0.82;
    r.velZ *= 0.82;
  }

  // Smooth ground height following road & shoulders
  const targetY = q2.groundY + (Math.abs(q2.lateral) > track.roadHalfWidth * 0.9 ? 0.16 : 0.0);
  r.pos.y += (targetY - r.pos.y) * Math.min(1, dt * 16);

  // Align car pitch smoothly to road slope
  const slopePitch = Math.asin(clamp(q2.sample.tangent.y, -0.35, 0.35));
  const accelPitch = (throttle > 0 && r.speed < maxSpd - 2 ? -0.028 : brake > 0 && r.speed > 4 ? 0.042 : 0)
    + (r.boosting ? -0.022 : 0);
  r.bodyPitch += (accelPitch - r.bodyPitch) * Math.min(1, dt * 9);
  r.bodyRoll += (steerInput * speedFactor * 0.075 - r.bodyRoll) * Math.min(1, dt * 9);

  // Update mesh transform
  r.visual.root.position.copy(r.pos);
  r.visual.root.rotation.order = 'YXZ';
  r.visual.root.rotation.y = r.yaw + r.driftAngle * 0.45;
  r.visual.root.rotation.x = slopePitch;
  r.visual.bodyGroup.rotation.z = r.bodyRoll;
  r.visual.bodyGroup.rotation.x = r.bodyPitch;

  // Wheel rotation & front steer pivot
  r.wheelSpin += (r.speed / 0.35) * dt;
  for (const w of r.visual.wheels) w.rotation.x = -r.wheelSpin;
  for (const fp of r.visual.frontPivots) fp.rotation.y = r.steerAngle * 0.72;

  r.visual.setBraking(brake > 0.1 || handbrake);
  r.visual.setBoostFlame(r.boosting ? 1.0 : 0.0);

  // Track top speed (mph)
  const mph = Math.abs(r.speed) * 2.23694;
  if (mph > r.topSpeedMph) r.topSpeedMph = mph;

  // Emit billowing snow rooster-tail spray & fresh drifting tire track decals!
  if (Math.abs(r.speed) > 5.0) {
    const drifting = handbrake || Math.abs(r.driftAngle) > 0.10 || r.surface === 'DEEP SNOW';
    r.sprayAccum += dt * (Math.abs(r.speed) * (drifting ? 1.9 : 0.85));
    const backX = Math.sin(r.yaw);
    const backZ = Math.cos(r.yaw);
    const rightX = Math.cos(r.yaw);
    const rightZ = -Math.sin(r.yaw);

    while (r.sprayAccum >= 1.0) {
      r.sprayAccum -= 1.0;
      const side = Math.random() > 0.5 ? 0.92 : -0.92;
      const wx = r.pos.x + backX * 1.65 + rightX * side;
      const wz = r.pos.z + backZ * 1.65 + rightZ * side;
      snowSpray.emit(
        wx, r.pos.y + 0.25, wz,
        backX * (2.5 + Math.random() * 4.5) + (Math.random() - 0.5) * 3.0,
        1.1 + Math.random() * (drifting ? 2.4 : 1.1),
        backZ * (2.5 + Math.random() * 4.5) + (Math.random() - 0.5) * 3.0,
        0.48 + Math.random() * 0.35
      );
    }

    r.decalAccum += dt * Math.abs(r.speed);
    if (r.decalAccum > 2.4) {
      r.decalAccum = 0;
      for (const side of [-0.94, 0.94]) {
        const dx = r.pos.x + backX * 1.2 + rightX * side;
        const dz = r.pos.z + backZ * 1.2 + rightZ * side;
        tireTracks.stamp(dx, r.pos.y, dz, r.yaw + r.driftAngle * 0.45, 1.0 + Math.abs(r.driftAngle) * 0.6);
      }
    }
  }

  // Finish Line Crossing Check!
  if (!r.finished && gameState === 'RACING' && q2.dist >= track.finishDist) {
    r.finished = true;
    r.finishTime = raceTime;
    if (r.spec.isPlayer) {
      triggerFinish();
    }
  }
}

// Gentle car-to-car bump collision response
function resolveCollisions() {
  const minDist = 2.65;
  for (let i = 0; i < racers.length; i++) {
    for (let j = i + 1; j < racers.length; j++) {
      const a = racers[i];
      const b = racers[j];
      const dx = b.pos.x - a.pos.x;
      const dz = b.pos.z - a.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.001 && d < minDist) {
        const overlap = (minDist - d) * 0.5;
        const nx = dx / d;
        const nz = dz / d;
        a.pos.x -= nx * overlap;
        a.pos.z -= nz * overlap;
        b.pos.x += nx * overlap;
        b.pos.z += nz * overlap;

        // Slight momentum nudge
        a.velX -= nx * 2.4;
        a.velZ -= nz * 2.4;
        b.velX += nx * 2.4;
        b.velZ += nz * 2.4;
      }
    }
  }
}

function getSortedStandings() {
  return [...racers].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.progressDist - a.progressDist;
  });
}

function updateRankingBoard() {
  const sorted = getSortedStandings();
  const leaderDist = sorted[0].progressDist;
  let html = '';
  sorted.forEach((r, i) => {
    const pos = i + 1;
    if (r.spec.isPlayer) playerRank = pos;
    const gap = Math.max(0, Math.round(leaderDist - r.progressDist));
    const gapText = r.finished
      ? formatTime(r.finishTime)
      : i === 0 ? 'LEAD' : `-${gap}m`;
    html += `
      <div class="rank-row ${r.spec.isPlayer ? 'is-player' : ''}">
        <span class="rank-pos">${pos}</span>
        <span class="rank-swatch" style="background:${r.spec.color}">${r.spec.number}</span>
        <span class="rank-name">${r.spec.name}</span>
        <span class="rank-gap">${gapText}</span>
      </div>`;
  });
  rankingListEl.innerHTML = html;
  hudPosEl.textContent = `P${playerRank}`;
}

function triggerFinish() {
  gameState = 'FINISHED';
  updateRankingBoard();
  audio.finishChord();

  // Burst celebratory golden/snow sparks around the player car!
  for (let i = 0; i < 65; i++) {
    const ang = Math.random() * Math.PI * 2;
    const spd = 4 + Math.random() * 14;
    snowSpray.emit(
      player.pos.x, player.pos.y + 1.8, player.pos.z,
      Math.cos(ang) * spd, 4 + Math.random() * 9, Math.sin(ang) * spd,
      1.2 + Math.random() * 0.9
    );
  }

  finishBadgeEl.textContent = `${ordinal(playerRank)} PLACE`;
  finishTitleEl.textContent = playerRank === 1 ? 'VICTORY!' : playerRank <= 3 ? 'PODIUM FINISH!' : 'RACE COMPLETE';
  finishTimeEl.textContent = formatTime(player.finishTime);
  finishTopEl.textContent = `${Math.round(player.topSpeedMph)} mph`;

  const sorted = getSortedStandings();
  finishStandingsEl.innerHTML = sorted.map((r, i) => {
    const estTime = r.finished
      ? formatTime(r.finishTime)
      : `+${Math.max(0.2, (player.progressDist - r.progressDist) / 38).toFixed(1)}s`;
    return `
      <div class="standing-row ${r.spec.isPlayer ? 'is-player' : ''}">
        <span class="st-pos">${ordinal(i + 1)}</span>
        <span class="rank-swatch" style="background:${r.spec.color}">${r.spec.number}</span>
        <span class="st-name">${r.spec.name}</span>
        <span class="st-time">${estTime}</span>
      </div>`;
  }).join('');

  finishScreen.classList.remove('hidden');
  finishOrbitAngle = player.yaw;
}

// ---- Update HUD ----
let uiAccum = 0;
function updateHUD(dt) {
  const mph = Math.round(Math.abs(player.speed) * 2.23694);
  hudSpeedEl.textContent = String(mph);
  hudTimerEl.textContent = formatTime(raceTime);
  hudSurfaceEl.textContent = player.surface;
  hudSurfaceEl.dataset.surface = player.surface;
  boostFillEl.style.width = `${Math.round(player.boost * 100)}%`;

  const prog = clamp((player.progressDist - track.startDist) / (track.finishDist - track.startDist), 0, 1);
  progressFillEl.style.width = `${(prog * 100).toFixed(1)}%`;

  // Segmented RPM / Speed bar (white -> amber -> red matching the reference photo!)
  const speedRatio = clamp(Math.abs(player.speed) / (MAX_SPEED_MS * 1.05), 0, 1);
  const litCount = Math.round(speedRatio * rpmSegs.length);
  rpmSegs.forEach((el, i) => {
    el.classList.toggle('lit', i < litCount);
  });

  uiAccum += dt;
  if (uiAccum > 0.12) {
    uiAccum = 0;
    updateRankingBoard();
  }

  if (mph > 25 && gameState === 'RACING') {
    controlsHintEl.style.opacity = '0.32';
  }
}

// ---- Camera Update ----
function updateCamera(dt) {
  const speedNorm = clamp(Math.abs(player.speed) / MAX_SPEED_MS, 0, 1);

  if (gameState === 'MENU') {
    // Cinematic slow heroic sweep behind the #56 rally car looking straight down the sunny snowy valley!
    const sway = Math.sin(worldTime * 0.28) * 1.65;
    const fx = -Math.sin(player.yaw);
    const fz = -Math.cos(player.yaw);
    const rx = Math.cos(player.yaw);
    const rz = -Math.sin(player.yaw);
    const targetCam = new THREE.Vector3(
      player.pos.x - fx * 6.8 + rx * sway,
      player.pos.y + 2.45 + Math.sin(worldTime * 0.4) * 0.18,
      player.pos.z - fz * 6.8 + rz * sway
    );
    const targetLook = new THREE.Vector3(
      player.pos.x + fx * 26.0,
      player.pos.y + 1.5,
      player.pos.z + fz * 26.0
    );
    camera.position.lerp(targetCam, Math.min(1, dt * 3.5));
    currentLookAt.lerp(targetLook, Math.min(1, dt * 4.5));
    camera.lookAt(currentLookAt);
    camera.fov += (58 - camera.fov) * Math.min(1, dt * 3);
    camera.updateProjectionMatrix();
    return;
  }

  if (gameState === 'FINISHED') {
    // Smooth cinematic orbit around the finished rally car
    finishOrbitAngle += dt * 0.45;
    const rad = 7.4;
    const targetCam = new THREE.Vector3(
      player.pos.x + Math.sin(finishOrbitAngle) * rad,
      player.pos.y + 2.6,
      player.pos.z + Math.cos(finishOrbitAngle) * rad
    );
    camera.position.lerp(targetCam, Math.min(1, dt * 3.0));
    currentLookAt.lerp(new THREE.Vector3(player.pos.x, player.pos.y + 1.1, player.pos.z), Math.min(1, dt * 4.0));
    camera.lookAt(currentLookAt);
    camera.fov += (56 - camera.fov) * Math.min(1, dt * 2.5);
    camera.updateProjectionMatrix();
    return;
  }

  const mode = CAM_MODES[camModeIdx];
  const fx = -Math.sin(player.yaw + player.driftAngle * 0.25);
  const fz = -Math.cos(player.yaw + player.driftAngle * 0.25);

  let distBack = 6.3;
  let heightUp = 2.55;
  let lookAhead = 22.0;
  let targetFov = 58 + speedNorm * 16 + (player.boosting ? 7 : 0);

  if (mode === 'CLOSE') {
    distBack = 4.9;
    heightUp = 1.98;
    lookAhead = 26.0;
    targetFov = 62 + speedNorm * 18 + (player.boosting ? 8 : 0);
  } else if (mode === 'BUMPER') {
    distBack = -1.6;
    heightUp = 1.15;
    lookAhead = 34.0;
    targetFov = 66 + speedNorm * 16;
  }

  // Subtle high-speed rally vibration on snow/ice
  const shakeAmt = speedNorm * speedNorm * (player.surface === 'DEEP SNOW' ? 0.08 : 0.032);
  const shakeX = (Math.random() - 0.5) * shakeAmt;
  const shakeY = (Math.random() - 0.5) * shakeAmt;

  const desiredPos = new THREE.Vector3(
    player.pos.x - fx * distBack + shakeX,
    player.pos.y + heightUp + shakeY,
    player.pos.z - fz * distBack
  );
  const desiredLook = new THREE.Vector3(
    player.pos.x + fx * lookAhead,
    player.pos.y + 1.35,
    player.pos.z + fz * lookAhead
  );

  currentCameraPos.lerp(desiredPos, Math.min(1, dt * (mode === 'BUMPER' ? 28 : 9.5)));
  currentLookAt.lerp(desiredLook, Math.min(1, dt * (mode === 'BUMPER' ? 30 : 12.5)));
  camera.position.copy(currentCameraPos);
  camera.lookAt(currentLookAt);

  camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6.5);
  camera.updateProjectionMatrix();
}

// Keep directional sun soft-shadow frustum tracking right around the player car
function updateSunShadow() {
  sunLight.target.position.set(player.pos.x, player.pos.y, player.pos.z - 22);
  sunLight.position.copy(sunLight.target.position).addScaledVector(sunDir, 130);
}

// ---- Initialize & Main Loop ----
placeOnGrid();
currentCameraPos.set(player.pos.x, player.pos.y + 3.0, player.pos.z + 8.0);
currentLookAt.set(player.pos.x, player.pos.y + 1.4, player.pos.z - 20.0);
camera.position.copy(currentCameraPos);
camera.lookAt(currentLookAt);
updateRankingBoard();

window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  postfx.resize(w, h);
});

let lastTs = performance.now();
function animate(ts) {
  requestAnimationFrame(animate);
  const rawDt = (ts - lastTs) / 1000;
  lastTs = ts;
  const dt = Math.min(rawDt, 0.05);
  worldTime += dt;

  if (gameState === 'COUNTDOWN') {
    countdownTimer -= dt;
    const n = Math.ceil(countdownTimer);
    if (n !== lastCountdownNum) {
      lastCountdownNum = n;
      if (n >= 1 && n <= 3) {
        countdownEl.textContent = String(n);
        countdownEl.classList.remove('pop');
        void countdownEl.offsetWidth;
        countdownEl.classList.add('pop');
        audio.beep(480, 0.16);
      } else if (n <= 0) {
        countdownEl.textContent = 'GO!';
        countdownEl.classList.remove('pop');
        void countdownEl.offsetWidth;
        countdownEl.classList.add('pop');
        audio.beep(880, 0.28);
        gameState = 'RACING';
        setTimeout(() => {
          if (gameState === 'RACING') countdownEl.classList.add('hidden');
        }, 620);
      }
    }
  } else if (gameState === 'RACING') {
    raceTime += dt;
  }

  const canMove = gameState === 'RACING' || gameState === 'FINISHED';
  for (const r of racers) stepRacer(r, dt, canMove);
  resolveCollisions();

  snowSpray.update(dt);
  world.update(dt, worldTime, camera.position);
  sky.update(worldTime, camera.position);
  lakes.update(worldTime, camera.position);
  updateSunShadow();
  updateCamera(dt);

  const speedNorm = clamp(Math.abs(player.speed) / MAX_SPEED_MS, 0, 1);
  postfx.update(worldTime, gameState === 'MENU' ? 0.08 : speedNorm, player.boosting ? 1.0 : 0.0);
  audio.update(speedNorm, Math.abs(player.driftAngle) > 0.12, player.surface, player.boosting, gameState === 'RACING');

  if (gameState === 'RACING' || gameState === 'COUNTDOWN') {
    updateHUD(dt);
  }

  postfx.composer.render();
}

requestAnimationFrame(animate);
