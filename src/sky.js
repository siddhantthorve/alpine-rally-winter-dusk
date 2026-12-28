import * as THREE from 'three';

// Procedural HDRI-style Golden Hour / Winter Evening Sky Dome + PMREM Environment Generator
export function createEveningSky(renderer, sunDirection) {
  const sunDir = sunDirection.clone().normalize();

  const skyGeo = new THREE.SphereGeometry(2200, 48, 32);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uSunDir: { value: sunDir },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uSunDir;
      uniform float uTime;
      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
        for (int i = 0; i < 5; i++) {
          v += a * noise(p);
          p = rot * p * 2.02;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, -0.2, 1.0);
        float hPos = max(h, 0.0);

        // Evening winter alpine gradient matching warm golden sunset & cool twilight slate
        vec3 zenithCol  = vec3(0.18, 0.25, 0.42);
        vec3 midCol     = vec3(0.56, 0.50, 0.56);
        vec3 horizonCol = vec3(0.95, 0.72, 0.54);
        vec3 groundCol  = vec3(0.45, 0.48, 0.58);

        vec3 col = mix(horizonCol, midCol, smoothstep(0.0, 0.28, hPos));
        col = mix(col, zenithCol, smoothstep(0.20, 0.85, hPos));
        if (h < 0.0) {
          col = mix(horizonCol * 0.85, groundCol, smoothstep(0.0, -0.18, h));
        }

        // Warm Mie atmospheric scatter around the low evening sun
        float sunCos = max(dot(dir, normalize(uSunDir)), 0.0);
        vec3 mieGlow = vec3(1.0, 0.72, 0.42) * pow(sunCos, 5.0) * 0.62;
        vec3 mieCore = vec3(1.0, 0.88, 0.66) * pow(sunCos, 42.0) * 1.15;
        float sunDisc = smoothstep(0.9982, 0.9994, sunCos);

        col += mieGlow + mieCore + vec3(1.8, 1.48, 1.10) * sunDisc;

        // Soft wispy golden-lit evening clouds above horizon
        if (dir.y > 0.015) {
          vec2 cloudUV = dir.xz / (dir.y + 0.16) * 1.45 + vec2(uTime * 0.004, uTime * 0.0015);
          float c1 = fbm(cloudUV);
          float c2 = fbm(cloudUV * 2.1 - vec2(1.4, 2.7));
          float clouds = smoothstep(0.47, 0.78, c1 * 0.72 + c2 * 0.34);
          clouds *= smoothstep(0.015, 0.18, dir.y) * smoothstep(0.98, 0.55, dir.y);

          vec3 cloudShadow = vec3(0.42, 0.40, 0.52);
          vec3 cloudLit    = mix(vec3(0.96, 0.78, 0.62), vec3(1.18, 0.92, 0.68), pow(sunCos, 3.0));
          float rim = smoothstep(0.42, 0.72, c2);
          vec3 cloudCol = mix(cloudShadow, cloudLit, 0.45 + 0.55 * rim * (0.4 + 0.6 * pow(sunCos, 2.0)));
          col = mix(col, cloudCol, clouds * 0.58);
        }

        // Subtle atmospheric horizon haze band for valley depth
        float haze = exp(-abs(dir.y) * 11.0);
        col = mix(col, mix(vec3(0.92, 0.78, 0.66), vec3(0.76, 0.72, 0.74), 0.35 * (1.0 - sunCos)), haze * 0.42);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const skyMesh = new THREE.Mesh(skyGeo, skyMat);
  skyMesh.frustumCulled = false;

  // Bake procedural sky into a PMREM HDR environment texture so car paint, ice ruts, and windows reflect it!
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  pmremGenerator.compileEquirectangularShader();
  const envScene = new THREE.Scene();
  const envSky = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 24), skyMat);
  envScene.add(envSky);

  // Subtle snowy ground bounce lobe inside env scene for crisp underside reflections
  const groundBounce = new THREE.Mesh(
    new THREE.CircleGeometry(48, 32),
    new THREE.MeshBasicMaterial({ color: 0x9aa6bc })
  );
  groundBounce.rotation.x = -Math.PI / 2;
  groundBounce.position.y = -4;
  envScene.add(groundBounce);

  const envRT = pmremGenerator.fromScene(envScene, 0.025);
  pmremGenerator.dispose();
  envSky.geometry.dispose();
  groundBounce.geometry.dispose();
  groundBounce.material.dispose();

  return {
    mesh: skyMesh,
    envMap: envRT.texture,
    update(time, cameraPos) {
      skyMat.uniforms.uTime.value = time;
      if (cameraPos) skyMesh.position.copy(cameraPos);
    },
    dispose() {
      skyGeo.dispose();
      skyMat.dispose();
      envRT.dispose();
    },
  };
}
