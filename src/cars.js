import * as THREE from 'three';
import { createCarRearTexture } from './textures.js';

export const RALLY_ROSTER = [
  { name: 'YOU',      number: '56', color: '#c44d26', trim: '#1f232c', rim: '#d6d9df', isPlayer: true,  aiPace: 1.00 },
  { name: 'K. VANCE', number: '12', color: '#2b5f9e', trim: '#e8ecf4', rim: '#f5b942', isPlayer: false, aiPace: 0.96 },
  { name: 'M. SOLEN', number: '07', color: '#d49a1e', trim: '#1d2129', rim: '#2a2e38', isPlayer: false, aiPace: 0.94 },
  { name: 'E. LIND',  number: '24', color: '#1f6f52', trim: '#e5e7eb', rim: '#e2e6ed', isPlayer: false, aiPace: 0.91 },
  { name: 'S. ROSSI', number: '33', color: '#c93338', trim: '#f1f5f9', rim: '#f1f5f9', isPlayer: false, aiPace: 0.89 },
  { name: 'A. SATO',  number: '88', color: '#4f4d7a', trim: '#e2e8f0', rim: '#d4d4d8', isPlayer: false, aiPace: 0.86 },
];

// Build retro boxy 1980s alpine rally hatchback (matching reference photo silhouette!)
export function createRallyCarMesh(spec, aoTex) {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group(); // tilts/rolls dynamically during steering, braking, accel!
  root.add(bodyGroup);

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(spec.color),
    metalness: 0.34,
    roughness: 0.28,
    clearcoat: 0.85,
    clearcoatRoughness: 0.16,
    envMapIntensity: 1.45,
  });

  const rearTex = createCarRearTexture(spec.color, spec.number);
  const rearMat = new THREE.MeshPhysicalMaterial({
    map: rearTex,
    metalness: 0.18,
    roughness: 0.48,
    clearcoat: 0.35,
    envMapIntensity: 1.15,
  });

  const darkMetalMat = new THREE.MeshStandardMaterial({ color: 0x1d2028, metalness: 0.65, roughness: 0.38 });
  const rubberMat = new THREE.MeshStandardMaterial({ color: 0x181a1e, roughness: 0.92, metalness: 0.05 });
  const rimMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(spec.rim), metalness: 0.82, roughness: 0.24 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x101822,
    metalness: 0.15,
    roughness: 0.08,
    clearcoat: 1.0,
    envMapIntensity: 1.9,
  });
  const snowCrustMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f4, roughness: 0.88, metalness: 0.02 });
  const tailLightMat = new THREE.MeshStandardMaterial({
    color: 0xff2211,
    emissive: 0xff1e0e,
    emissiveIntensity: 1.35,
    roughness: 0.18,
  });
  const headLightMat = new THREE.MeshStandardMaterial({
    color: 0xfff3d4,
    emissive: 0xffd280,
    emissiveIntensity: 1.8,
    roughness: 0.12,
  });

  // Main lower chassis hull (car faces local -Z!)
  const hull = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.56, 4.12), paintMat);
  hull.position.set(0, 0.62, 0);
  hull.castShadow = true;
  hull.receiveShadow = true;
  bodyGroup.add(hull);

  // Rear face snow-splattered rally panel + plate ("56")
  const rearPanel = new THREE.Mesh(new THREE.PlaneGeometry(1.90, 0.54), rearMat);
  rearPanel.position.set(0, 0.62, 2.07);
  bodyGroup.add(rearPanel);

  // Lower rear bumper lip dusted with snow
  const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.00, 0.22, 0.22), darkMetalMat);
  bumper.position.set(0, 0.36, 2.06);
  bumper.castShadow = true;
  bodyGroup.add(bumper);

  // Front hood & bumper
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(2.02, 0.24, 0.24), darkMetalMat);
  frontBumper.position.set(0, 0.36, -2.06);
  bodyGroup.add(frontBumper);

  // Iconic wide rally fender flares
  const flareGeo = new THREE.BoxGeometry(0.18, 0.42, 1.08);
  for (const sx of [-1, 1]) {
    for (const sz of [-1.22, 1.24]) {
      const flare = new THREE.Mesh(flareGeo, paintMat);
      flare.position.set(sx * 0.99, 0.52, sz);
      flare.castShadow = true;
      bodyGroup.add(flare);
    }
  }

  // Snow dusting clinging softly along side sills
  for (const sx of [-1, 1]) {
    const sillSnow = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 2.2), snowCrustMat);
    sillSnow.position.set(sx * 0.98, 0.42, 0);
    bodyGroup.add(sillSnow);
  }

  // Fastback rally cabin greenhouse
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.68, 0.56, 2.05), paintMat);
  cabin.position.set(0, 1.14, 0.25);
  cabin.castShadow = true;
  cabin.receiveShadow = true;
  bodyGroup.add(cabin);

  // Sloped rear fastback hatch window (matching reference car!)
  const rearWinFrame = new THREE.Mesh(new THREE.BoxGeometry(1.60, 0.62, 0.08), paintMat);
  rearWinFrame.position.set(0, 1.10, 1.50);
  rearWinFrame.rotation.x = -0.58;
  bodyGroup.add(rearWinFrame);

  const rearGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.42, 0.50), glassMat);
  rearGlass.position.set(0, 1.12, 1.55);
  rearGlass.rotation.x = -0.58;
  bodyGroup.add(rearGlass);

  // Rear window wiper
  const wiper = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.025, 0.025), darkMetalMat);
  wiper.position.set(0.18, 0.96, 1.66);
  wiper.rotation.z = 0.22;
  wiper.rotation.x = -0.58;
  bodyGroup.add(wiper);

  // Front windshield
  const frontGlass = new THREE.Mesh(new THREE.PlaneGeometry(1.52, 0.62), glassMat);
  frontGlass.position.set(0, 1.12, -0.82);
  frontGlass.rotation.x = Math.PI + 0.52;
  frontGlass.rotation.y = Math.PI;
  bodyGroup.add(frontGlass);

  // Side windows
  for (const sx of [-1, 1]) {
    const sw = new THREE.Mesh(new THREE.PlaneGeometry(1.68, 0.42), glassMat);
    sw.position.set(sx * 0.85, 1.15, 0.24);
    sw.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
    bodyGroup.add(sw);

    // Wing mirrors
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.10, 0.14), paintMat);
    mirror.position.set(sx * 1.02, 0.98, -0.55);
    bodyGroup.add(mirror);
  }

  // Iconic boxy roof rally light bar glint & scoop
  const roofScoop = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.14, 0.62), snowCrustMat);
  roofScoop.position.set(0, 1.46, 0.05);
  bodyGroup.add(roofScoop);

  // Rear Rally Wing / Spoiler (tall, straight uprights just like reference photo!)
  const wingDeck = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.07, 0.34), paintMat);
  wingDeck.position.set(0, 1.48, 1.72);
  wingDeck.rotation.x = 0.09;
  wingDeck.castShadow = true;
  bodyGroup.add(wingDeck);

  // Thin crisp snow/highlight strip along spoiler rear edge for sunny glint
  const wingGlint = new THREE.Mesh(
    new THREE.BoxGeometry(1.84, 0.03, 0.06),
    new THREE.MeshBasicMaterial({ color: 0xffe8c8 })
  );
  wingGlint.position.set(0, 1.52, 1.84);
  bodyGroup.add(wingGlint);

  for (const sx of [-0.74, 0.74]) {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.60, 0.22), darkMetalMat);
    strut.position.set(sx, 1.18, 1.70);
    bodyGroup.add(strut);
    const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.24, 0.42), paintMat);
    endplate.position.set(sx * 1.26, 1.48, 1.72);
    bodyGroup.add(endplate);
  }

  // Rectangular glowing red rally taillights (matching reference photo!)
  const tailLights = [];
  for (const sx of [-0.66, 0.66]) {
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.16, 0.06), tailLightMat.clone());
    tl.position.set(sx, 0.72, 2.08);
    bodyGroup.add(tl);
    tailLights.push(tl);
  }

  // Front headlights + rally fog lights
  for (const sx of [-0.64, 0.64]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.16, 0.06), headLightMat);
    hl.position.set(sx, 0.68, -2.07);
    bodyGroup.add(hl);
  }

  // Twin chrome exhaust pipes on right rear bumper + turbo flame cones!
  const flameMat = new THREE.MeshBasicMaterial({
    color: 0xffb347,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const flames = [];
  const pipeGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.28, 8);
  pipeGeo.rotateX(Math.PI / 2);
  const flameGeo = new THREE.ConeGeometry(0.075, 0.82, 8);
  flameGeo.rotateX(Math.PI / 2);

  for (const ox of [0.46, 0.61]) {
    const pipe = new THREE.Mesh(pipeGeo, rimMat);
    pipe.position.set(ox, 0.27, 2.16);
    bodyGroup.add(pipe);

    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(ox, 0.27, 2.66);
    bodyGroup.add(flame);
    flames.push(flame);
  }

  // 4 Rotating Rally Wheels
  const wheels = [];
  const frontPivots = [];
  const tireGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.29, 18);
  tireGeo.rotateZ(Math.PI / 2);
  const hubGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.31, 10);
  hubGeo.rotateZ(Math.PI / 2);

  const wheelPositions = [
    { x: -0.96, y: 0.35, z: -1.24, front: true },
    { x:  0.96, y: 0.35, z: -1.24, front: true },
    { x: -0.98, y: 0.35, z:  1.24, front: false },
    { x:  0.98, y: 0.35, z:  1.24, front: false },
  ];
  for (const wp of wheelPositions) {
    const pivot = new THREE.Group();
    pivot.position.set(wp.x, wp.y, wp.z);
    const wMesh = new THREE.Group();
    const tire = new THREE.Mesh(tireGeo, rubberMat);
    tire.castShadow = true;
    const hub = new THREE.Mesh(hubGeo, rimMat);
    wMesh.add(tire, hub);
    pivot.add(wMesh);
    root.add(pivot);
    wheels.push(wMesh);
    if (wp.front) frontPivots.push(pivot);
  }

  // Grounded Ambient Occlusion soft contact shade directly under chassis
  const carAO = new THREE.Mesh(
    new THREE.PlaneGeometry(3.0, 5.2),
    new THREE.MeshBasicMaterial({
      map: aoTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    })
  );
  carAO.rotation.x = -Math.PI / 2;
  carAO.position.y = 0.04;
  root.add(carAO);

  return {
    root,
    bodyGroup,
    wheels,
    frontPivots,
    tailLights,
    flameMat,
    flames,
    setBraking(on) {
      for (const tl of tailLights) {
        tl.material.emissiveIntensity = on ? 3.8 : 1.35;
      }
    },
    setBoostFlame(amount) {
      flameMat.opacity = amount * 0.92;
      const sc = 0.55 + amount * (0.85 + Math.random() * 0.35);
      for (const f of flames) f.scale.set(1, 1, sc);
    },
  };
}

