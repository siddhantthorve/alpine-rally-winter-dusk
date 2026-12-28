import * as THREE from 'three';
import { createRNG, fbm2D, ridgedFbm2D, smoothstep, clamp } from './noise.js';

export function buildWorld(scene, track, terrainTextures, pineBoughTex, barkTextures, rockTextures, aoTex, particleTex) {
  const rng = createRNG(4242);

  // Height function shared by terrain mesh, trees, boulders, and AO discs
  function getTerrainHeight(x, z, closestHint = null) {
    const q = closestHint || track.getClosestSample(x, z);
    const dRoad = q.absLateral;
    const roadY = q.groundY;

    // Lake basin carving so water planes sit seamlessly inside natural shorelines
    const lk = track.getLakeInfluence(x, z);

    // Wide undulating alpine valley floor rising steeply into flanking forested hills
    const valleyBlend = smoothstep(track.roadHalfWidth + 1.6, track.roadHalfWidth + 28.0, dRoad);
    const mountainWall = smoothstep(track.roadHalfWidth + 32.0, track.roadHalfWidth + 170.0, dRoad);

    const driftNoise = (fbm2D(x * 0.032, z * 0.032, 4, 2.0, 0.5, 13) - 0.45) * 4.2;
    const fineDrift = (fbm2D(x * 0.14, z * 0.14, 3, 2.0, 0.5, 77) - 0.5) * 0.9;
    const hillNoise = fbm2D(x * 0.011, z * 0.011, 4, 2.1, 0.52, 91) * 28.0;
    const ridgeNoise = ridgedFbm2D(x * 0.0065, z * 0.0065, 5, 155) * 98.0;

    // Keep road footprint tucked cleanly slightly below road ribbon so no z-fighting occurs
    let y = roadY - 0.36;
    if (dRoad > track.roadHalfWidth + 1.2) {
      y = roadY + (driftNoise + fineDrift) * valleyBlend
        + hillNoise * smoothstep(track.roadHalfWidth + 12, track.roadHalfWidth + 85, dRoad)
        + ridgeNoise * mountainWall;
    }

    // Carve lake pockets gently below the lake waterY so edges slope gracefully
    if (lk.lake && lk.influence > 0.01 && (!lk.lake.crossesRoad || dRoad > track.roadHalfWidth - 0.8)) {
      const basinDepth = lk.lake.waterY - 1.35 * lk.influence;
      y = y * (1 - lk.influence) + basinDepth * lk.influence;
    }

    return { y, q, lk };
  }

  // 1. Procedural Snow-Drift Valley Terrain (turns "white paper" into rich sculpted winter terrain)
  const segX = 128;
  const segZ = 220;
  const widthX = 460;
  const minZ = -1720;
  const maxZ = 140;
  const lenZ = maxZ - minZ;

  const tGeo = new THREE.PlaneGeometry(widthX, lenZ, segX, segZ);
  tGeo.rotateX(-Math.PI / 2);
  tGeo.translate(0, 0, (minZ + maxZ) * 0.5);

  const posAttr = tGeo.attributes.position;
  const colArr = new Float32Array(posAttr.count * 3);

  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    const { y, q, lk } = getTerrainHeight(x, z);
    posAttr.setY(i, y);

    // Subtle vertex coloring: shadowed cool-blue snow drifts, dark granite cliffs on steep high ridges, wet dark shore near lakes
    const slopeNoise = fbm2D(x * 0.08, z * 0.08, 3, 2.0, 0.5, 222);
    const rockMask = smoothstep(26.0, 62.0, y) * smoothstep(0.32, 0.72, slopeNoise);
    const shoreMask = lk.lake && !lk.lake.crossesRoad ? smoothstep(0.15, 0.85, lk.influence) : 0;

    // Slight snow AO darkening near dense forest flank right off the road edge
    const treeLineAO = 1.0 - smoothstep(track.roadHalfWidth + 1.5, track.roadHalfWidth + 10.0, q.absLateral) *
      (1.0 - smoothstep(track.roadHalfWidth + 24.0, track.roadHalfWidth + 50.0, q.absLateral)) * 0.14;

    let r = (0.90 + slopeNoise * 0.10) * treeLineAO;
    let g = (0.92 + slopeNoise * 0.08) * treeLineAO;
    let b = (0.98 + slopeNoise * 0.02) * treeLineAO;

    // Blend exposed dark alpine slate rock on high flanks
    r = r * (1 - rockMask) + 0.28 * rockMask;
    g = g * (1 - rockMask) + 0.30 * rockMask;
    b = b * (1 - rockMask) + 0.36 * rockMask;

    // Slightly darken damp frozen lakebed & pebble shore
    r = r * (1 - shoreMask) + 0.26 * shoreMask;
    g = g * (1 - shoreMask) + 0.34 * shoreMask;
    b = b * (1 - shoreMask) + 0.44 * shoreMask;

    colArr[i * 3] = clamp(r, 0, 1);
    colArr[i * 3 + 1] = clamp(g, 0, 1);
    colArr[i * 3 + 2] = clamp(b, 0, 1);
  }

  tGeo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
  tGeo.computeVertexNormals();

  const terrainMat = new THREE.MeshStandardMaterial({
    map: terrainTextures.map,
    normalMap: terrainTextures.normalMap,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: terrainTextures.roughnessMap,
    roughness: 1.0,
    metalness: 0.02,
    vertexColors: true,
    envMapIntensity: 0.9,
  });

  const terrainMesh = new THREE.Mesh(tGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  scene.add(terrainMesh);

  // 2. Towering Distant Snow-Capped Mountain Peaks framing the valley & glowing evening sun!
  const mountainGroup = new THREE.Group();
  const peakDefs = [
    // Far horizon peaks cradling the evening sun straight ahead (matching reference photo!)
    { x: -340, z: -1680, r: 320, h: 310 },
    { x: -120, z: -1760, r: 280, h: 245 },
    { x:  130, z: -1740, r: 310, h: 270 },
    { x:  360, z: -1640, r: 340, h: 335 },
    { x: -460, z: -1280, r: 260, h: 225 },
    { x:  470, z: -1220, r: 270, h: 240 },
    { x: -420, z: -760,  r: 230, h: 195 },
    { x:  430, z: -720,  r: 240, h: 210 },
    { x: -390, z: -320,  r: 210, h: 165 },
    { x:  390, z: -280,  r: 210, h: 175 },
  ];

  const mtnMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.90,
    metalness: 0.02,
    normalMap: rockTextures.normalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
  });

  for (let pi = 0; pi < peakDefs.length; pi++) {
    const p = peakDefs[pi];
    const mGeo = new THREE.ConeGeometry(p.r, p.h, 24, 12, false);
    const mp = mGeo.attributes.position;
    const mc = new Float32Array(mp.count * 3);

    for (let i = 0; i < mp.count; i++) {
      let vx = mp.getX(i);
      let vy = mp.getY(i);
      let vz = mp.getZ(i);
      const normY = (vy + p.h * 0.5) / p.h;
      const radialNoise = ridgedFbm2D((vx + p.x) * 0.0085, (vz + p.z) * 0.0085, 4, 300 + pi * 17);
      const scale = 0.72 + radialNoise * 0.62 * (1.0 - normY * 0.45);
      vx *= scale;
      vz *= scale;
      vy += (radialNoise - 0.5) * 32 * normY;
      mp.setXYZ(i, vx, vy, vz);

      // Steep lower cliff slate -> sunlit frosted snow cap above ~42% height
      const snow = smoothstep(0.32, 0.68, normY + (radialNoise - 0.5) * 0.28);
      const cr = 0.30 * (1 - snow) + 0.92 * snow;
      const cg = 0.34 * (1 - snow) + 0.93 * snow;
      const cb = 0.42 * (1 - snow) + 0.98 * snow;
      mc[i * 3] = cr;
      mc[i * 3 + 1] = cg;
      mc[i * 3 + 2] = cb;
    }
    mGeo.setAttribute('color', new THREE.BufferAttribute(mc, 3));
    mGeo.computeVertexNormals();

    const mesh = new THREE.Mesh(mGeo, mtnMat);
    mesh.position.set(p.x, p.h * 0.42 - 14, p.z);
    mountainGroup.add(mesh);
  }
  scene.add(mountainGroup);

  // 3. Detailed Tall Christmas-like Alpine Spruce / Pine Trees (Instanced for blazing 60fps!)
  // Each tree has: bark trunk + multi-tiered drooping scalloped needle bough whorls with baked inner AO + snow caps + soft ground AO contact shade!
  const treeSpots = [];
  for (let i = 4; i < track.samples.length - 4; i += 2) {
    const s = track.samples[i];
    for (const side of [-1, 1]) {
      // Cluster 2-3 rows of trees along both sides of the road
      const layers = i % 4 === 0 ? 3 : 2;
      for (let l = 0; l < layers; l++) {
        const distOut = track.roadHalfWidth + 4.4 + l * (7.5 + rng() * 6.5) + (rng() - 0.5) * 3.0;
        const along = (rng() - 0.5) * 9.0;
        const x = s.pos.x + s.right.x * side * distOut + s.tangent.x * along;
        const z = s.pos.z + s.right.z * side * distOut + s.tangent.z * along;
        const { y, lk } = getTerrainHeight(x, z);

        // Keep out of lakes & keep road edge nicely framed without blocking view into lakes
        if (lk.influence > 0.25) continue;
        // Leave a scenic gap right alongside Lake 1 & Lake 3 near the road so planar reflections shine clearly!
        if (lk.lake && !lk.lake.crossesRoad && distOut < track.roadHalfWidth + 14.0) continue;

        const scale = (0.78 + rng() * 0.85) * (l === 0 ? 0.96 : 1.12);
        treeSpots.push({
          x, y: y - 0.25, z,
          scale,
          rotY: rng() * Math.PI * 2,
          leanX: (rng() - 0.5) * 0.06,
          leanZ: (rng() - 0.5) * 0.06,
          tint: 0.84 + rng() * 0.28,
        });
      }
    }
  }

  // Merge multi-tier pine bough geometry into a single rich instanced mesh
  const boughGeo = buildDetailedPineBoughGeometry();
  const trunkGeo = new THREE.CylinderGeometry(0.16, 0.42, 11.5, 7);
  trunkGeo.translate(0, 5.75, 0);

  const boughMat = new THREE.MeshStandardMaterial({
    map: pineBoughTex,
    alphaTest: 0.34,
    side: THREE.DoubleSide,
    roughness: 0.86,
    metalness: 0.0,
    vertexColors: true, // baked inner crown & underside AO shade!
  });

  const trunkMat = new THREE.MeshStandardMaterial({
    map: barkTextures.map,
    normalMap: barkTextures.normalMap,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughness: 0.92,
  });

  const treeCount = treeSpots.length;
  const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
  const boughInst = new THREE.InstancedMesh(boughGeo, boughMat, treeCount);
  trunkInst.castShadow = true;
  trunkInst.receiveShadow = true;
  boughInst.castShadow = true;
  boughInst.receiveShadow = true;

  // Soft Ambient Occlusion ground shade disc beneath EVERY tall Christmas-like tree!
  const aoGeo = new THREE.PlaneGeometry(1, 1);
  aoGeo.rotateX(-Math.PI / 2);
  const aoMat = new THREE.MeshBasicMaterial({
    map: aoTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.72,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  const treeAOInst = new THREE.InstancedMesh(aoGeo, aoMat, treeCount);

  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  for (let i = 0; i < treeCount; i++) {
    const t = treeSpots[i];
    dummy.position.set(t.x, t.y, t.z);
    dummy.rotation.set(t.leanX, t.rotY, t.leanZ);
    dummy.scale.set(t.scale, t.scale * (0.94 + (i % 5) * 0.05), t.scale);
    dummy.updateMatrix();
    trunkInst.setMatrixAt(i, dummy.matrix);
    boughInst.setMatrixAt(i, dummy.matrix);

    col.setRGB(t.tint * 0.96, t.tint * 1.0, t.tint * 1.03);
    boughInst.setColorAt(i, col);

    // AO disc hugs terrain beneath tree skirt
    const aoRad = 7.4 * t.scale;
    dummy.position.set(t.x, t.y + 0.34, t.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(aoRad, 1, aoRad);
    dummy.updateMatrix();
    treeAOInst.setMatrixAt(i, dummy.matrix);
  }
  trunkInst.instanceMatrix.needsUpdate = true;
  boughInst.instanceMatrix.needsUpdate = true;
  boughInst.instanceColor.needsUpdate = true;
  treeAOInst.instanceMatrix.needsUpdate = true;
  scene.add(trunkInst, boughInst, treeAOInst);

  // 4. Snow-dusted Alpine Boulders along road shoulders & lake shores (with AO contact shade!)
  const rockGeo = new THREE.DodecahedronGeometry(1.0, 2);
  const rp = rockGeo.attributes.position;
  for (let i = 0; i < rp.count; i++) {
    const vx = rp.getX(i), vy = rp.getY(i), vz = rp.getZ(i);
    const n = 0.72 + fbm2D(vx * 1.8 + 10, vz * 1.8 + vy * 1.5, 3, 2.0, 0.5, 66) * 0.48;
    rp.setXYZ(i, vx * n * 1.25, vy * n * 0.72, vz * n);
  }
  rockGeo.computeVertexNormals();

  const rockMat = new THREE.MeshStandardMaterial({
    map: rockTextures.map,
    normalMap: rockTextures.normalMap,
    normalScale: new THREE.Vector2(1.4, 1.4),
    roughnessMap: rockTextures.roughnessMap,
    roughness: 1.0,
  });

  const rockSpots = [];
  for (let i = 8; i < track.samples.length - 8; i += 6) {
    const s = track.samples[i];
    if (rng() > 0.75) continue;
    const side = rng() > 0.5 ? 1 : -1;
    const distOut = track.roadHalfWidth + 2.6 + rng() * 9.5;
    const x = s.pos.x + s.right.x * side * distOut;
    const z = s.pos.z + s.right.z * side * distOut;
    const { y, lk } = getTerrainHeight(x, z);
    if (lk.influence > 0.55) continue;
    rockSpots.push({
      x, y: y + 0.15, z,
      sx: 0.9 + rng() * 2.1,
      sy: 0.55 + rng() * 1.15,
      sz: 0.8 + rng() * 1.9,
      ry: rng() * Math.PI * 2,
    });
  }
  const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockSpots.length);
  const rockAOInst = new THREE.InstancedMesh(aoGeo, aoMat, rockSpots.length);
  rockInst.castShadow = true;
  rockInst.receiveShadow = true;
  rockSpots.forEach((r, i) => {
    dummy.position.set(r.x, r.y, r.z);
    dummy.rotation.set(0, r.ry, 0);
    dummy.scale.set(r.sx, r.sy, r.sz);
    dummy.updateMatrix();
    rockInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(r.x, r.y + 0.08, r.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(r.sx * 3.1, 1, r.sz * 3.1);
    dummy.updateMatrix();
    rockAOInst.setMatrixAt(i, dummy.matrix);
  });
  rockInst.instanceMatrix.needsUpdate = true;
  rockAOInst.instanceMatrix.needsUpdate = true;
  scene.add(rockInst, rockAOInst);

  // 5. Ambient drifting winter snow particles around the camera
  const snowCount = 900;
  const snowPos = new Float32Array(snowCount * 3);
  const snowVel = new Float32Array(snowCount);
  for (let i = 0; i < snowCount; i++) {
    snowPos[i * 3] = (rng() - 0.5) * 90;
    snowPos[i * 3 + 1] = rng() * 34;
    snowPos[i * 3 + 2] = (rng() - 0.5) * 110;
    snowVel[i] = 1.6 + rng() * 2.8;
  }
  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
  const snowMat = new THREE.PointsMaterial({
    map: particleTex,
    color: 0xf4f7ff,
    size: 0.34,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const snowPoints = new THREE.Points(snowGeo, snowMat);
  snowPoints.frustumCulled = false;
  scene.add(snowPoints);

  function update(dt, time, cameraPos) {
    const arr = snowGeo.attributes.position.array;
    const cx = cameraPos.x;
    const cy = cameraPos.y;
    const cz = cameraPos.z;
    for (let i = 0; i < snowCount; i++) {
      const ix = i * 3;
      arr[ix] += Math.sin(time * 0.7 + i) * 0.9 * dt;
      arr[ix + 1] -= snowVel[i] * dt;
      arr[ix + 2] += 0.4 * dt;

      if (arr[ix + 1] < cy - 8) arr[ix + 1] = cy + 24;
      if (arr[ix] < cx - 45) arr[ix] += 90;
      if (arr[ix] > cx + 45) arr[ix] -= 90;
      if (arr[ix + 2] < cz - 75) arr[ix + 2] += 110;
      if (arr[ix + 2] > cz + 35) arr[ix + 2] -= 110;
    }
    snowGeo.attributes.position.needsUpdate = true;
  }

  return {
    terrainMesh,
    treeCount,
    getTerrainHeight,
    update,
  };
}

// Build a single rich multi-tiered drooping spruce/Christmas tree geometry using layered alpha-tested bough cards
// with baked per-vertex Ambient Occlusion (dark inner crown/bottom, sunlit snowy outer tips!)
function buildDetailedPineBoughGeometry() {
  const positions = [];
  const normals = [];
  const uvs = [];
  const colors = [];
  const indices = [];
  let vertOffset = 0;

  const tiers = 9;
  for (let tier = 0; tier < tiers; tier++) {
    const t = tier / (tiers - 1); // 0 = bottom wide skirt, 1 = top spire
    const yBase = 1.65 + t * 11.4;
    const radius = (1.0 - t * 0.80) * 4.2 + 0.45;
    const length = radius * 1.16;
    const width = radius * (0.98 - t * 0.14);
    const droop = 0.56 - t * 0.24; // lower boughs hang heavily with snow!
    const boughsInTier = Math.max(4, Math.round(8 - t * 3.5));
    const angleOffset = tier * 0.68;

    for (let b = 0; b < boughsInTier; b++) {
      const ang = angleOffset + (b / boughsInTier) * Math.PI * 2;
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      // Tangent perpendicular to radial direction
      const tx = -sinA;
      const tz = cosA;

      // 3x2 curved drooping quad per bough for soft arched silhouette
      const rows = 3;
      for (let r = 0; r < rows; r++) {
        const rv = r / (rows - 1); // 0 = trunk stem, 1 = outer snowy tip
        const dist = 0.18 + rv * length;
        const archY = yBase - Math.pow(rv, 1.35) * droop * length * 0.58 + (r === 1 ? 0.16 : 0);
        const halfW = width * (0.34 + 0.66 * Math.sin(rv * Math.PI * 0.78));

        // Ambient Occlusion baked into vertex colors!
        // Inner trunk & lower tiers are heavily shaded cool dark evergreen-blue
        const innerAO = 0.34 + 0.66 * rv;
        const tierAO = 0.58 + 0.42 * t;
        const ao = clamp(innerAO * tierAO, 0.24, 1.0);

        for (let c = 0; c < 3; c++) {
          const u = c * 0.5;
          const side = (u - 0.5) * 2.0; // -1, 0, +1
          const cupY = Math.abs(side) * -0.18 * radius * 0.35; // gentle arched droop at edges
          const vx = cosA * dist + tx * side * halfW;
          const vz = sinA * dist + tz * side * halfW;
          const vy = archY + cupY;

          positions.push(vx, vy, vz);
          // Tilt normals subtly upward/outward so golden evening light wraps lushly around tree crowns
          const nx = cosA * 0.55;
          const ny = 0.72 + t * 0.15;
          const nz = sinA * 0.55;
          const nl = Math.hypot(nx, ny, nz);
          normals.push(nx / nl, ny / nl, nz / nl);
          uvs.push(u, rv);
          colors.push(ao * 0.96, ao * 1.0, ao * 1.06);
        }
      }

      for (let r = 0; r < rows - 1; r++) {
        for (let c = 0; c < 2; c++) {
          const a = vertOffset + r * 3 + c;
          const b1 = a + 1;
          const c1 = a + 3;
          const d = c1 + 1;
          indices.push(a, c1, b1);
          indices.push(b1, c1, d);
        }
      }
      vertOffset += rows * 3;
    }
  }

  // Tiny pointed spruce spire tuft at the very top
  const topY = 13.0;
  for (let p = 0; p < 2; p++) {
    const ang = p * Math.PI * 0.5;
    const tx = Math.cos(ang) * 0.75;
    const tz = Math.sin(ang) * 0.75;
    positions.push(-tx, topY - 0.2, -tz, tx, topY - 0.2, tz, 0, topY + 2.4, 0);
    normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    uvs.push(0, 0, 1, 0, 0.5, 1);
    colors.push(0.78, 0.84, 0.9, 0.78, 0.84, 0.9, 1, 1, 1);
    indices.push(vertOffset, vertOffset + 1, vertOffset + 2);
    vertOffset += 3;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  return geo;
}
