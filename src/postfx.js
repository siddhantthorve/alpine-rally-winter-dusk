import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

// Radial velocity-based speed Motion Blur shader (keeps center/car crisp while streaking trees & road edges!)
const MotionBlurShader = {
  uniforms: {
    tDiffuse: { value: null },
    uStrength: { value: 0.0 },
    uCenter: { value: new THREE.Vector2(0.5, 0.56) },
    uBoost: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uStrength;
    uniform vec2 uCenter;
    uniform float uBoost;
    varying vec2 vUv;

    void main() {
      if (uStrength < 0.002) {
        gl_FragColor = texture2D(tDiffuse, vUv);
        return;
      }

      vec2 delta = vUv - uCenter;
      float dist = length(delta);
      // Soft focus zone around the car & vanishing point so the vehicle stays razor-sharp
      float mask = smoothstep(0.14, 0.68, dist);
      // Extra lateral road-speed smear near lower corners
      float bottomBoost = smoothstep(0.52, 0.0, vUv.y) * 0.55;
      float blurAmt = uStrength * mask * (1.0 + bottomBoost);

      vec2 stepVec = delta * blurAmt * 0.085;
      vec3 acc = vec3(0.0);
      float wSum = 0.0;
      const int SAMPLES = 12;
      for (int i = 0; i < SAMPLES; i++) {
        float t = float(i) / float(SAMPLES - 1);
        float w = 1.0 - t * 0.55;
        vec2 suv = clamp(vUv - stepVec * t, 0.0, 1.0);
        acc += texture2D(tDiffuse, suv).rgb * w;
        wSum += w;
      }
      vec3 blurred = acc / wSum;

      // Very subtle high-speed lens chromatic split at extreme edges / boost
      float ca = (uStrength * 0.0022 + uBoost * 0.0032) * mask;
      if (ca > 0.0005) {
        vec2 caDir = normalize(delta + 1e-5) * ca;
        blurred.r = mix(blurred.r, texture2D(tDiffuse, clamp(vUv + caDir, 0.0, 1.0)).r, 0.55);
        blurred.b = mix(blurred.b, texture2D(tDiffuse, clamp(vUv - caDir, 0.0, 1.0)).b, 0.55);
      }

      gl_FragColor = vec4(blurred, 1.0);
    }
  `,
};

// Cinematic Film Color Grade Pass: ACES Filmic curve + Evening Split Tone + Vignette + Fine Film Grain
const FilmGradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uExposure: { value: 1.06 },
    uSpeed: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uExposure;
    uniform float uSpeed;
    varying vec2 vUv;

    vec3 acesFilm(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec3 col = texture2D(tDiffuse, vUv).rgb * uExposure;

      // ACES Filmic tone map for creamy sunset highlights & crisp snow latitude
      col = acesFilm(col);

      // Gentle cinematic S-curve contrast
      col = mix(col, col * col * (3.0 - 2.0 * col), 0.24);

      // Film split toning: cool glacial indigo-blue shadows + warm golden-peach evening highlights
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = vec3(0.90, 0.96, 1.12);
      vec3 highTint   = vec3(1.08, 1.01, 0.90);
      vec3 graded = col * mix(shadowTint, highTint, smoothstep(0.18, 0.78, luma));

      // Slightly rich rally saturation
      float gLuma = dot(graded, vec3(0.2126, 0.7152, 0.0722));
      graded = mix(vec3(gLuma), graded, 1.12);

      // Subtle lifted film blacks (nostalgic analog winter film look)
      graded = graded * 0.97 + vec3(0.015, 0.018, 0.026);

      // Cinematic edge vignette (deepens gently at top speed)
      vec2 vc = vUv - 0.5;
      float vig = 1.0 - dot(vc, vc) * (0.62 + uSpeed * 0.22);
      graded *= clamp(vig, 0.45, 1.0);

      // Very fine animated 35mm film grain
      float grain = (hash(vUv * 820.0 + fract(uTime * 17.3)) - 0.5) * 0.022;
      graded += grain;

      // Linear -> sRGB display encoding
      graded = pow(max(graded, 0.0), vec3(1.0 / 2.2));
      gl_FragColor = vec4(graded, 1.0);
    }
  `,
};

export function createPostFX(renderer, scene, camera, width, height) {
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));

  // Subtle HDR Bloom on evening sun disc, ice specular glints, spoiler sun flare, taillights
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(width, height),
    0.26, // strength
    0.58, // radius
    0.94  // threshold
  );
  composer.addPass(bloomPass);

  const motionBlurPass = new ShaderPass(MotionBlurShader);
  composer.addPass(motionBlurPass);

  const filmGradePass = new ShaderPass(FilmGradeShader);
  composer.addPass(filmGradePass);

  return {
    composer,
    bloomPass,
    motionBlurPass,
    filmGradePass,
    resize(w, h) {
      composer.setSize(w, h);
      bloomPass.setSize(w, h);
    },
    update(time, speedNorm, boostAmt) {
      motionBlurPass.uniforms.uStrength.value = Math.min(1.0, speedNorm * 0.85 + boostAmt * 0.38);
      motionBlurPass.uniforms.uBoost.value = boostAmt;
      filmGradePass.uniforms.uTime.value = time;
      filmGradePass.uniforms.uSpeed.value = speedNorm;
    },
  };
}
