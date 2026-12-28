import * as THREE from 'three';
import { createRNG, tileableFbm2D, tileableNoise2D, clamp, smoothstep } from './noise.js';

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

// Convert a scalar heightfield [0..1] into a tangent-space normal map DataTexture
function heightToNormalTexture(height, size, strength = 2.6) {
  const data = new Uint8Array(size * size * 4);
  const idx = (x, y) => (((y + size) % size) * size + ((x + size) % size));

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Sobel filter for smooth, rich normal relief
      const tl = height[idx(x - 1, y - 1)];
      const t  = height[idx(x,     y - 1)];
      const tr = height[idx(x + 1, y - 1)];
      const l  = height[idx(x - 1, y    )];
      const r  = height[idx(x + 1, y    )];
      const bl = height[idx(x - 1, y + 1)];
      const b  = height[idx(x,     y + 1)];
      const br = height[idx(x + 1, y + 1)];

      const dX = (tr + 2 * r + br) - (tl + 2 * l + bl);
      const dY = (bl + 2 * b + br) - (tl + 2 * t + tr);

      let nx = -dX * strength;
      let ny = -dY * strength;
      let nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);
      nx *= invLen; ny *= invLen; nz *= invLen;

      const p = (y * size + x) * 4;
      data[p]     = Math.round((nx * 0.5 + 0.5) * 255);
      data[p + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[p + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[p + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function makeLinearDataTex(bytes, size) {
  const tex = new THREE.DataTexture(bytes, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

// 1. Road snow + glossy ice ruts + deep tire tread normal/roughness/albedo maps
export function createRoadTextures(size = 512) {
  const albedoBytes = new Uint8Array(size * size * 4);
  const roughBytes = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);

  // Tire track groove centers across road UV u in [0..1]
  // Two primary car lanes slightly overlapping for authentic rally road look
  const ruts = [
    { c: 0.25, w: 0.042, d: 0.72, ice: 0.85 },
    { c: 0.39, w: 0.038, d: 0.65, ice: 0.82 },
    { c: 0.53, w: 0.044, d: 0.90, ice: 0.95 },
    { c: 0.66, w: 0.040, d: 0.85, ice: 0.92 },
    // Subtle outer passing tracks
    { c: 0.16, w: 0.032, d: 0.42, ice: 0.55 },
    { c: 0.79, w: 0.034, d: 0.45, ice: 0.55 },
  ];

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;

      const driftMacro = tileableFbm2D(u, v, 4, 4, 11);
      const driftFine = tileableFbm2D(u, v, 16, 4, 47);
      const sparkleNoise = tileableNoise2D(u * 128, v * 128, 128, 128, 93);
      const grit = tileableFbm2D(u, v, 32, 3, 71);

      // Gentle meander so ruts feel hand-driven
      const wobble = (tileableNoise2D(u * 2, v * 4, 2, 4, 19) - 0.5) * 0.022;

      let rutDepth = 0;
      let rutRidge = 0;
      let iceFactor = 0;
      let treadPattern = 0;

      for (const r of ruts) {
        const dist = Math.abs((u + wobble) - r.c);
        const norm = dist / r.w;
        if (norm < 1.0) {
          const g = Math.cos(norm * Math.PI * 0.5);
          const groove = g * g * r.d;
          rutDepth = Math.max(rutDepth, groove);
          iceFactor = Math.max(iceFactor, g * r.ice);
          // Subtle tire chevron/ribbed tread etched into the snow ruts
          const chevron = Math.sin((v * 52.0 + Math.abs(u - r.c) * 140.0) * Math.PI);
          const ribs = Math.sin(((u + wobble) - r.c) * 280.0);
          treadPattern = Math.max(treadPattern, g * (0.5 + 0.3 * chevron + 0.2 * ribs));
        } else if (norm < 1.85) {
          // Compacted snow lip pushed up beside each rut
          const lipT = 1.0 - (norm - 1.0) / 0.85;
          const lip = Math.sin(lipT * Math.PI) * 0.24 * r.d;
          rutRidge = Math.max(rutRidge, lip);
        }
      }

      // Outer road shoulder snow banks mounding up cleanly
      const edgeDist = Math.min(u, 1.0 - u);
      const bank = (1.0 - smoothstep(0.0, 0.14, edgeDist)) * 0.42;

      // Extra glazed ice ribbons sweeping along center-right for shiny evening reflections
      const iceStreak = smoothstep(0.48, 0.72, tileableFbm2D(u * 2.0, v * 0.8, 4, 4, 211))
        * smoothstep(0.08, 0.24, edgeDist);
      iceFactor = clamp(iceFactor + iceStreak * 0.48, 0, 1);

      // Heightfield [0..1]
      let h = 0.56 + (driftMacro - 0.5) * 0.12 + (driftFine - 0.5) * 0.06
            + bank + rutRidge - rutDepth * 0.44 + treadPattern * 0.032;
      h = clamp(h, 0, 1);
      height[y * size + x] = h;

      // Albedo: warm-white snow banks, cool slate-blue icy tire tracks, slight gravel grit
      const snowR = 228 + (driftFine - 0.5) * 18 + (sparkleNoise > 0.94 ? 22 : 0);
      const snowG = 232 + (driftFine - 0.5) * 16 + (sparkleNoise > 0.94 ? 22 : 0);
      const snowB = 242 + (driftFine - 0.5) * 12 + (sparkleNoise > 0.94 ? 14 : 0);

      // Packed icy rut tone — slightly darker glacial steel blue-grey like the reference photo
      const slush = clamp(grit * 0.65, 0, 1);
      const iceR = 112 + slush * 26 - rutDepth * 22;
      const iceG = 128 + slush * 24 - rutDepth * 20;
      const iceB = 152 + slush * 18 - rutDepth * 14;

      const mixIce = clamp(rutDepth * 0.82 + iceStreak * 0.26, 0, 0.88);
      // Center slush darkening in deep ruts
      const ao = 1.0 - rutDepth * 0.26 + rutRidge * 0.06;

      const p = (y * size + x) * 4;
      albedoBytes[p]     = clamp(Math.round((snowR * (1 - mixIce) + iceR * mixIce) * ao), 0, 255);
      albedoBytes[p + 1] = clamp(Math.round((snowG * (1 - mixIce) + iceG * mixIce) * ao), 0, 255);
      albedoBytes[p + 2] = clamp(Math.round((snowB * (1 - mixIce) + iceB * mixIce) * ao), 0, 255);
      albedoBytes[p + 3] = 255;

      // Roughness: powdery snow is matte (~0.92), compacted ice ruts shine (~0.09-0.22)!
      let rough = 0.90 - iceFactor * 0.78 - treadPattern * 0.06 + (driftFine - 0.5) * 0.09;
      if (sparkleNoise > 0.972 && iceFactor < 0.35) rough = 0.16; // micro snow crystal glint
      rough = clamp(rough, 0.07, 0.98);
      const rv = Math.round(rough * 255);
      roughBytes[p] = rv;
      roughBytes[p + 1] = rv;
      roughBytes[p + 2] = rv;
      roughBytes[p + 3] = 255;
    }
  }

  const map = makeLinearDataTex(albedoBytes, size);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const normalMap = heightToNormalTexture(height, size, 3.8);
  normalMap.anisotropy = 8;

  const roughnessMap = makeLinearDataTex(roughBytes, size);
  roughnessMap.anisotropy = 8;

  return { map, normalMap, roughnessMap };
}

// 2. Off-road procedural snow drift terrain texture set (turns "white paper" into sculpted snow!)
export function createSnowTerrainTextures(size = 512) {
  const albedoBytes = new Uint8Array(size * size * 4);
  const roughBytes = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const macro = tileableFbm2D(u, v, 4, 4, 303);
      // Wind-swept snow ripples stretched horizontally
      const wind = tileableFbm2D(u * 1.0, v * 2.0, 8, 4, 409);
      const micro = tileableFbm2D(u, v, 32, 3, 509);
      const sparkle = tileableNoise2D(u * 128, v * 128, 128, 128, 617);

      const h = clamp(0.45 + (macro - 0.5) * 0.34 + (wind - 0.5) * 0.24 + (micro - 0.5) * 0.10, 0, 1);
      height[y * size + x] = h;

      // Subtle cool-blue shadow troughs vs crisp snow crests
      const crest = smoothstep(0.32, 0.78, h);
      const p = (y * size + x) * 4;
      albedoBytes[p]     = clamp(Math.round(196 + crest * 46 + (sparkle > 0.96 ? 14 : 0)), 0, 255);
      albedoBytes[p + 1] = clamp(Math.round(206 + crest * 40 + (sparkle > 0.96 ? 14 : 0)), 0, 255);
      albedoBytes[p + 2] = clamp(Math.round(224 + crest * 28 + (sparkle > 0.96 ? 10 : 0)), 0, 255);
      albedoBytes[p + 3] = 255;

      // Slight frost sheen on wind-crusted ridges + tiny bright snow sparkles
      let r = 0.88 - crest * 0.16 + (micro - 0.5) * 0.1;
      if (sparkle > 0.978) r = 0.14;
      const rv = clamp(Math.round(r * 255), 25, 250);
      roughBytes[p] = rv;
      roughBytes[p + 1] = rv;
      roughBytes[p + 2] = rv;
      roughBytes[p + 3] = 255;
    }
  }

  const map = makeLinearDataTex(albedoBytes, size);
  map.colorSpace = THREE.SRGBColorSpace;
  map.repeat.set(28, 28);

  const normalMap = heightToNormalTexture(height, size, 3.0);
  normalMap.repeat.set(28, 28);

  const roughnessMap = makeLinearDataTex(roughBytes, size);
  roughnessMap.repeat.set(28, 28);

  return { map, normalMap, roughnessMap };
}

