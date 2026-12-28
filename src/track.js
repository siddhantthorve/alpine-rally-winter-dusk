import * as THREE from 'three';
import { fbm2D, smoothstep, clamp } from './noise.js';
import { createFinishBannerTexture } from './textures.js';

export const ROAD_HALF_WIDTH = 7.4;
export const TOTAL_SAMPLES = 420;

export function buildTrack(scene, roadTextures, aoTex) {
  // Scenic ~1450m alpine rally valley point-to-point heading toward -Z (evening sun ahead!)
  const controlPts = [
    new THREE.Vector3(0,    0.6,   0),
    new THREE.Vector3(-4,   0.7,  -95),
    new THREE.Vector3(-22,  1.2, -195),
    new THREE.Vector3(-12,  0.2, -295), // Lake 1 basin (left side mirror lake)
    new THREE.Vector3(18,   0.3, -385),
    new THREE.Vector3(46,   2.8, -485),
    new THREE.Vector3(34,   5.4, -585),
    new THREE.Vector3(2,    3.6, -680),
    new THREE.Vector3(-28,  0.2, -775), // Lake 2 shallow crossing / meltwater bend
    new THREE.Vector3(-44,  0.2, -875),
    new THREE.Vector3(-24,  2.4, -975),
    new THREE.Vector3(18,   4.8, -1075),
    new THREE.Vector3(36,   0.3, -1175), // Lake 3 right-side alpine lake
    new THREE.Vector3(14,   0.4, -1275),
    new THREE.Vector3(-4,   1.4, -1370),
    new THREE.Vector3(0,    1.8, -1475), // Final straight into the finish arch & evening sun
  ];

  const curve = new THREE.CatmullRomCurve3(controlPts, false, 'centripetal', 0.45);
  const totalLength = curve.getLength();

  // Pre-sample frames along spline for fast closest-point queries & clean mesh building
  const samples = [];
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i <= TOTAL_SAMPLES; i++) {
    const t = i / TOTAL_SAMPLES;
    const pos = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
    const normal = new THREE.Vector3().crossVectors(right, tangent).normalize();
    samples.push({ t, dist: t * totalLength, pos, tangent, right, normal });
  }

  // Define 3 scenic glacial lake / meltwater planar reflection zones
  const lakeZones = [
    // Lake 1: dramatic roadside glacial mirror lake on the left bank (t ~ 0.20)
    {
      name: 'West Mirror Tarn',
      t: 0.205,
      sideOffset: -24.5,
      waterY: 0.0,
      radiusX: 22,
      radiusZ: 58,
      rotY: 0.16,
      crossesRoad: false,
    },
    // Lake 2: wide glacial basin hugging road + subtle shallow meltwater shimmer skimming low edge
    {
      name: 'Glacier Melt Crossing',
      t: 0.56,
      sideOffset: -15.0,
      waterY: 0.04,
      radiusX: 24,
      radiusZ: 62,
      rotY: -0.18,
      crossesRoad: true,
    },
    // Lake 3: twilight alpine lake on the right bank near the final valley stretch
    {
      name: 'Dusk Fjord Pool',
      t: 0.795,
      sideOffset: 24.5,
      waterY: 0.08,
      radiusX: 21,
      radiusZ: 56,
      rotY: -0.12,
      crossesRoad: false,
    },
  ].map((z) => {
    const pt = curve.getPointAt(z.t);
    const tan = curve.getTangentAt(z.t).normalize();
    const right = new THREE.Vector3().crossVectors(tan, up).normalize();
    const center = pt.clone().addScaledVector(right, z.sideOffset);
    center.y = z.waterY;
    return { ...z, center };
  });

  // Fast query: nearest spline sample to an (x, z) point
  function getClosestSample(x, z, hintIdx = -1) {
    let bestIdx = 0;
    let bestD2 = Infinity;
    const start = hintIdx >= 0 ? Math.max(0, hintIdx - 28) : 0;
    const end = hintIdx >= 0 ? Math.min(TOTAL_SAMPLES, hintIdx + 28) : TOTAL_SAMPLES;
    for (let i = start; i <= end; i++) {
      const sp = samples[i].pos;
      const dx = x - sp.x;
      const dz = z - sp.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestIdx = i;
      }
    }
    // Fallback full scan if far from hint
    if (hintIdx >= 0 && bestD2 > 1400) {
      return getClosestSample(x, z, -1);
    }
    const s = samples[bestIdx];
    const dx = x - s.pos.x;
    const dz = z - s.pos.z;
    const lateral = dx * s.right.x + dz * s.right.z;
    const forward = dx * s.tangent.x + dz * s.tangent.z;
    const exactDist = clamp(s.dist + forward, 0, totalLength);
    return {
      idx: bestIdx,
      t: exactDist / totalLength,
      dist: exactDist,
      sample: s,
      lateral,
      absLateral: Math.abs(lateral),
      groundY: s.pos.y,
    };
  }

  // Query lake depression/proximity at (x, z)
  function getLakeInfluence(x, z) {
    let maxInfluence = 0;
    let nearestLake = null;
    for (const lake of lakeZones) {
      const dx = x - lake.center.x;
      const dz = z - lake.center.z;
      const cosR = Math.cos(-lake.rotY);
      const sinR = Math.sin(-lake.rotY);
      const lx = (dx * cosR - dz * sinR) / lake.radiusX;
      const lz = (dx * sinR + dz * cosR) / lake.radiusZ;
      const d = Math.hypot(lx, lz);
      if (d < 1.25) {
        const inf = 1.0 - smoothstep(0.65, 1.22, d);
        if (inf > maxInfluence) {
          maxInfluence = inf;
          nearestLake = lake;
        }
      }
    }
    return { influence: maxInfluence, lake: nearestLake };
  }

  // Surface type for grip, audio, & HUD readout
  function getSurfaceType(x, z, lateral) {
    const lk = getLakeInfluence(x, z);
    if (lk.influence > 0.35 && Math.abs(lateral) < ROAD_HALF_WIDTH + 1.2) {
      return 'MELTWATER';
    }
    if (Math.abs(lateral) > ROAD_HALF_WIDTH - 0.5) {
      return 'DEEP SNOW';
    }
    // Check aligned tire-rut glossy ice bands (~u at 0.25, 0.39, 0.53, 0.66)
    const u = (lateral / (ROAD_HALF_WIDTH * 2)) + 0.5;
    if (
      Math.abs(u - 0.25) < 0.048 ||
      Math.abs(u - 0.39) < 0.045 ||
      Math.abs(u - 0.53) < 0.052 ||
      Math.abs(u - 0.66) < 0.048
    ) {
      return 'ICE RUT';
    }
    return 'SNOW';
  }

  // Build richly subdivided road ribbon geometry with banked snow shoulders & vertex AO
  const crossSegs = 18;
  const positions = [];
  const uvs = [];
  const colors = [];
  const indices = [];

  for (let i = 0; i <= TOTAL_SAMPLES; i++) {
    const s = samples[i];
    const vCoord = s.dist / 16.0;
    const roadHalf = ROAD_HALF_WIDTH + 2.2; // include soft snow shoulder skirt blending into terrain

    for (let j = 0; j <= crossSegs; j++) {
      const u = j / crossSegs;
      const lat = (u - 0.5) * roadHalf * 2.0;

      // Subtle snow bank mound at outer shoulders, gentle depression in center ruts
      const normLat = Math.abs(lat) / ROAD_HALF_WIDTH;
      let yOff = 0;
      if (normLat > 0.88 && normLat <= 1.15) {
        const bT = (normLat - 0.88) / 0.27;
        yOff = Math.sin(bT * Math.PI) * 0.42;
      } else if (normLat > 1.15) {
        yOff = -0.35; // tuck outer edge cleanly below displaced terrain
      } else {
        // Subtle macro tire-lane dip so directional sun catches the track slope
        yOff = -0.045 * Math.sin(normLat * Math.PI);
        yOff += (fbm2D(s.pos.x * 0.06 + u * 2.0, s.pos.z * 0.06, 2, 2.0, 0.5, 44) - 0.5) * 0.06;
      }

      // Flatten slightly right at Lake 2 crossing so mirror puddle skims neatly
      const wpX = s.pos.x + s.right.x * lat;
      const wpZ = s.pos.z + s.right.z * lat;
      let wpY = s.pos.y + yOff;
      const lk = getLakeInfluence(wpX, wpZ);
      if (lk.lake && lk.lake.crossesRoad && normLat < 1.0 && lat < -0.5) {
        wpY = Math.min(wpY, lk.lake.waterY - 0.03);
      }

      positions.push(wpX, wpY, wpZ);
      uvs.push(u, vCoord);

      // Subtle vertex AO: slightly cool-shaded outer snow edge blending nicely under trees
      const edgeAO = 1.0 - smoothstep(0.68, 1.05, normLat) * 0.20;
      const rutAO = 0.94 + 0.06 * smoothstep(0.0, 0.35, Math.abs(u - 0.5));
      const shade = edgeAO * rutAO;
      colors.push(shade, shade * 1.01, Math.min(1, shade * 1.03));
    }
  }

  const rowStride = crossSegs + 1;
  for (let i = 0; i < TOTAL_SAMPLES; i++) {
    for (let j = 0; j < crossSegs; j++) {
      const a = i * rowStride + j;
      const b = a + 1;
      const c = (i + 1) * rowStride + j;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  roadGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  roadGeo.setIndex(indices);
  roadGeo.computeVertexNormals();

  roadTextures.map.repeat.set(1, 1);
  roadTextures.normalMap.repeat.set(1, 1);
  roadTextures.roughnessMap.repeat.set(1, 1);

  const roadMat = new THREE.MeshStandardMaterial({
    map: roadTextures.map,
    normalMap: roadTextures.normalMap,
    normalScale: new THREE.Vector2(1.45, 1.45),
    roughnessMap: roadTextures.roughnessMap,
    roughness: 1.0,
    metalness: 0.08,
    vertexColors: true,
    envMapIntensity: 1.55,
  });

  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.receiveShadow = true;
  scene.add(roadMesh);

  // Subtle roadside alpine snow-marker poles (red/orange tips) to telegraph upcoming turns!
  const poleGroup = new THREE.Group();
  const poleGeo = new THREE.CylinderGeometry(0.055, 0.065, 1.7, 6);
  const tipGeo = new THREE.CylinderGeometry(0.062, 0.062, 0.36, 6);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x5c4a3c, roughness: 0.88 });
  const tipMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    emissive: 0x7c2d12,
    emissiveIntensity: 0.45,
    roughness: 0.4,
  });

  for (let i = 6; i < TOTAL_SAMPLES - 6; i += 9) {
    const s = samples[i];
    for (const side of [-1, 1]) {
      const lx = s.pos.x + s.right.x * side * (ROAD_HALF_WIDTH + 0.95);
      const lz = s.pos.z + s.right.z * side * (ROAD_HALF_WIDTH + 0.95);
      const lk = getLakeInfluence(lx, lz);
      if (lk.influence > 0.32) continue;
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.set(lx, s.pos.y + 0.65, lz);
      pole.castShadow = true;
      const tip = new THREE.Mesh(tipGeo, tipMat);
      tip.position.y = 0.72;
      pole.add(tip);
      poleGroup.add(pole);
    }
  }
  scene.add(poleGroup);

  // Finish Line Arch & Checkered Banner + Warm Rally Flares
  const finishSample = samples[Math.floor(TOTAL_SAMPLES * 0.96)];
  const finishGroup = new THREE.Group();
  finishGroup.position.copy(finishSample.pos);
  const yaw = Math.atan2(finishSample.tangent.x, finishSample.tangent.z);
  finishGroup.rotation.y = yaw;

  const trussMat = new THREE.MeshStandardMaterial({ color: 0x202736, metalness: 0.65, roughness: 0.35 });
  const pillarGeo = new THREE.BoxGeometry(0.65, 9.2, 0.65);
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(pillarGeo, trussMat);
    pillar.position.set(side * (ROAD_HALF_WIDTH + 1.15), 4.6, 0);
    pillar.castShadow = true;
    pillar.receiveShadow = true;
    finishGroup.add(pillar);

    // AO disc under finish pillar
    const ao = new THREE.Mesh(
      new THREE.PlaneGeometry(3.8, 3.8),
      new THREE.MeshBasicMaterial({ map: aoTex, transparent: true, depthWrite: false, opacity: 0.75 })
    );
    ao.rotation.x = -Math.PI / 2;
    ao.position.set(side * (ROAD_HALF_WIDTH + 1.15), 0.06, 0);
    finishGroup.add(ao);

    // Glowing rally flare beacon atop pillar
    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(0.32, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0xffb347 })
    );
    beacon.position.set(side * (ROAD_HALF_WIDTH + 1.15), 9.45, 0);
    finishGroup.add(beacon);

    // Red fluttering marker flag midway up
    const flag = new THREE.Mesh(
      new THREE.PlaneGeometry(1.1, 2.6),
      new THREE.MeshStandardMaterial({ color: side < 0 ? 0xea580c : 0xf59e0b, side: THREE.DoubleSide, roughness: 0.65 })
    );
    flag.position.set(side * (ROAD_HALF_WIDTH + 1.95), 4.4, 0);
    finishGroup.add(flag);
  }

  const beam = new THREE.Mesh(new THREE.BoxGeometry((ROAD_HALF_WIDTH + 1.5) * 2, 0.55, 0.65), trussMat);
  beam.position.set(0, 9.0, 0);
  beam.castShadow = true;
  finishGroup.add(beam);

  const bannerTex = createFinishBannerTexture();
  const banner = new THREE.Mesh(
    new THREE.PlaneGeometry((ROAD_HALF_WIDTH + 0.85) * 2, 2.55),
    new THREE.MeshStandardMaterial({
      map: bannerTex,
      emissiveMap: bannerTex,
      emissive: 0x3b3022,
      emissiveIntensity: 0.45,
      side: THREE.DoubleSide,
      roughness: 0.5,
    })
  );
  banner.position.set(0, 7.6, 0);
  finishGroup.add(banner);

  // Subtle checkered strip painted flat across the snow finish line
  const stripTex = createFinishBannerTexture(512, 64);
  const lineStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(ROAD_HALF_WIDTH * 1.92, 2.2),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: (() => {
        const c = document.createElement('canvas');
        c.width = 512; c.height = 64;
        const ctx = c.getContext('2d');
        for (let y = 0; y < 2; y++) {
          for (let x = 0; x < 16; x++) {
            ctx.fillStyle = (x + y) % 2 === 0 ? 'rgba(255,255,255,0.85)' : 'rgba(18,24,36,0.82)';
            ctx.fillRect(x * 32, y * 32, 32, 32);
          }
        }
        const t = new THREE.CanvasTexture(c);
        t.colorSpace = THREE.SRGBColorSpace;
        return t;
      })(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    })
  );
  lineStrip.rotation.x = -Math.PI / 2;
  lineStrip.position.set(0, 0.08, 0);
  finishGroup.add(lineStrip);
  stripTex.dispose();

  scene.add(finishGroup);

  // Subtle Start Line Strip
  const startSample = samples[10];
  const startStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(ROAD_HALF_WIDTH * 1.85, 0.65),
    new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.72, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })
  );
  startStrip.position.copy(startSample.pos).add(new THREE.Vector3(0, 0.07, 0));
  startStrip.rotation.y = Math.atan2(startSample.tangent.x, startSample.tangent.z);
  startStrip.rotation.x = -Math.PI / 2;
  scene.add(startStrip);

  const finishDist = finishSample.dist;
  const startDist = startSample.dist;

  return {
    curve,
    samples,
    totalLength,
    startDist,
    finishDist,
    roadHalfWidth: ROAD_HALF_WIDTH,
    lakeZones,
    getClosestSample,
    getLakeInfluence,
    getSurfaceType,
    roadMesh,
    finishGroup,
  };
}
