import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

// Real-time planar reflection glacial lakes / meltwater sheets at select scenic spots
export function createPlanarLakes(scene, lakeZones, iceNormalTex, sunDir) {
  const lakes = [];

  for (const zone of lakeZones) {
    // Organic rounded ellipse footprint
    const geo = new THREE.CircleGeometry(1.0, 48);
    geo.scale(zone.radiusX, zone.radiusZ, 1);

    const lakeShader = {
      name: 'GlacialLakeReflectorShader',
      uniforms: {
        color: { value: new THREE.Color(0x6b84a4) },
        tDiffuse: { value: null },
        textureMatrix: { value: new THREE.Matrix4() },
        tNormal: { value: iceNormalTex },
        uTime: { value: 0 },
        uSunDir: { value: sunDir.clone().normalize() },
        uCrossesRoad: { value: zone.crossesRoad ? 1.0 : 0.0 },
      },
      vertexShader: /* glsl */ `
        uniform mat4 textureMatrix;
        varying vec4 vProjUv;
        varying vec2 vLocalUv;
        varying vec3 vWorldPos;
        void main() {
          vLocalUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vProjUv = textureMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 color;
        uniform sampler2D tDiffuse;
        uniform sampler2D tNormal;
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform float uCrossesRoad;
        varying vec4 vProjUv;
        varying vec2 vLocalUv;
        varying vec3 vWorldPos;

        void main() {
          // Subtle dual-scrolling water / thin-meltwater normal ripples
          vec2 nUv1 = vWorldPos.xz * 0.055 + vec2(uTime * 0.015, uTime * 0.008);
          vec2 nUv2 = vWorldPos.xz * 0.11 - vec2(uTime * 0.010, -uTime * 0.014);
          vec3 n1 = texture2D(tNormal, nUv1).xyz * 2.0 - 1.0;
          vec3 n2 = texture2D(tNormal, nUv2).xyz * 2.0 - 1.0;
          vec3 ripple = normalize(vec3((n1.xy + n2.xy) * 0.12, 1.0));

          // Distort planar reflection projective lookup slightly for living glacial meltwater feel
          vec4 proj = vProjUv;
          proj.xy += ripple.xy * proj.w * 0.018;
          vec3 reflCol = texture2DProj(tDiffuse, proj).rgb;

          // Schlick Fresnel so grazing angles mirror the evening sky & pine trees sharply!
          vec3 viewDir = normalize(cameraPosition - vWorldPos);
          vec3 worldN = normalize(vec3(ripple.x * 0.35, 1.0, ripple.y * 0.35));
          float NoV = clamp(dot(worldN, viewDir), 0.0, 1.0);
          float fresnel = 0.24 + 0.72 * pow(1.0 - NoV, 3.2);

          // Deep glacial steel-blue water tint beneath the mirror surface
          vec3 waterBase = vec3(0.06, 0.11, 0.18);
          vec3 col = mix(waterBase, reflCol * vec3(0.95, 0.98, 1.05), fresnel);

          // Crisp golden sun specular shimmer path across the lake
          vec3 halfVec = normalize(normalize(uSunDir) + viewDir);
          float spec = pow(max(dot(worldN, halfVec), 0.0), 180.0);
          col += vec3(1.9, 1.35, 0.85) * spec * 1.15;

          // Frosted ice rim clinging smoothly along the shoreline
          float edgeDist = length(vLocalUv - 0.5) * 2.0;
          float frostNoise = (n1.x + n2.y) * 0.08;
          float frostRim = smoothstep(0.68, 0.95, edgeDist + frostNoise);
          vec3 frostCol = vec3(0.62, 0.70, 0.82);
          col = mix(col, frostCol, frostRim * 0.72);

          // Soft alpha fade at outer edge so shore blends naturally into carved snow bank
          float alpha = 1.0 - smoothstep(0.82, 1.0, edgeDist + frostNoise * 0.5);
          if (uCrossesRoad > 0.5) {
            alpha *= 0.88; // slight translucency when skimming the flat road crossing
          }

          gl_FragColor = vec4(col, alpha);
        }
      `,
    };

    const reflector = new Reflector(geo, {
      clipBias: 0.004,
      textureWidth: 512,
      textureHeight: 512,
      color: 0x6b84a4,
      shader: lakeShader,
    });
    reflector.material.transparent = true;
    reflector.material.depthWrite = false;
    reflector.rotation.x = -Math.PI / 2;
    reflector.rotation.z = -zone.rotY;
    reflector.position.copy(zone.center);
    reflector.renderOrder = 2;
    scene.add(reflector);

    lakes.push({ zone, reflector });
  }

  return {
    lakes,
    update(time, cameraPos) {
      for (const l of lakes) {
        l.reflector.material.uniforms.uTime.value = time;
        // Skip planar render pass when far behind/ahead of the camera for blazing performance
        const dist = cameraPos.distanceTo(l.zone.center);
        l.reflector.visible = dist < 310;
      }
    },
  };
}