// 3. Detailed pine/Christmas-tree bough texture with individual needles + snow dusting on top
export function createPineBoughTexture(size = 256) {
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const rng = createRNG(2026);
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const baseY = size * 0.08;

  // Draw fanning woody stem and layered needle sprigs
  ctx.strokeStyle = '#3b2b1e';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(cx, baseY);
  ctx.lineTo(cx, size * 0.92);
  ctx.stroke();

  const twigs = 22;
  for (let i = 0; i < twigs; i++) {
    const t = i / (twigs - 1);
    const ty = baseY + t * size * 0.78;
    const span = (0.14 + Math.sin(t * Math.PI * 0.85) * 0.36) * size * (0.9 + rng() * 0.25);

    for (const side of [-1, 1]) {
      const ex = cx + side * span;
      const ey = ty + size * (0.05 + rng() * 0.06);

      // Rich deep alpine spruce needles
      const count = 20;
      for (let k = 0; k < count; k++) {
        const kt = k / (count - 1);
        const nx = cx + (ex - cx) * kt;
        const ny = ty + (ey - ty) * kt;
        const ang = (side > 0 ? 0.35 : Math.PI - 0.35) + (rng() - 0.5) * 1.1;
        const len = (10 + rng() * 14) * (1 - kt * 0.35);

        const g = Math.floor(54 + rng() * 34 + t * 14);
        const r = Math.floor(24 + rng() * 20);
        const b = Math.floor(34 + rng() * 22);
        ctx.strokeStyle = `rgb(${r},${g},${b})`;
        ctx.lineWidth = 2.6 + rng() * 1.4;
        ctx.beginPath();
        ctx.moveTo(nx, ny);
        ctx.lineTo(nx + Math.cos(ang) * len, ny + Math.sin(ang) * len);
        ctx.stroke();
      }
    }
  }

  // Heavy snow frosting along the outer/upper fringe of the bough
  for (let i = 0; i < 180; i++) {
    const t = rng();
    const ty = baseY + t * size * 0.82;
    const maxSpan = (0.12 + Math.sin(t * Math.PI * 0.85) * 0.35) * size;
    const sx = cx + (rng() * 2 - 1) * maxSpan * 0.92;
    const rad = 3 + rng() * 8;
    const snowBias = smoothstep(0.0, 0.85, t);
    if (rng() > 0.3 + snowBias * 0.35) continue;
    const shade = 212 + Math.floor(rng() * 40);
    ctx.fillStyle = `rgba(${shade}, ${shade + 4}, ${Math.min(255, shade + 12)}, ${0.55 + rng() * 0.4})`;
    ctx.beginPath();
    ctx.ellipse(sx, ty + rng() * 10, rad * 1.35, rad * 0.72, (rng() - 0.5) * 0.5, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// 4. Bark texture with procedural normal/roughness feel
export function createBarkTextures(size = 256) {
  const albedoBytes = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const furrow = tileableFbm2D(u * 4.0, v * 0.8, 8, 4, 701);
      const crack = Math.sin(u * 48.0 + furrow * 5.0) * 0.5 + 0.5;
      const h = clamp(furrow * 0.65 + crack * 0.35, 0, 1);
      height[y * size + x] = h;

      const p = (y * size + x) * 4;
      const snowDust = h > 0.78 ? (h - 0.78) * 2.2 : 0;
      const r = 58 + h * 34 + snowDust * 120;
      const g = 42 + h * 26 + snowDust * 130;
      const b = 33 + h * 20 + snowDust * 145;
      albedoBytes[p]     = clamp(Math.round(r), 0, 255);
      albedoBytes[p + 1] = clamp(Math.round(g), 0, 255);
      albedoBytes[p + 2] = clamp(Math.round(b), 0, 255);
      albedoBytes[p + 3] = 255;
    }
  }
  const map = makeLinearDataTex(albedoBytes, size);
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = heightToNormalTexture(height, size, 3.2);
  return { map, normalMap };
}

// 5. Alpine granite rock texture with frosted snow patches
export function createRockTextures(size = 256) {
  const albedoBytes = new Uint8Array(size * size * 4);
  const roughBytes = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n1 = tileableFbm2D(u, v, 6, 5, 811);
      const strata = Math.sin(v * 22.0 + n1 * 4.5) * 0.5 + 0.5;
      const h = clamp(n1 * 0.72 + strata * 0.28, 0, 1);
      height[y * size + x] = h;

      const frost = smoothstep(0.68, 0.88, h);
      const base = 70 + h * 55;
      const p = (y * size + x) * 4;
      albedoBytes[p]     = clamp(Math.round(base * (1 - frost) + 215 * frost), 0, 255);
      albedoBytes[p + 1] = clamp(Math.round((base + 4) * (1 - frost) + 222 * frost), 0, 255);
      albedoBytes[p + 2] = clamp(Math.round((base + 12) * (1 - frost) + 236 * frost), 0, 255);
      albedoBytes[p + 3] = 255;

      const rv = clamp(Math.round((0.88 - frost * 0.14) * 255), 50, 248);
      roughBytes[p] = roughBytes[p + 1] = roughBytes[p + 2] = rv;
      roughBytes[p + 3] = 255;
    }
  }
  const map = makeLinearDataTex(albedoBytes, size);
  map.colorSpace = THREE.SRGBColorSpace;
  const normalMap = heightToNormalTexture(height, size, 3.6);
  const roughnessMap = makeLinearDataTex(roughBytes, size);
  return { map, normalMap, roughnessMap };
}