// Dynamic billowing snow rooster-tail spray + streaking tire dust particles
export class SnowSpraySystem {
  constructor(scene, particleTex, maxParticles = 380) {
    this.max = maxParticles;
    this.cursor = 0;
    this.positions = new Float32Array(maxParticles * 3);
    this.velocities = new Float32Array(maxParticles * 3);
    this.life = new Float32Array(maxParticles);
    this.maxLife = new Float32Array(maxParticles);

    for (let i = 0; i < maxParticles; i++) {
      this.positions[i * 3 + 1] = -999;
      this.life[i] = 0;
      this.maxLife[i] = 1;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    const mat = new THREE.PointsMaterial({
      map: particleTex,
      color: 0xeaf0fa,
      size: 2.1,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });
    this.geo = geo;
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  emit(x, y, z, vx, vy, vz, lifeTime = 0.65) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    const ix = i * 3;
    this.positions[ix] = x;
    this.positions[ix + 1] = y;
    this.positions[ix + 2] = z;
    this.velocities[ix] = vx;
    this.velocities[ix + 1] = vy;
    this.velocities[ix + 2] = vz;
    this.life[i] = lifeTime;
    this.maxLife[i] = lifeTime;
  }

  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const ix = i * 3;
      if (this.life[i] <= 0) {
        this.positions[ix + 1] = -999;
      } else {
        this.positions[ix] += this.velocities[ix] * dt;
        this.positions[ix + 1] += this.velocities[ix + 1] * dt;
        this.positions[ix + 2] += this.velocities[ix + 2] * dt;
        this.velocities[ix + 1] -= 3.2 * dt; // gravity
        this.velocities[ix] *= 0.96;
        this.velocities[ix + 2] *= 0.96;
      }
    }
    this.geo.attributes.position.needsUpdate = true;
  }
}