// 6. Soft radial Ambient Occlusion contact shadow decal (under trees, rocks, cars)
export function createAODiscTexture(size = 256) {
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const cx = size * 0.5;
  const grad = ctx.createRadialGradient(cx, cx, size * 0.04, cx, cx, size * 0.48);
  grad.addColorStop(0.0, 'rgba(18, 28, 48, 0.78)');
  grad.addColorStop(0.38, 'rgba(22, 34, 58, 0.54)');
  grad.addColorStop(0.72, 'rgba(30, 44, 72, 0.22)');
  grad.addColorStop(1.0, 'rgba(30, 44, 72, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

// 7. Ice lake normal ripple map for planar reflection surface
export function createIceNormalTexture(size = 256) {
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const n1 = tileableFbm2D(u, v, 8, 4, 919);
      const n2 = tileableFbm2D(u, v, 16, 3, 947);
      height[y * size + x] = clamp(n1 * 0.65 + n2 * 0.35, 0, 1);
    }
  }
  return heightToNormalTexture(height, size, 1.35);
}

// 8. Soft snowflake / snow spray particle sprite
export function createSoftParticleTexture(size = 128) {
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const cx = size * 0.5;
  const g = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
  g.addColorStop(0.0, 'rgba(255,255,255,1.0)');
  g.addColorStop(0.35, 'rgba(242,246,255,0.75)');
  g.addColorStop(0.7, 'rgba(220,232,250,0.22)');
  g.addColorStop(1.0, 'rgba(220,232,250,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

// 9. Rally rear panel + snow splatter + license plate texture
export function createCarRearTexture(baseColorHex, numberText, size = 512) {
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d');
  const rng = createRNG(parseInt(numberText, 10) * 177 + 31);

  ctx.fillStyle = baseColorHex;
  ctx.fillRect(0, 0, size, size);

  // Subtle horizontal rally trim stripe
  ctx.fillStyle = 'rgba(20, 20, 24, 0.32)';
  ctx.fillRect(0, size * 0.14, size, size * 0.045);

  // Lower bumper darker metal shadow
  ctx.fillStyle = 'rgba(18, 16, 22, 0.25)';
  ctx.fillRect(0, size * 0.72, size, size * 0.28);

  // License plate square (matching retro rally style "56" from reference image!)
  const pw = size * 0.26;
  const ph = size * 0.24;
  const px = (size - pw) * 0.5;
  const py = size * 0.44;
  ctx.fillStyle = '#ece9e0';
  ctx.fillRect(px, py, pw, ph);
  ctx.strokeStyle = '#303034';
  ctx.lineWidth = 4;
  ctx.strokeRect(px, py, pw, ph);

  ctx.fillStyle = '#151519';
  ctx.font = `900 ${Math.round(size * 0.155)}px "Impact", "Arial Black", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(numberText, size * 0.5, py + ph * 0.53);

  // Heavy realistic snow & slush crust clinging across rear panel & bumper
  for (let i = 0; i < 290; i++) {
    const x = rng() * size;
    const yBias = Math.pow(rng(), 0.55); // denser near bottom bumper
    const y = size * (0.28 + yBias * 0.72);
    const rx = 6 + rng() * 34;
    const ry = 4 + rng() * 20;
    const isLight = rng() > 0.2;
    if (isLight) {
      const shade = 212 + Math.floor(rng() * 36);
      ctx.fillStyle = `rgba(${shade}, ${shade + 4}, ${Math.min(255, shade + 12)}, ${0.42 + rng() * 0.52})`;
    } else {
      ctx.fillStyle = `rgba(38, 42, 52, ${0.28 + rng() * 0.35})`; // dark slush grit
    }
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, (rng() - 0.5) * 0.9, 0, Math.PI * 2);
    ctx.fill();
  }

  // Keep plate number mostly readable with a faint dusting
  ctx.fillStyle = 'rgba(235, 240, 248, 0.16)';
  ctx.fillRect(px, py, pw, ph);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// 10. Checkered finish banner texture
export function createFinishBannerTexture(w = 1024, h = 256) {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#141821';
  ctx.fillRect(0, 0, w, h);

  // Left & right checkered blocks
  const cell = 32;
  for (let y = 0; y < h; y += cell) {
    for (let x = 0; x < 192; x += cell) {
      const white = ((x / cell) + (y / cell)) % 2 === 0;
      ctx.fillStyle = white ? '#f2f4f8' : '#11141c';
      ctx.fillRect(x, y, cell, cell);
      ctx.fillRect(w - x - cell, y, cell, cell);
    }
  }

  // Warm gold accent bars
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(192, 0, w - 384, 16);
  ctx.fillRect(192, h - 16, w - 384, 16);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 108px "Arial Black", "Impact", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('FINISH', w * 0.5, h * 0.53);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// 11. Subtle fresh tire tread decal texture for drifting/steering trails
export function createTireTrackDecalTexture(w = 128, h = 128) {
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, w, h);
  const g = ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0.0, 'rgba(35, 52, 82, 0.0)');
  g.addColorStop(0.22, 'rgba(35, 52, 82, 0.52)');
  g.addColorStop(0.5, 'rgba(26, 40, 66, 0.65)');
  g.addColorStop(0.78, 'rgba(35, 52, 82, 0.52)');
  g.addColorStop(1.0, 'rgba(35, 52, 82, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Faint chevron cuts
  ctx.strokeStyle = 'rgba(200, 215, 240, 0.25)';
  ctx.lineWidth = 4;
  for (let y = 0; y < h; y += 16) {
    ctx.beginPath();
    ctx.moveTo(w * 0.15, y);
    ctx.lineTo(w * 0.5, y + 7);
    ctx.lineTo(w * 0.85, y);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}