// Persistent fresh tire track decal pool stamped behind drifting/steering rally cars
export class TireTrackPool {
  constructor(scene, decalTex, maxDecals = 260) {
    this.max = maxDecals;
    this.cursor = 0;
    const geo = new THREE.PlaneGeometry(0.46, 1.55);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      map: decalTex,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.inst = new THREE.InstancedMesh(geo, mat, maxDecals);
    this.inst.frustumCulled = false;
    this.dummy = new THREE.Object3D();
    this.dummy.position.set(0, -999, 0);
    this.dummy.updateMatrix();
    for (let i = 0; i < maxDecals; i++) {
      this.inst.setMatrixAt(i, this.dummy.matrix);
    }
    scene.add(this.inst);
  }

  stamp(x, y, z, yaw, scaleLen = 1.0) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    this.dummy.position.set(x, y + 0.055, z);
    this.dummy.rotation.set(0, yaw, 0);
    this.dummy.scale.set(1, 1, scaleLen);
    this.dummy.updateMatrix();
    this.inst.setMatrixAt(i, this.dummy.matrix);
    this.inst.instanceMatrix.needsUpdate = true;
  }

  clear() {
    this.dummy.position.set(0, -999, 0);
    this.dummy.scale.set(1, 1, 1);
    this.dummy.updateMatrix();
    for (let i = 0; i < this.max; i++) this.inst.setMatrixAt(i, this.dummy.matrix);
    this.inst.instanceMatrix.needsUpdate = true;
  }
}
