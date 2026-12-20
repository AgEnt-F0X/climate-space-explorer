import { useEffect, useRef, useState } from 'react';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import * as THREE from 'three';

export interface SpaceScene3DProps {
  mode: 'city' | 'earth-sun' | 'asteroids' | 'csv';
  horizonMode: boolean;
  lat?: number;
  lon?: number;
  cityName?: string;
  cityDelta?: string;
  sunspotsActive?: boolean;
  introActive?: boolean;
  introKey?: number;
  onIntroFrame?: (progress: number) => void;
  onIntroComplete?: () => void;
  onSelectLocation?: (coords: { lat: number; lon: number }) => void;
}

const DEFAULT_LAT = 19.076;
const DEFAULT_LON = 72.877;
const DEFAULT_ZOOM = 5.4;
const MIN_ZOOM = 3.1;
const MAX_ZOOM = 9.0;
const EARTH_RADIUS = 1.45;
const INTRO_DURATION_MS = 6200;

const easeOutCubic = (t: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, t)), 3);
const easeInOutCubic = (t: number) => {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
const easeInQuad = (t: number) => {
  const x = Math.max(0, Math.min(1, t));
  return x * x;
};

function latLonToVec3(lat: number, lon: number, radius: number): THREE.Vector3 {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lon + 180) * (Math.PI / 180);
  return new THREE.Vector3(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta),
  );
}

function vec3ToLatLon(localPoint: THREE.Vector3): { lat: number; lon: number } {
  const v = localPoint.clone().normalize();
  const lat = 90 - Math.acos(THREE.MathUtils.clamp(v.y, -1, 1)) * (180 / Math.PI);
  const theta = Math.atan2(v.z, -v.x);
  let lon = theta * (180 / Math.PI) - 180;
  if (lon < -180) lon += 360;
  if (lon > 180) lon -= 360;
  return {
    lat: Math.round(lat * 100) / 100,
    lon: Math.round(lon * 100) / 100,
  };
}

function fmtCoordPair(lat: number, lon: number): string {
  return `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'} ${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'E' : 'W'}`;
}

function targetRotationFor(lat: number, lon: number): { x: number; y: number } {
  return {
    x: THREE.MathUtils.clamp(((lat * Math.PI) / 180) * 0.42, -0.55, 0.55),
    y: -(lon * Math.PI) / 180 - Math.PI / 2,
  };
}

// ─── OrbitWatch Linear-Light Photographic Earth Shader ───
const EARTH_VS = `
  varying vec2 vUv;
  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;
  void main() {
    vUv = uv;
    vNormalWorld = normalize(mat3(modelMatrix) * normal);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const EARTH_FS = `
  uniform sampler2D uDay;
  uniform sampler2D uClouds;
  uniform vec3 uSunDir;
  uniform vec3 uAtmColor;
  uniform float uHasClouds;
  uniform float uCloudIsAlpha;
  uniform float uCloudOffset;
  varying vec2 vUv;
  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;

  vec3 toLin(vec3 c) { return pow(max(c, vec3(0.0)), vec3(2.2)); }

  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 V = normalize(cameraPosition - vWorldPos);

    vec4 tex = texture2D(uDay, vUv);
    vec3 alb = toLin(tex.rgb);

    // Smooth ocean detection for subtle sun sheen
    float ocean = smoothstep(0.0, 0.14, tex.b - max(tex.r, tex.g) * 1.06 + 0.04);

    // Bright daylight wrap + crisp sunset terminator
    vec3 sun = normalize(uSunDir);
    float dg = dot(N, sun);
    float lit = clamp((dg + 0.22) / 1.22, 0.0, 1.0) * smoothstep(-0.15, 0.14, dg);

    // Clean cloud sampling: strictly alpha for PNG, strictly luminance (.r) for JPEG
    float cld = 0.0;
    float cs = 0.0;
    if (uHasClouds > 0.5) {
      vec2 cuv = vec2(vUv.x + uCloudOffset, vUv.y);
      vec4 cSample = texture2D(uClouds, cuv);
      float rawCloud = mix(cSample.r, cSample.a, uCloudIsAlpha);
      cld = smoothstep(0.14, 0.86, rawCloud) * 0.62;

      vec4 csSample = texture2D(uClouds, cuv + vec2(0.002, -0.001));
      float rawShadow = mix(csSample.r, csSample.a, uCloudIsAlpha);
      cs = smoothstep(0.18, 0.85, rawShadow) * 0.32;
    }

    vec3 col = alb * lit * (1.0 - cs);

    // Subtle ocean specular gleam (no blown-out white blob)
    vec3 Hh = normalize(sun + V);
    float nh = max(dot(N, Hh), 0.0);
    col += vec3(1.0, 0.95, 0.88) * ocean * (1.0 - cld * 0.9) * (pow(nh, 240.0) * 0.42 + pow(nh, 36.0) * 0.06) * lit;

    // Bright soft clouds
    col = mix(col, vec3(0.97, 0.98, 1.0) * (lit * 0.92 + 0.12), cld * 0.85);

    // Rayleigh blue atmosphere limb + warm sunset along terminator
    float mu = max(dot(N, V), 0.0);
    float fr = pow(1.0 - mu, 3.3);
    float dy = smoothstep(-0.22, 0.45, dg);
    vec3 tint = mix(vec3(1.0, 0.44, 0.18), uAtmColor, smoothstep(-0.02, 0.38, dg));
    col = mix(col, col * 0.68 + tint * lit * 0.52, fr * 0.72 * dy) + tint * fr * (dy * 0.34 + 0.10);

    // Lifted twilight fill on night side
    vec3 nightFill = alb * 0.12 * mix(vec3(0.28, 0.46, 0.8), uAtmColor, 0.35);
    col = col * 2.45 + nightFill;

    // Filmic exponential tone-mapping + gamma encode
    col = vec3(1.0) - exp(-col * 1.18);
    gl_FragColor = vec4(pow(col, vec3(1.0 / 2.2)), 1.0);
  }
`;

// OrbitWatch exponential outer atmospheric halo (brightens toward Sun, warms at terminator)
const HALO_VS = `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const HALO_FS = `
  uniform vec3 uSunDir;
  uniform vec3 uColor;
  uniform vec3 uCenter;
  uniform float uRadius;
  varying vec3 vWorldPos;
  void main() {
    vec3 relCam = cameraPosition - uCenter;
    vec3 dir = normalize(vWorldPos - cameraPosition);
    vec3 pc = relCam - dir * dot(relCam, dir);
    float b = length(pc) / uRadius;
    if (b < 0.995) discard;
    float H = 0.042;
    float e = exp(-(b - 1.0) / H);
    vec3 sun = normalize(uSunDir);
    float l = dot(normalize(pc), sun);
    float day = smoothstep(-0.35, 0.48, l);
    float fs = pow(max(dot(dir, sun), 0.0), 4.0);
    vec3 tint = mix(vec3(1.0, 0.45, 0.18), uColor, smoothstep(-0.05, 0.45, l));
    gl_FragColor = vec4(tint * e * (0.28 + day * 0.85 + fs * 1.1), clamp(e * 0.95, 0.0, 1.0));
  }
`;

// Cheap 2-octave procedural solar plasma shader for Earth × Sun centerpiece
const SUN_VERTEX = `
  varying vec3 vNormal;
  varying vec3 vPos;
  varying vec3 vViewDir;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    vPos = position;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const SUN_FRAG = `
  uniform float uTime;
  uniform float uBoost;
  uniform float uOpacity;
  varying vec3 vNormal;
  varying vec3 vPos;
  varying vec3 vViewDir;
  void main() {
    float n1 = sin(vPos.x * 9.0 + uTime * 1.4) * sin(vPos.y * 8.5 - uTime * 1.1) * sin(vPos.z * 8.0 + uTime * 0.9);
    float n2 = sin(vPos.x * 19.0 - uTime * 2.2) * cos(vPos.y * 17.0 + uTime * 1.7);
    float turb = 0.5 + 0.3 * n1 + 0.2 * n2;
    float rim = 1.0 - clamp(dot(normalize(vNormal), normalize(vViewDir)), 0.0, 1.0);
    vec3 core = vec3(1.0, 0.96, 0.88);
    vec3 mid = vec3(0.96, 0.62, 0.04);
    vec3 edge = vec3(0.92, 0.34, 0.05);
    vec3 col = mix(core, mid, smoothstep(0.25, 0.8, turb));
    col = mix(col, edge, pow(rim, 1.6));
    col += core * pow(rim, 4.0) * (0.65 + uBoost * 0.35);
    gl_FragColor = vec4(col * (1.0 + uBoost * 0.2), uOpacity);
  }
`;

function createProceduralEarthTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const ocean = ctx.createLinearGradient(0, 0, 0, 256);
    ocean.addColorStop(0, '#103c6e');
    ocean.addColorStop(0.5, '#0b2d56');
    ocean.addColorStop(1, '#103966');
    ctx.fillStyle = ocean;
    ctx.fillRect(0, 0, 512, 256);

    ctx.fillStyle = '#2d6a54';
    const blobs: [number, number, number, number, number][] = [
      [112, 74, 46, 26, -0.25],
      [140, 98, 22, 16, 0.3],
      [168, 166, 20, 38, 0.2],
      [272, 68, 24, 15, -0.1],
      [284, 134, 28, 40, -0.05],
      [356, 78, 66, 28, 0.08],
      [362, 118, 22, 22, 0.15],
      [428, 182, 22, 14, -0.12],
      [256, 246, 180, 10, 0],
      [205, 34, 24, 12, -0.2],
    ];
    for (const [bx, by, rx, ry, rot] of blobs) {
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// ─── Atmospheric Sky-to-Space Transition Shader (hides stars on land) ───
const SKY_VS = `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FS = `
  uniform float uAscent;
  uniform float uAlpha;
  varying vec3 vDir;
  void main() {
    float h = clamp(vDir.y * 0.5 + 0.5, 0.0, 1.0);

    vec3 dayZenith = vec3(0.14, 0.42, 0.78);
    vec3 dayMid = vec3(0.36, 0.66, 0.94);
    vec3 dayHorizon = vec3(0.84, 0.92, 0.99);

    vec3 stratZenith = vec3(0.02, 0.05, 0.14);
    vec3 stratMid = vec3(0.06, 0.16, 0.38);
    vec3 stratHorizon = vec3(0.24, 0.56, 0.88);

    vec3 spaceCol = vec3(0.043, 0.075, 0.133);

    float tStrat = smoothstep(0.08, 0.52, uAscent);
    float tSpace = smoothstep(0.45, 0.82, uAscent);

    vec3 zenith = mix(mix(dayZenith, stratZenith, tStrat), spaceCol, tSpace);
    vec3 mid = mix(mix(dayMid, stratMid, tStrat), spaceCol, tSpace);
    vec3 horizon = mix(mix(dayHorizon, stratHorizon, tStrat), vec3(0.07, 0.14, 0.28), tSpace);

    float upper = smoothstep(0.46, 0.92, h);
    float midBand = smoothstep(0.42, 0.66, h);
    vec3 col = mix(horizon, mid, midBand);
    col = mix(col, zenith, upper);

    vec3 sunDir = normalize(vec3(0.65, 0.18, -0.74));
    float sunGlow = pow(max(dot(normalize(vDir), sunDir), 0.0), 10.0) * (1.0 - tStrat) * 0.35;
    col += vec3(1.0, 0.88, 0.68) * sunGlow;

    gl_FragColor = vec4(col, uAlpha);
  }
`;

function createSoftPuffTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
    g.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    g.addColorStop(0.42, 'rgba(240, 246, 255, 0.55)');
    g.addColorStop(0.75, 'rgba(215, 232, 252, 0.18)');
    g.addColorStop(1, 'rgba(215, 232, 252, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

interface LaunchpadRig {
  group: THREE.Group;
  arms: THREE.Mesh[];
  smokeSprites: { sprite: THREE.Sprite; dirX: number; dirZ: number; speed: number; baseScale: number }[];
  fadeMats: THREE.Material[];
  geos: THREE.BufferGeometry[];
  mats: THREE.Material[];
}

function buildLaunchpadGroup(puffTex: THREE.CanvasTexture): LaunchpadRig {
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const fadeMats: THREE.Material[] = [];
  const group = new THREE.Group();

  // 1. Sunlit coastal terrain extending toward horizon
  const landGeo = new THREE.PlaneGeometry(58, 58, 36, 36);
  landGeo.rotateX(-Math.PI / 2);
  const pos = landGeo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cConcrete = new THREE.Color('#64748b');
  const cGrass = new THREE.Color('#3f6a4c');
  const cCoastal = new THREE.Color('#2c5244');
  const cRidge = new THREE.Color('#47657a');
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    let y = 0;
    if (r > 3.2) {
      const hillMask = Math.min(1, (r - 3.2) / 6.0);
      y =
        hillMask *
        (Math.sin(x * 0.22) * Math.cos(z * 0.19) * 0.65 +
          Math.sin((x + z) * 0.12) * 0.42 +
          Math.max(0, -z - 6) * 0.08);
    }
    pos.setY(i, y);

    if (r < 2.2) tmp.copy(cConcrete);
    else if (r < 11) tmp.copy(cGrass).lerp(cCoastal, (r - 2.2) / 8.8);
    else tmp.copy(cCoastal).lerp(cRidge, Math.min(1, (r - 11) / 14));
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }
  landGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  landGeo.computeVertexNormals();

  const landMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.04,
    transparent: true,
    opacity: 1,
  });
  const landMesh = new THREE.Mesh(landGeo, landMat);
  landMesh.position.y = -0.82;
  group.add(landMesh);
  geos.push(landGeo);
  mats.push(landMat);
  fadeMats.push(landMat);

  // 2. Raised concrete launch apron + recessed flame trench
  const padGeo = new THREE.CylinderGeometry(1.15, 1.38, 0.24, 8);
  const padMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.85,
    metalness: 0.08,
    transparent: true,
    opacity: 1,
  });
  const padMesh = new THREE.Mesh(padGeo, padMat);
  padMesh.position.y = -0.7;
  group.add(padMesh);
  geos.push(padGeo);
  mats.push(padMat);
  fadeMats.push(padMat);

  const trenchGeo = new THREE.BoxGeometry(0.46, 0.26, 1.6);
  const trenchMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.9,
    transparent: true,
    opacity: 1,
  });
  const trench = new THREE.Mesh(trenchGeo, trenchMat);
  trench.position.set(0, -0.68, 0);
  group.add(trench);
  geos.push(trenchGeo);
  mats.push(trenchMat);
  fadeMats.push(trenchMat);

  // 3. PortalGL-inspired Steel Umbilical Launch Tower
  const towerX = -0.44;
  const tPts: number[] = [];
  const half = 0.12;
  for (let i = 0; i <= 7; i++) {
    const y = -0.58 + i * 0.28;
    tPts.push(
      towerX - half, y, -half, towerX + half, y, -half,
      towerX + half, y, -half, towerX + half, y, half,
      towerX + half, y, half, towerX - half, y, half,
      towerX - half, y, half, towerX - half, y, -half,
    );
    if (i < 7) {
      const y2 = y + 0.28;
      tPts.push(
        towerX - half, y, half, towerX + half, y2, half,
        towerX + half, y, half, towerX - half, y2, half,
        towerX - half, y, -half, towerX + half, y2, -half,
        towerX + half, y, -half, towerX - half, y2, -half,
      );
    }
  }
  for (const [cx, cz] of [[-half, -half], [half, -half], [half, half], [-half, half]]) {
    tPts.push(towerX + cx, -0.58, cz, towerX + cx, -0.58 + 7 * 0.28, cz);
  }
  const towerGeo = new THREE.BufferGeometry();
  towerGeo.setAttribute('position', new THREE.Float32BufferAttribute(tPts, 3));
  const towerMat = new THREE.LineBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.85 });
  group.add(new THREE.LineSegments(towerGeo, towerMat));
  geos.push(towerGeo);
  mats.push(towerMat);
  fadeMats.push(towerMat);

  // 2 Retractable Umbilical Swing Arms
  const armGeo = new THREE.BoxGeometry(0.32, 0.028, 0.035);
  armGeo.translate(0.16, 0, 0);
  const armMat = new THREE.MeshStandardMaterial({
    color: 0xd93829,
    roughness: 0.45,
    metalness: 0.35,
    transparent: true,
    opacity: 1,
  });
  const arms: THREE.Mesh[] = [];
  for (const ay of [0.22, 0.72]) {
    const arm = new THREE.Mesh(armGeo, armMat);
    arm.position.set(towerX + half, ay, 0);
    group.add(arm);
    arms.push(arm);
  }
  geos.push(armGeo);
  mats.push(armMat);
  fadeMats.push(armMat);

  // 4. Billowing launch exhaust smoke/steam sprites
  const smokeSprites: LaunchpadRig['smokeSprites'] = [];
  for (let i = 0; i < 24; i++) {
    const angle = (i / 24) * Math.PI * 2 + (i % 3) * 0.2;
    const sMat = new THREE.SpriteMaterial({
      map: puffTex,
      color: i % 4 === 0 ? 0xffedd5 : 0xf1f5f9,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const sp = new THREE.Sprite(sMat);
    sp.position.set(Math.cos(angle) * 0.18, -0.52, Math.sin(angle) * 0.18);
    group.add(sp);
    mats.push(sMat);
    smokeSprites.push({
      sprite: sp,
      dirX: Math.cos(angle),
      dirZ: Math.sin(angle),
      speed: 0.9 + (i % 5) * 0.35,
      baseScale: 0.55 + (i % 4) * 0.22,
    });
  }

  return { group, arms, smokeSprites, fadeMats, geos, mats };
}

interface AscentCloudsRig {
  group: THREE.Group;
  items: { sprite: THREE.Sprite; baseX: number; baseY: number; baseZ: number; speed: number; maxOpacity: number }[];
  mats: THREE.Material[];
}

function buildAscentClouds(puffTex: THREE.CanvasTexture): AscentCloudsRig {
  const group = new THREE.Group();
  const items: AscentCloudsRig['items'] = [];
  const mats: THREE.Material[] = [];

  for (let i = 0; i < 24; i++) {
    // Keep a clear corridor around x = 0, z = 0 so the rocket stays sharply visible
    const side = i % 2 === 0 ? -1 : 1;
    const baseX = side * (1.25 + ((i * 7) % 10) * 0.42);
    const baseY = 2.6 + (i / 24) * 5.2;
    const baseZ = -4.5 + ((i * 11) % 10) * 0.67;
    const scale = 1.6 + (i % 4) * 0.7;
    const maxOpacity = 0.42 + (i % 3) * 0.14;

    const mat = new THREE.SpriteMaterial({
      map: puffTex,
      color: i % 3 === 0 ? 0xf8fafc : 0xe0f2fe,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const sp = new THREE.Sprite(mat);
    sp.position.set(baseX, baseY, baseZ);
    sp.scale.set(scale * 1.45, scale * 0.85, 1);
    group.add(sp);
    mats.push(mat);
    items.push({ sprite: sp, baseX, baseY, baseZ, speed: 0.82 + (i % 5) * 0.12, maxOpacity });
  }

  return { group, items, mats };
}

function createRocketRollTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#eef4fc';
    ctx.fillRect(0, 0, 256, 256);
    // Bold PortalGL crimson upper Stage 1 tank band
    ctx.fillStyle = '#d93829';
    ctx.fillRect(0, 48, 256, 36);
    // Crisp dark NASA-style roll-pattern blocks
    ctx.fillStyle = '#111c30';
    ctx.fillRect(0, 14, 128, 26);
    ctx.fillRect(128, 102, 128, 36);
    ctx.fillRect(0, 196, 256, 22);
    ctx.fillStyle = '#5cc8ff';
    ctx.fillRect(0, 88, 256, 6);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createGlowTexture(innerHex: string, midHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 64);
    grad.addColorStop(0, innerHex);
    grad.addColorStop(0.35, midHex);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

function buildOrbitEllipse(
  rx: number,
  rz: number,
  tiltX: number,
  tiltZ: number,
  color: number,
  opacity: number,
  dashed = false,
): { obj: THREE.LineLoop; points: THREE.Vector3[] } {
  const segments = 160;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * rx, 0, Math.sin(a) * rz));
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = dashed
    ? new THREE.LineDashedMaterial({ color, transparent: true, opacity, dashSize: 0.12, gapSize: 0.09 })
    : new THREE.LineBasicMaterial({ color, transparent: true, opacity });
  const loop = new THREE.LineLoop(geo, mat);
  if (dashed) loop.computeLineDistances();
  loop.rotation.x = tiltX;
  loop.rotation.z = tiltZ;
  return { obj: loop, points: pts };
}

interface RocketRig {
  root: THREE.Group;
  stage1: THREE.Group;
  stage2: THREE.Group;
  plume1: THREE.Mesh;
  plume2: THREE.Mesh;
  sepFlashMat: THREE.SpriteMaterial;
  stage1Mats: THREE.MeshStandardMaterial[];
  geos: THREE.BufferGeometry[];
  mats: THREE.Material[];
  rollTex: THREE.CanvasTexture;
}

function buildRocketGroup(puffTex: THREE.CanvasTexture): RocketRig {
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const stage1Mats: THREE.MeshStandardMaterial[] = [];

  const root = new THREE.Group();
  const stage1 = new THREE.Group();
  const stage2 = new THREE.Group();
  root.add(stage1);
  root.add(stage2);

  const rollTex = createRocketRollTexture();

  const s1Geo = new THREE.CylinderGeometry(0.11, 0.12, 1.05, 24);
  const s1Mat = new THREE.MeshStandardMaterial({
    map: rollTex,
    roughness: 0.45,
    metalness: 0.18,
    transparent: true,
    opacity: 1,
  });
  stage1.add(new THREE.Mesh(s1Geo, s1Mat));
  geos.push(s1Geo);
  mats.push(s1Mat);
  stage1Mats.push(s1Mat);

  const collarGeo = new THREE.CylinderGeometry(0.106, 0.112, 0.14, 24);
  const collarMat = new THREE.MeshStandardMaterial({
    color: 0x172640,
    roughness: 0.35,
    metalness: 0.72,
    transparent: true,
    opacity: 1,
  });
  const collar = new THREE.Mesh(collarGeo, collarMat);
  collar.position.y = 0.57;
  stage1.add(collar);
  geos.push(collarGeo);
  mats.push(collarMat);
  stage1Mats.push(collarMat);

  const finGeo = new THREE.BoxGeometry(0.02, 0.3, 0.16);
  geos.push(finGeo);
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(finGeo, collarMat);
    const angle = (i * Math.PI) / 2;
    fin.position.set(Math.sin(angle) * 0.145, -0.37, Math.cos(angle) * 0.145);
    fin.rotation.y = angle;
    stage1.add(fin);
  }

  const bellGeo = new THREE.ConeGeometry(0.042, 0.12, 12, 1, true);
  geos.push(bellGeo);
  for (let i = 0; i < 3; i++) {
    const bell = new THREE.Mesh(bellGeo, collarMat);
    const a = (i / 3) * Math.PI * 2;
    bell.position.set(Math.cos(a) * 0.052, -0.56, Math.sin(a) * 0.052);
    stage1.add(bell);
  }

  const p1Geo = new THREE.ConeGeometry(0.11, 0.78, 16);
  p1Geo.translate(0, -0.39, 0);
  const p1Mat = new THREE.MeshBasicMaterial({
    color: 0xffb347,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
  });
  const plume1 = new THREE.Mesh(p1Geo, p1Mat);
  plume1.rotation.x = Math.PI;
  plume1.position.y = -0.58;
  // Blazing white-hot inner core flame
  const p1CoreMat = new THREE.MeshBasicMaterial({
    color: 0xfffbeb,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  });
  const p1Core = new THREE.Mesh(p1Geo, p1CoreMat);
  p1Core.scale.setScalar(0.55);
  plume1.add(p1Core);
  stage1.add(plume1);
  geos.push(p1Geo);
  mats.push(p1Mat, p1CoreMat);

  const s2Geo = new THREE.CylinderGeometry(0.095, 0.102, 0.44, 24);
  const s2Mat = new THREE.MeshStandardMaterial({
    color: 0xeef4fc,
    roughness: 0.4,
    metalness: 0.25,
  });
  const s2Body = new THREE.Mesh(s2Geo, s2Mat);
  s2Body.position.y = 0.86;
  stage2.add(s2Body);
  geos.push(s2Geo);
  mats.push(s2Mat);

  const bandGeo = new THREE.CylinderGeometry(0.097, 0.097, 0.06, 24);
  const bandMat = new THREE.MeshBasicMaterial({ color: 0x5cc8ff });
  const band = new THREE.Mesh(bandGeo, bandMat);
  band.position.y = 0.92;
  stage2.add(band);
  geos.push(bandGeo);
  mats.push(bandMat);

  const coneGeo = new THREE.ConeGeometry(0.096, 0.34, 24);
  const cone = new THREE.Mesh(coneGeo, s2Mat);
  cone.position.y = 1.25;
  stage2.add(cone);
  geos.push(coneGeo);

  const p2Geo = new THREE.ConeGeometry(0.075, 0.65, 16);
  p2Geo.translate(0, -0.325, 0);
  const p2Mat = new THREE.MeshBasicMaterial({
    color: 0x7dd6ff,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  const plume2 = new THREE.Mesh(p2Geo, p2Mat);
  plume2.rotation.x = Math.PI;
  plume2.position.y = 0.63;
  plume2.scale.set(0, 0, 0);
  // White-cyan inner core for vacuum thruster
  const p2CoreMat = new THREE.MeshBasicMaterial({
    color: 0xe0f2fe,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  });
  const p2Core = new THREE.Mesh(p2Geo, p2CoreMat);
  p2Core.scale.setScalar(0.5);
  plume2.add(p2Core);
  stage2.add(plume2);
  geos.push(p2Geo);
  mats.push(p2Mat, p2CoreMat);

  // Brief Stage Separation flash sprite at interstage (y = 0.62)
  const sepFlashMat = new THREE.SpriteMaterial({
    map: puffTex,
    color: 0xfffbeb,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const sepFlash = new THREE.Sprite(sepFlashMat);
  sepFlash.position.y = 0.62;
  sepFlash.scale.set(1.15, 1.15, 1);
  root.add(sepFlash);
  mats.push(sepFlashMat);

  return { root, stage1, stage2, plume1, plume2, sepFlashMat, stage1Mats, geos, mats, rollTex };
}

function buildSatellite(): {
  group: THREE.Group;
  beaconMat: THREE.MeshBasicMaterial;
  geos: THREE.BufferGeometry[];
  mats: THREE.Material[];
} {
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const group = new THREE.Group();

  const busGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.068, 6);
  const busMat = new THREE.MeshStandardMaterial({ color: 0xeef4fc, metalness: 0.85, roughness: 0.25 });
  group.add(new THREE.Mesh(busGeo, busMat));
  geos.push(busGeo);
  mats.push(busMat);

  const wingGeo = new THREE.BoxGeometry(0.16, 0.004, 0.042);
  const wingMat = new THREE.MeshStandardMaterial({
    color: 0x2563eb,
    metalness: 0.6,
    roughness: 0.25,
    emissive: 0x1e3a8a,
    emissiveIntensity: 0.5,
  });
  const leftWing = new THREE.Mesh(wingGeo, wingMat);
  leftWing.position.x = -0.11;
  const rightWing = new THREE.Mesh(wingGeo, wingMat);
  rightWing.position.x = 0.11;
  group.add(leftWing, rightWing);
  geos.push(wingGeo);
  mats.push(wingMat);

  const beaconGeo = new THREE.SphereGeometry(0.014, 10, 10);
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0x5cc8ff });
  const beacon = new THREE.Mesh(beaconGeo, beaconMat);
  beacon.position.y = 0.045;
  group.add(beacon);
  geos.push(beaconGeo);
  mats.push(beaconMat);

  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.04, 0, 0, -0.28], 3));
  const trailMat = new THREE.LineBasicMaterial({ color: 0x5cc8ff, transparent: true, opacity: 0.55 });
  group.add(new THREE.Line(trailGeo, trailMat));
  geos.push(trailGeo);
  mats.push(trailMat);

  return { group, beaconMat, geos, mats };
}

function FallbackBackdrop({ mode, horizonMode }: { mode: SpaceScene3DProps['mode']; horizonMode: boolean }) {
  const accent =
    mode === 'earth-sun'
      ? 'rgba(255, 179, 71, 0.28)'
      : mode === 'asteroids'
        ? 'rgba(255, 122, 122, 0.26)'
        : mode === 'csv'
          ? 'rgba(91, 227, 160, 0.25)'
          : 'rgba(92, 200, 255, 0.32)';

  return (
    <div className="fixed inset-0 z-0 overflow-hidden pointer-events-none select-none" aria-hidden="true">
      <div
        className="absolute left-1/2 -translate-x-1/2 rounded-full transition-all duration-700"
        style={{
          width: horizonMode ? '140vw' : 'min(52vmin, 460px)',
          height: horizonMode ? '140vw' : 'min(52vmin, 460px)',
          bottom: horizonMode ? '-114vw' : '52%',
          transform: horizonMode ? 'translateX(-50%)' : 'translate(-50%, 50%)',
          background: 'radial-gradient(circle at 38% 28%, #1e5b9e 0%, #0d2b52 45%, #0b1322 72%)',
          boxShadow: `0 0 90px 10px ${accent}, inset 0 2px 32px rgba(92,200,255,0.55)`,
          border: '1px solid rgba(186,210,245,0.28)',
        }}
      />
    </div>
  );
}

export default function SpaceScene3D(props: SpaceScene3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef<SpaceScene3DProps>(props);
  propsRef.current = props;

  const leaderRef = useRef<HTMLDivElement>(null);
  const leaderNameRef = useRef<HTMLSpanElement>(null);
  const leaderMetaRef = useRef<HTMLSpanElement>(null);
  const cursorHudRef = useRef<HTMLDivElement>(null);
  const cursorTextRef = useRef<HTMLSpanElement>(null);

  const targetZoomRef = useRef(DEFAULT_ZOOM);
  const triggerStaticRenderRef = useRef<(() => void) | null>(null);
  const startIntroRef = useRef<(() => void) | null>(null);
  const finishIntroRef = useRef<(() => void) | null>(null);
  const resetViewRef = useRef<(() => void) | null>(null);

  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    if (leaderNameRef.current) {
      leaderNameRef.current.textContent = (props.cityName ?? 'Mumbai').split(',')[0];
    }
    if (leaderMetaRef.current) {
      const coord = fmtCoordPair(props.lat ?? DEFAULT_LAT, props.lon ?? DEFAULT_LON);
      leaderMetaRef.current.textContent = props.cityDelta ? `${coord} · ${props.cityDelta}` : coord;
    }
    triggerStaticRenderRef.current?.();
  }, [props.mode, props.horizonMode, props.lat, props.lon, props.cityName, props.cityDelta, props.sunspotsActive]);

  useEffect(() => {
    if (props.introActive) {
      startIntroRef.current?.();
    } else {
      finishIntroRef.current?.();
    }
  }, [props.introActive, props.introKey]);

  const adjustZoom = (delta: number) => {
    targetZoomRef.current = THREE.MathUtils.clamp(targetZoomRef.current + delta, MIN_ZOOM, MAX_ZOOM);
    triggerStaticRenderRef.current?.();
  };

  const resetZoom = () => {
    targetZoomRef.current = DEFAULT_ZOOM;
    resetViewRef.current?.();
    triggerStaticRenderRef.current?.();
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    container.innerHTML = '';

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.style.userSelect = 'none';
    renderer.domElement.draggable = false;
    container.appendChild(renderer.domElement);

    const onContextLost = (event: Event) => {
      event.preventDefault();
      setWebglFailed(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(
      42,
      (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight),
      0.1,
      100,
    );
    camera.position.set(0, 0, DEFAULT_ZOOM);

    // Bright lighting for rocket, satellite, and metallic geometry
    const hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x0b1322, 0.9);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff8e7, 2.8);
    sunLight.position.set(6, 3.0, 5);
    scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight(0x5cc8ff, 1.15);
    rimLight.position.set(-5, -1.5, -4);
    scene.add(rimLight);

    // Crisp Starfield
    const starCount = 1400;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const r = 18 + Math.random() * 30;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPositions[i * 3 + 1] = r * Math.cos(phi);
      starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const starMat = new THREE.PointsMaterial({
      color: 0xdbeafe,
      size: 1.5,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const stars = new THREE.Points(starGeo, starMat);
    scene.add(stars);

    // Subtle rising atmosphere streaks for launch phase 2
    const warpCount = 120;
    const warpPos = new Float32Array(warpCount * 6);
    const warpSpeeds = new Float32Array(warpCount);
    for (let i = 0; i < warpCount; i++) {
      const x = (Math.random() - 0.5) * 9;
      const y = (Math.random() - 0.5) * 10;
      const z = -2 + Math.random() * 4;
      warpSpeeds[i] = 10 + Math.random() * 14;
      warpPos[i * 6] = x;
      warpPos[i * 6 + 1] = y;
      warpPos[i * 6 + 2] = z;
      warpPos[i * 6 + 3] = x;
      warpPos[i * 6 + 4] = y + 0.65;
      warpPos[i * 6 + 5] = z;
    }
    const warpGeo = new THREE.BufferGeometry();
    warpGeo.setAttribute('position', new THREE.BufferAttribute(warpPos, 3));
    const warpMat = new THREE.LineBasicMaterial({
      color: 0xbae6fd,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const warpLines = new THREE.LineSegments(warpGeo, warpMat);
    warpLines.visible = false;
    scene.add(warpLines);

    // Soft Puff Texture + Atmospheric Sky Dome + Land Launchpad + 3D Ascent Clouds
    const puffTex = createSoftPuffTexture();

    const skyGeo = new THREE.SphereGeometry(42, 32, 24);
    const skyUniforms = { uAscent: { value: 0 }, uAlpha: { value: 1 } };
    const skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VS,
      fragmentShader: SKY_FS,
      uniforms: skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      transparent: true,
    });
    const skyDome = new THREE.Mesh(skyGeo, skyMat);
    skyDome.renderOrder = -10;
    skyDome.visible = false;
    scene.add(skyDome);

    const pad = buildLaunchpadGroup(puffTex);
    pad.group.visible = false;
    scene.add(pad.group);

    const ascentClouds = buildAscentClouds(puffTex);
    ascentClouds.group.visible = false;
    scene.add(ascentClouds.group);

    // Rocket Launch Assembly (no standalone gantry — launch tower lives in padGroup)
    const rocket = buildRocketGroup(puffTex);
    rocket.root.visible = false;
    scene.add(rocket.root);

    // ─── Earth Group (OrbitWatch Photographic Shader + Single Exponential Halo) ───
    const earthGroup = new THREE.Group();
    earthGroup.position.set(0, 0.22, 0);
    scene.add(earthGroup);

    const earthSpinner = new THREE.Group();
    earthGroup.add(earthSpinner);

    const initialRot = targetRotationFor(propsRef.current.lat ?? DEFAULT_LAT, propsRef.current.lon ?? DEFAULT_LON);
    earthSpinner.rotation.set(initialRot.x, initialRot.y, 0);

    const proceduralTex = createProceduralEarthTexture();
    let loadedRealTex: THREE.Texture | null = null;
    let loadedCloudTex: THREE.Texture | null = null;

    const sunDirVec = new THREE.Vector3(0.72, 0.36, 0.6).normalize();
    const earthUniforms = {
      uDay: { value: proceduralTex as THREE.Texture },
      uClouds: { value: proceduralTex as THREE.Texture },
      uSunDir: { value: sunDirVec },
      uAtmColor: { value: new THREE.Color(0x5cc8ff) },
      uHasClouds: { value: 0 },
      uCloudIsAlpha: { value: 0 },
      uCloudOffset: { value: 0 },
    };

    const earthGeo = new THREE.SphereGeometry(EARTH_RADIUS, 72, 72);
    const earthMat = new THREE.ShaderMaterial({
      vertexShader: EARTH_VS,
      fragmentShader: EARTH_FS,
      uniforms: earthUniforms,
    });
    const earthMesh = new THREE.Mesh(earthGeo, earthMat);
    earthSpinner.add(earthMesh);

    const haloUniforms = {
      uSunDir: { value: sunDirVec },
      uColor: { value: new THREE.Color(0x5cc8ff) },
      uCenter: { value: earthGroup.position.clone() },
      uRadius: { value: EARTH_RADIUS },
    };
    const haloGeo = new THREE.SphereGeometry(EARTH_RADIUS * 1.24, 64, 64);
    const haloMat = new THREE.ShaderMaterial({
      vertexShader: HALO_VS,
      fragmentShader: HALO_FS,
      uniforms: haloUniforms,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
    });
    earthGroup.add(new THREE.Mesh(haloGeo, haloMat));

    // Async real Earth + Cloud texture swaps with crisp trilinear mipmapping & max anisotropy
    const loader = new THREE.TextureLoader();
    const maxAniso = Math.min(16, renderer.capabilities.getMaxAnisotropy());
    const configureTexture = (tex: THREE.Texture) => {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.anisotropy = maxAniso;
      tex.generateMipmaps = true;
      tex.needsUpdate = true;
    };
    let disposed = false;
    loader.load(
      '/textures/earth-day.jpg',
      (tex) => {
        if (disposed) { tex.dispose(); return; }
        configureTexture(tex);
        loadedRealTex = tex;
        earthUniforms.uDay.value = tex;
        if (prefersReduced) renderer.render(scene, camera);
      },
      undefined,
      () => {},
    );
    loader.load(
      '/textures/earth-clouds.jpg',
      (tex) => {
        if (disposed) { tex.dispose(); return; }
        configureTexture(tex);
        loadedCloudTex = tex;
        earthUniforms.uClouds.value = tex;
        earthUniforms.uCloudIsAlpha.value = 0;
        earthUniforms.uHasClouds.value = 1;
        if (prefersReduced) renderer.render(scene, camera);
      },
      undefined,
      () => {
        // Fallback to alpha-channel PNG if JPEG unavailable
        loader.load(
          '/textures/earth-clouds.png',
          (tex) => {
            if (disposed) { tex.dispose(); return; }
            configureTexture(tex);
            loadedCloudTex = tex;
            earthUniforms.uClouds.value = tex;
            earthUniforms.uCloudIsAlpha.value = 1;
            earthUniforms.uHasClouds.value = 1;
            if (prefersReduced) renderer.render(scene, camera);
          },
          undefined,
          () => {},
        );
      },
    );

    // ─── Crisp 3D Aerospace Target Reticle ───
    const reticleGroup = new THREE.Group();
    const coreDotGeo = new THREE.SphereGeometry(0.022, 16, 16);
    const coreDotMat = new THREE.MeshBasicMaterial({ color: 0xeef4fc });
    reticleGroup.add(new THREE.Mesh(coreDotGeo, coreDotMat));

    const ringInnerGeo = new THREE.RingGeometry(0.045, 0.052, 32);
    const ringInnerMat = new THREE.MeshBasicMaterial({
      color: 0x5cc8ff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    const ringInner = new THREE.Mesh(ringInnerGeo, ringInnerMat);
    reticleGroup.add(ringInner);

    const ringOuterGeo = new THREE.RingGeometry(0.08, 0.085, 48);
    const ringOuterMat = new THREE.MeshBasicMaterial({
      color: 0x5be3a0,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const ringOuter = new THREE.Mesh(ringOuterGeo, ringOuterMat);
    reticleGroup.add(ringOuter);

    const tickGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0.005),
      new THREE.Vector3(0, 0, 0.14),
    ]);
    const tickMat = new THREE.LineBasicMaterial({ color: 0x5cc8ff, transparent: true, opacity: 0.9 });
    reticleGroup.add(new THREE.Line(tickGeo, tickMat));
    earthSpinner.add(reticleGroup);

    // Secondary hover surface ring
    const hoverRingGeo = new THREE.RingGeometry(0.036, 0.043, 28);
    const hoverRingMat = new THREE.MeshBasicMaterial({
      color: 0x5cc8ff,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const hoverRing = new THREE.Mesh(hoverRingGeo, hoverRingMat);
    hoverRing.visible = false;
    earthSpinner.add(hoverRing);

    const positionReticle = (lat: number, lon: number) => {
      const pos = latLonToVec3(lat, lon, EARTH_RADIUS + 0.022);
      reticleGroup.position.copy(pos);
      reticleGroup.lookAt(pos.clone().multiplyScalar(2));
    };
    positionReticle(propsRef.current.lat ?? DEFAULT_LAT, propsRef.current.lon ?? DEFAULT_LON);

    // ─── Orbital Climate Sentinel Satellite ───
    const sat = buildSatellite();
    earthGroup.add(sat.group);
    const satOrbit = buildOrbitEllipse(1.88, 1.74, 0.42, -0.24, 0x5cc8ff, 0.36, false);
    earthGroup.add(satOrbit.obj);

    const createdGeos: THREE.BufferGeometry[] = [
      starGeo, warpGeo, skyGeo, earthGeo, haloGeo,
      coreDotGeo, ringInnerGeo, ringOuterGeo, tickGeo, hoverRingGeo,
      satOrbit.obj.geometry, ...pad.geos, ...rocket.geos, ...sat.geos,
    ];
    const createdMats: THREE.Material[] = [
      starMat, warpMat, skyMat, earthMat, haloMat,
      coreDotMat, ringInnerMat, ringOuterMat, tickMat, hoverRingMat,
      satOrbit.obj.material as THREE.Material, ...pad.mats, ...ascentClouds.mats, ...rocket.mats, ...sat.mats,
    ];

    const ambientOrbit = buildOrbitEllipse(2.38, 1.92, -0.44, 0.34, 0x5be3a0, 0.45, false);
    earthGroup.add(ambientOrbit.obj);
    createdGeos.push(ambientOrbit.obj.geometry);
    createdMats.push(ambientOrbit.obj.material as THREE.Material);

    const nodeGeo = new THREE.SphereGeometry(0.026, 12, 12);
    createdGeos.push(nodeGeo);
    const ambientNodeMat = new THREE.MeshBasicMaterial({ color: 0x5be3a0 });
    createdMats.push(ambientNodeMat);
    const ambientNode = new THREE.Mesh(nodeGeo, ambientNodeMat);
    ambientOrbit.obj.add(ambientNode);

    // ─── Solar Plasma Centerpiece (earth-sun mode) ───
    const sunGroup = new THREE.Group();
    sunGroup.position.set(2.9, 1.38, -2.2);
    sunGroup.visible = false;
    scene.add(sunGroup);

    const sunUniforms = { uTime: { value: 0 }, uBoost: { value: 0.4 }, uOpacity: { value: 0 } };
    const sunGeo = new THREE.SphereGeometry(0.5, 40, 40);
    const sunMat = new THREE.ShaderMaterial({
      vertexShader: SUN_VERTEX,
      fragmentShader: SUN_FRAG,
      uniforms: sunUniforms,
      transparent: true,
    });
    sunGroup.add(new THREE.Mesh(sunGeo, sunMat));
    createdGeos.push(sunGeo);
    createdMats.push(sunMat);

    const sunGlowTex = createGlowTexture('rgba(255, 240, 180, 0.95)', 'rgba(245, 158, 11, 0.38)');
    const sunGlowMat = new THREE.SpriteMaterial({
      map: sunGlowTex,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      opacity: 0.92,
    });
    const sunGlow = new THREE.Sprite(sunGlowMat);
    sunGlow.scale.set(2.9, 2.9, 1);
    sunGroup.add(sunGlow);
    createdMats.push(sunGlowMat);

    const windCount = 180;
    const windPos = new Float32Array(windCount * 3);
    const windPhase = new Float32Array(windCount);
    for (let i = 0; i < windCount; i++) windPhase[i] = Math.random();
    const windGeo = new THREE.BufferGeometry();
    windGeo.setAttribute('position', new THREE.BufferAttribute(windPos, 3));
    const windMat = new THREE.PointsMaterial({
      color: 0xffb347,
      size: 0.045,
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const solarWind = new THREE.Points(windGeo, windMat);
    solarWind.visible = false;
    scene.add(solarWind);
    createdGeos.push(windGeo);
    createdMats.push(windMat);

    // ─── Asteroid Orbital Radar (asteroids mode) ───
    const asteroidGroup = new THREE.Group();
    asteroidGroup.visible = false;
    earthGroup.add(asteroidGroup);

    const lunarRing = buildOrbitEllipse(2.15, 2.15, 0.28, -0.1, 0x9eb3d1, 0.48, true);
    asteroidGroup.add(lunarRing.obj);
    createdGeos.push(lunarRing.obj.geometry);
    const lunarRingMat = lunarRing.obj.material as THREE.LineDashedMaterial;
    createdMats.push(lunarRingMat);

    const asteroidSpecs = [
      { rx: 2.52, rz: 1.88, tiltX: 0.56, tiltZ: 0.34, color: 0xff7a7a, speed: 0.46, phase: 0.2 },
      { rx: 2.82, rz: 2.02, tiltX: -0.48, tiltZ: 0.65, color: 0x5cc8ff, speed: 0.28, phase: 2.1 },
      { rx: 2.6, rz: 2.18, tiltX: 0.9, tiltZ: -0.42, color: 0xff7a7a, speed: 0.36, phase: 4.3 },
      { rx: 2.28, rz: 1.98, tiltX: -0.78, tiltZ: -0.35, color: 0x5cc8ff, speed: 0.31, phase: 1.4 },
    ];
    const asteroidDots: { mesh: THREE.Mesh; points: THREE.Vector3[]; speed: number; phase: number }[] = [];
    const asteroidLineMats: THREE.LineBasicMaterial[] = [];
    const asteroidDotMats: THREE.MeshBasicMaterial[] = [];

    for (const spec of asteroidSpecs) {
      const orb = buildOrbitEllipse(spec.rx, spec.rz, spec.tiltX, spec.tiltZ, spec.color, 0.65, false);
      asteroidGroup.add(orb.obj);
      createdGeos.push(orb.obj.geometry);
      const lineMat = orb.obj.material as THREE.LineBasicMaterial;
      asteroidLineMats.push(lineMat);
      createdMats.push(lineMat);

      const dotMat = new THREE.MeshBasicMaterial({ color: spec.color, transparent: true, opacity: 1 });
      asteroidDotMats.push(dotMat);
      createdMats.push(dotMat);
      const dot = new THREE.Mesh(nodeGeo, dotMat);
      orb.obj.add(dot);
      asteroidDots.push({ mesh: dot, points: orb.points, speed: spec.speed, phase: spec.phase });
    }

    // ─── CSV Hologram Shell (csv mode) ───
    const csvGroup = new THREE.Group();
    csvGroup.visible = false;
    earthGroup.add(csvGroup);

    const wireGeo = new THREE.IcosahedronGeometry(EARTH_RADIUS * 1.15, 2);
    const wireMat = new THREE.MeshBasicMaterial({
      color: 0x5be3a0,
      wireframe: true,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
    });
    const wireMesh = new THREE.Mesh(wireGeo, wireMat);
    csvGroup.add(wireMesh);
    createdGeos.push(wireGeo);
    createdMats.push(wireMat);

    // ─── Intro State ───
    let introRunning = Boolean(propsRef.current.introActive && !prefersReduced);
    let introStartMs = performance.now();

    startIntroRef.current = () => {
      if (prefersReduced) {
        propsRef.current.onIntroComplete?.();
        return;
      }
      introRunning = true;
      introStartMs = performance.now();
      earthGroup.visible = false;
      pad.group.visible = true;
      skyDome.visible = true;
      skyUniforms.uAscent.value = 0;
      skyUniforms.uAlpha.value = 1;
      stars.visible = false;
      ascentClouds.group.visible = false;
      rocket.root.visible = true;
      rocket.stage1.visible = true;
      rocket.stage1.position.set(0, 0, 0);
      rocket.stage1.rotation.set(0, 0, 0);
      rocket.stage2.position.set(0, 0, 0);
      rocket.stage2.rotation.set(0, 0, 0);
      rocket.plume2.scale.set(0, 0, 0);
      rocket.sepFlashMat.opacity = 0;
      for (const m of rocket.stage1Mats) m.opacity = 1;
      warpLines.visible = false;
      warpMat.opacity = 0;
    };

    finishIntroRef.current = () => {
      if (!introRunning) return;
      introRunning = false;
      skyDome.visible = false;
      pad.group.visible = false;
      ascentClouds.group.visible = false;
      rocket.root.visible = false;
      rocket.stage1.visible = true;
      rocket.sepFlashMat.opacity = 0;
      warpLines.visible = false;
      warpMat.opacity = 0;
      stars.visible = true;
      starMat.opacity = 0.85;
      earthGroup.visible = true;
      earthGroup.scale.setScalar(1);
      earthGroup.position.set(0, propsRef.current.horizonMode ? -2.35 : 0.22, 0);
      haloUniforms.uCenter.value.copy(earthGroup.position);
      haloUniforms.uRadius.value = EARTH_RADIUS;
      camera.position.set(0, 0, propsRef.current.horizonMode ? 5.2 : targetZoomRef.current);
      camera.lookAt(0, 0, 0);
    };

    // ─── Interaction: Smooth Drag-to-Orbit with Inertia (yields immediately to user) ───
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const projVec = new THREE.Vector3();
    const pinNormal = new THREE.Vector3();
    const camDir = new THREE.Vector3();

    let isDragging = false;
    let dragStartX = 0;
    let dragStartY = 0;
    let downTime = 0;
    let lastX = 0;
    let lastY = 0;
    let velX = 0;
    let velY = 0;
    let lastHoverTime = 0;
    let focusTarget: { x: number; y: number } | null = null;
    let lastLat = propsRef.current.lat ?? DEFAULT_LAT;
    let lastLon = propsRef.current.lon ?? DEFAULT_LON;

    // B1: Subtle real-time cursor parallax state
    let mouseNormX = 0;
    let mouseNormY = 0;
    let smoothMouseX = 0;
    let smoothMouseY = 0;

    // B2: Choreographed dataset-switch camera pulse & layer cross-fade state
    let prevMode: SpaceScene3DProps['mode'] = propsRef.current.mode;
    let modePulseStartMs = -1;
    const MODE_PULSE_MS = 650;
    let sunFade = propsRef.current.mode === 'earth-sun' && !propsRef.current.horizonMode ? 1 : 0;
    let windFade = sunFade > 0 && propsRef.current.sunspotsActive ? 1 : 0;
    let asteroidFade = propsRef.current.mode === 'asteroids' ? 1 : 0;
    let csvFade = propsRef.current.mode === 'csv' ? 1 : 0;

    const syncCityFocus = () => {
      const lat = propsRef.current.lat ?? DEFAULT_LAT;
      const lon = propsRef.current.lon ?? DEFAULT_LON;
      if (lat !== lastLat || lon !== lastLon) {
        lastLat = lat;
        lastLon = lon;
        positionReticle(lat, lon);
        focusTarget = targetRotationFor(lat, lon);
        velX = 0;
        velY = 0;
      }
    };

    resetViewRef.current = () => {
      const lat = propsRef.current.lat ?? DEFAULT_LAT;
      const lon = propsRef.current.lon ?? DEFAULT_LON;
      focusTarget = targetRotationFor(lat, lon);
      velX = 0;
      velY = 0;
    };

    const getEarthHit = (clientX: number, clientY: number): THREE.Intersection | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObject(earthMesh, false);
      return hits.length > 0 ? hits[0] : null;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (propsRef.current.horizonMode || introRunning) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      isDragging = true;
      focusTarget = null;
      velX = 0;
      velY = 0;
      hoverRing.visible = false;
      if (cursorHudRef.current) cursorHudRef.current.style.opacity = '0';
      dragStartX = lastX = e.clientX;
      dragStartY = lastY = e.clientY;
      downTime = performance.now();
      container.style.cursor = 'grabbing';
      try {
        renderer.domElement.setPointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      // B1: Update normalized cursor coordinates every move for silky parallax
      if (window.innerWidth > 0 && window.innerHeight > 0) {
        mouseNormX = THREE.MathUtils.clamp(e.clientX / window.innerWidth - 0.5, -0.5, 0.5);
        mouseNormY = THREE.MathUtils.clamp(e.clientY / window.innerHeight - 0.5, -0.5, 0.5);
      }
      if (propsRef.current.horizonMode || introRunning) {
        hoverRing.visible = false;
        if (cursorHudRef.current) cursorHudRef.current.style.opacity = '0';
        return;
      }
      if (isDragging) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        const rotSpeed = 0.006 * (camera.position.z / DEFAULT_ZOOM);
        earthSpinner.rotation.y += dx * rotSpeed;
        earthSpinner.rotation.x = THREE.MathUtils.clamp(
          earthSpinner.rotation.x + dy * rotSpeed,
          -1.15,
          1.15,
        );
        velY = dx * rotSpeed;
        velX = dy * rotSpeed;
        // Critical: render immediately even if OS prefers-reduced-motion is ON
        if (prefersReduced) {
          updateProjectedCallout(false);
          renderer.render(scene, camera);
        }
        return;
      }
      const now = performance.now();
      if (now - lastHoverTime < 60) return;
      lastHoverTime = now;
      const hit = getEarthHit(e.clientX, e.clientY);
      if (hit && propsRef.current.mode === 'city') {
        container.style.cursor = 'crosshair';
        const localPt = earthMesh.worldToLocal(hit.point.clone());
        const surfacePos = localPt.clone().normalize().multiplyScalar(EARTH_RADIUS + 0.024);
        hoverRing.position.copy(surfacePos);
        hoverRing.lookAt(surfacePos.clone().multiplyScalar(2));
        hoverRing.visible = true;
        const coords = vec3ToLatLon(localPt);
        if (cursorTextRef.current) {
          cursorTextRef.current.textContent = `${fmtCoordPair(coords.lat, coords.lon)} · Click to sample`;
        }
        if (cursorHudRef.current) cursorHudRef.current.style.opacity = '1';
      } else {
        container.style.cursor = 'grab';
        hoverRing.visible = false;
        if (cursorHudRef.current) cursorHudRef.current.style.opacity = '0';
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!isDragging) return;
      isDragging = false;
      try {
        renderer.domElement.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
      container.style.cursor = 'grab';

      const dist = Math.hypot(e.clientX - dragStartX, e.clientY - dragStartY);
      const dur = performance.now() - downTime;
      if (!propsRef.current.horizonMode && !introRunning && dist < 5 && dur < 350) {
        velX = 0;
        velY = 0;
        const hit = getEarthHit(e.clientX, e.clientY);
        if (hit && propsRef.current.onSelectLocation) {
          const localPt = earthMesh.worldToLocal(hit.point.clone());
          propsRef.current.onSelectLocation(vec3ToLatLon(localPt));
        }
      }
    };

    // OrbitWatch smooth exponential zoom on plain wheel OR Shift+Scroll over open space
    const onWheel = (e: WheelEvent) => {
      if (propsRef.current.horizonMode || introRunning) return;
      if (e.shiftKey || e.target === renderer.domElement || e.target === container) {
        e.preventDefault();
        targetZoomRef.current = THREE.MathUtils.clamp(
          targetZoomRef.current * Math.exp(e.deltaY * 0.0012),
          MIN_ZOOM,
          MAX_ZOOM,
        );
        if (prefersReduced) {
          camera.position.z = targetZoomRef.current;
          renderer.render(scene, camera);
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);

    const onResize = () => {
      if (disposed) return;
      const w = container.clientWidth || window.innerWidth;
      const h = Math.max(1, container.clientHeight || window.innerHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      if (prefersReduced) renderer.render(scene, camera);
    };
    window.addEventListener('resize', onResize);

    const colorCyan = new THREE.Color(0x5cc8ff);
    const colorSolar = new THREE.Color(0xffb347);
    const colorAsteroid = new THREE.Color(0x818cf8);
    const colorCsv = new THREE.Color(0x5be3a0);

    let rafId = 0;
    let paused = document.hidden;
    let elapsed = 0;
    let lastTime = performance.now();

    const updateProjectedCallout = (hide: boolean) => {
      const el = leaderRef.current;
      if (!el) return;
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (hide || w < 768 || propsRef.current.mode !== 'city') {
        el.style.opacity = '0';
        return;
      }

      reticleGroup.getWorldPosition(projVec);
      pinNormal.copy(projVec).sub(earthGroup.position).normalize();
      camDir.copy(camera.position).sub(projVec).normalize();

      const facing = pinNormal.dot(camDir);
      if (facing <= 0.08) {
        el.style.opacity = '0';
        return;
      }

      projVec.project(camera);
      const sx = (projVec.x * 0.5 + 0.5) * w;
      const sy = (-projVec.y * 0.5 + 0.5) * h;

      if (sx < 28 || sx > w - 180 || sy < 76 || sy > h - 182) {
        el.style.opacity = '0';
        return;
      }

      const alpha = Math.min(1, (facing - 0.08) * 3.5);
      el.style.opacity = alpha.toFixed(2);
      el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
    };

    const applySceneState = (dt: number, nowMs: number, instant = false) => {
      const p = propsRef.current;
      const lerp = instant ? 1 : Math.min(1, dt * 4.2);

      syncCityFocus();

      // Gentle cloud drift (slow enough that continents never feel detached from poles)
      if (!instant && !prefersReduced && earthUniforms.uHasClouds.value > 0.5) {
        earthUniforms.uCloudOffset.value += dt * 0.0012;
      }

      // ─── 4-Act Land-to-Space Rocket Launch (INTRO_DURATION_MS = 6200) ───
      if (introRunning) {
        const prog = Math.min(1, (nowMs - introStartMs) / INTRO_DURATION_MS);
        p.onIntroFrame?.(prog);

        skyUniforms.uAscent.value = prog;
        skyUniforms.uAlpha.value = prog < 0.48 ? 1.0 : Math.max(0, 1 - (prog - 0.48) / 0.24);
        skyDome.visible = skyUniforms.uAlpha.value > 0.01;

        const starAlpha = THREE.MathUtils.clamp((prog - 0.36) / 0.24, 0, 1);
        stars.visible = starAlpha > 0.01;
        starMat.opacity = starAlpha * 0.85;

        reticleGroup.visible = false;
        sat.group.visible = false;
        satOrbit.obj.visible = false;
        ambientOrbit.obj.visible = false;
        sunGroup.visible = false;
        solarWind.visible = false;
        asteroidGroup.visible = false;
        csvGroup.visible = false;
        updateProjectedCallout(true);

        // ACT 1 (0.00 -> 0.24): On Sunlit Earth Land — Umbilical Retract, Ignition Smoke & Liftoff
        if (prog < 0.24) {
          const t1 = prog / 0.24;
          earthGroup.visible = false;
          pad.group.visible = true;
          ascentClouds.group.visible = false;
          warpLines.visible = false;
          rocket.root.visible = true;
          rocket.stage1.visible = true;
          rocket.root.scale.setScalar(0.82);

          rocket.stage1.position.set(0, 0, 0);
          rocket.stage1.rotation.set(0, 0, 0);
          rocket.stage2.position.set(0, 0, 0);
          for (const m of rocket.stage1Mats) m.opacity = 1;
          rocket.plume2.scale.set(0, 0, 0);
          rocket.sepFlashMat.opacity = 0;

          const armSwing = easeInOutCubic((t1 - 0.05) / 0.3);
          for (const arm of pad.arms) {
            arm.rotation.y = armSwing * 1.15;
          }

          const ign = THREE.MathUtils.clamp((t1 - 0.12) / 0.22, 0, 1);
          const climb = easeInQuad(Math.max(0, (t1 - 0.28) / 0.72));

          const shake = ign * (1 - climb * 0.5) * 0.016;
          const vibX = Math.sin(elapsed * 72) * shake;
          const vibY = Math.cos(elapsed * 61) * shake * 0.6;

          pad.group.position.set(0, -climb * 2.4, 0);
          for (const fm of pad.fadeMats) {
            if ('opacity' in fm) (fm as THREE.Material & { opacity: number }).opacity = 1;
          }

          rocket.root.position.set(vibX, -0.04 + climb * 0.32 + vibY, 0);
          rocket.root.rotation.set(0, 0, 0);
          rocket.plume1.scale.set(
            ign * 1.15,
            ign * (0.85 + Math.abs(Math.sin(elapsed * 64)) * 0.55),
            ign * 1.15,
          );

          for (const s of pad.smokeSprites) {
            const spread = ign * (0.25 + t1 * s.speed * 1.55);
            s.sprite.position.set(
              s.dirX * spread,
              -0.52 + ign * 0.18 + Math.sin(elapsed * 6 + s.speed) * 0.04,
              s.dirZ * spread,
            );
            const sc = s.baseScale * (0.4 + ign * 1.2 + climb * 0.9);
            s.sprite.scale.set(sc, sc, 1);
            (s.sprite.material as THREE.SpriteMaterial).opacity = ign * (1 - climb * 0.35) * 0.72;
          }

          camera.position.set(0.28 - climb * 0.14 + vibX * 0.7, 0.22 + climb * 0.15 + vibY * 0.7, 3.65 + climb * 0.35);
          camera.lookAt(0, 0.35 + climb * 0.1, 0);
        }
        // ACT 2 (0.24 -> 0.50): Climbing Through Blue Sky & Punching Through 3D Clouds
        else if (prog < 0.5) {
          const t2 = (prog - 0.24) / 0.26;
          earthGroup.visible = false;
          rocket.root.visible = true;
          rocket.root.scale.setScalar(THREE.MathUtils.lerp(0.82, 0.66, t2));

          pad.group.visible = t2 < 0.55;
          if (pad.group.visible) {
            pad.group.position.set(0, -2.4 - easeInQuad(t2 / 0.55) * 14.0, 0);
            const padOp = Math.max(0, 1 - t2 / 0.48);
            for (const fm of pad.fadeMats) {
              if ('opacity' in fm) (fm as THREE.Material & { opacity: number }).opacity = padOp;
            }
            for (const s of pad.smokeSprites) {
              (s.sprite.material as THREE.SpriteMaterial).opacity = padOp * 0.45;
            }
          }

          ascentClouds.group.visible = true;
          const cloudFade = Math.sin(t2 * Math.PI);
          for (const cl of ascentClouds.items) {
            const yPos = cl.baseY - t2 * cl.speed * 11.5;
            cl.sprite.position.set(cl.baseX, yPos, cl.baseZ);
            (cl.sprite.material as THREE.SpriteMaterial).opacity = cloudFade * cl.maxOpacity;
          }

          const pitch = -easeInOutCubic(t2) * 0.62;
          const microVib = Math.sin(elapsed * 55) * 0.005 * (1 - t2);
          rocket.root.position.set(microVib - t2 * 0.18, 0.28 - t2 * 0.18, 0);
          rocket.root.rotation.set(0, 0, pitch);
          rocket.plume1.scale.set(1.1, 1.05 + Math.abs(Math.sin(elapsed * 68)) * 0.5, 1.1);
          rocket.plume2.scale.set(0, 0, 0);
          rocket.sepFlashMat.opacity = 0;

          warpLines.visible = true;
          warpMat.opacity = Math.sin(t2 * Math.PI) * 0.32;
          const arr = warpGeo.attributes.position.array as Float32Array;
          for (let i = 0; i < warpCount; i++) {
            arr[i * 6 + 1] -= warpSpeeds[i] * 0.85 * dt;
            arr[i * 6 + 4] -= warpSpeeds[i] * 0.85 * dt;
            if (arr[i * 6 + 1] < -6) {
              const ny = 6 + Math.random() * 3;
              arr[i * 6 + 1] = ny;
              arr[i * 6 + 4] = ny + 0.8;
            }
          }
          warpGeo.attributes.position.needsUpdate = true;

          camera.position.set(
            THREE.MathUtils.lerp(0.14, 0, t2),
            THREE.MathUtils.lerp(0.37, 0.12, t2),
            THREE.MathUtils.lerp(4.0, 4.35, t2),
          );
          camera.lookAt(0, THREE.MathUtils.lerp(0.45, 0.1, t2), 0);
        }
        // ACT 3 (0.50 -> 0.74): Entering Space — Earth Horizon Rises + Stage Separation
        else if (prog < 0.74) {
          const t3 = (prog - 0.5) / 0.24;
          pad.group.visible = false;
          ascentClouds.group.visible = false;
          warpLines.visible = false;

          earthGroup.visible = true;
          const horizonRise = easeOutCubic(t3);
          const eScale = 2.55;
          const eY = THREE.MathUtils.lerp(-5.8, -3.35, horizonRise);
          earthGroup.scale.setScalar(eScale);
          earthGroup.position.set(0, eY, -0.35);
          haloUniforms.uCenter.value.copy(earthGroup.position);
          haloUniforms.uRadius.value = EARTH_RADIUS * eScale;
          earthSpinner.rotation.x = initialRot.x;
          earthSpinner.rotation.y = initialRot.y - (1 - t3) * 0.25;

          rocket.root.visible = true;
          rocket.root.scale.setScalar(THREE.MathUtils.lerp(0.66, 0.56, t3));
          const pitch = THREE.MathUtils.lerp(-0.62, -Math.PI * 0.47, easeInOutCubic(Math.min(1, t3 * 1.25)));
          rocket.root.position.set(THREE.MathUtils.lerp(-0.18, 0.22, t3), THREE.MathUtils.lerp(0.1, 0.42, t3), 0.3);
          rocket.root.rotation.set(0, 0, pitch);

          if (t3 < 0.25) {
            const throttle = Math.max(0.15, 1 - t3 / 0.25);
            rocket.plume1.scale.set(throttle, throttle * 1.1, throttle);
            rocket.plume2.scale.set(0, 0, 0);
            rocket.sepFlashMat.opacity = 0;
          } else {
            const sep = (t3 - 0.25) / 0.75;
            rocket.sepFlashMat.opacity = sep < 0.16 ? Math.sin((sep / 0.16) * Math.PI) * 0.95 : 0;
            rocket.stage1.position.y = -easeOutCubic(sep) * 2.25;
            rocket.stage1.rotation.z = sep * 0.52;
            for (const m of rocket.stage1Mats) m.opacity = Math.max(0, 1 - sep * 1.25);
            rocket.plume1.scale.setScalar(0);
            rocket.stage2.position.y = easeInOutCubic(sep) * 0.95;
            const p2Ramp = Math.min(1, sep * 4.5);
            rocket.plume2.scale.set(
              p2Ramp * 0.95,
              p2Ramp * (0.95 + Math.abs(Math.sin(elapsed * 58)) * 0.42),
              p2Ramp * 0.95,
            );
          }

          camera.position.set(0, THREE.MathUtils.lerp(0.12, 0.06, t3), THREE.MathUtils.lerp(4.35, 4.65, t3));
          camera.lookAt(0, THREE.MathUtils.lerp(0.1, 0.04, t3), 0);
        }
        // ACT 4 (0.74 -> 1.00): Orbital Pullback into Full Interactive Earth
        else {
          const t4 = (prog - 0.74) / 0.26;
          const pull = easeInOutCubic(t4);
          pad.group.visible = false;
          ascentClouds.group.visible = false;
          warpLines.visible = false;
          earthGroup.visible = true;

          const eScale = THREE.MathUtils.lerp(2.55, 1.0, pull);
          const eY = THREE.MathUtils.lerp(-3.35, 0.22, pull);
          const eZ = THREE.MathUtils.lerp(-0.35, 0.0, pull);
          earthGroup.scale.setScalar(eScale);
          earthGroup.position.set(0, eY, eZ);
          haloUniforms.uCenter.value.copy(earthGroup.position);
          haloUniforms.uRadius.value = EARTH_RADIUS * eScale;
          earthSpinner.rotation.x = THREE.MathUtils.lerp(earthSpinner.rotation.x, initialRot.x, 0.12);
          earthSpinner.rotation.y = THREE.MathUtils.lerp(earthSpinner.rotation.y, initialRot.y, 0.12);

          rocket.root.visible = t4 < 0.72;
          if (rocket.root.visible) {
            const exitT = t4 / 0.72;
            rocket.root.position.set(0.22 + exitT * 3.8, 0.42 + exitT * 0.65, 0.3);
            rocket.root.scale.setScalar(Math.max(0.01, 0.56 * (1 - exitT * 0.85)));
            rocket.stage1.visible = false;
            rocket.plume2.scale.set(0.8, 0.85 + Math.abs(Math.sin(elapsed * 55)) * 0.3, 0.8);
          }

          camera.position.set(0, THREE.MathUtils.lerp(0.06, 0, pull), THREE.MathUtils.lerp(4.65, DEFAULT_ZOOM, pull));
          camera.lookAt(0, THREE.MathUtils.lerp(0.04, 0, pull), 0);
        }

        if (prog >= 1) {
          introRunning = false;
          skyDome.visible = false;
          pad.group.visible = false;
          ascentClouds.group.visible = false;
          rocket.root.visible = false;
          rocket.stage1.visible = true;
          rocket.sepFlashMat.opacity = 0;
          warpLines.visible = false;
          warpMat.opacity = 0;
          stars.visible = true;
          starMat.opacity = 0.85;
          earthGroup.visible = true;
          earthGroup.scale.setScalar(1);
          earthGroup.position.set(0, 0.22, 0);
          haloUniforms.uCenter.value.copy(earthGroup.position);
          haloUniforms.uRadius.value = EARTH_RADIUS;
          camera.position.set(0, 0, DEFAULT_ZOOM);
          camera.lookAt(0, 0, 0);
          p.onIntroComplete?.();
        }
        return;
      }

      // Ensure intro-only assets stay hidden outside launch
      skyDome.visible = false;
      pad.group.visible = false;
      ascentClouds.group.visible = false;
      earthGroup.visible = true;
      stars.visible = true;

      // ─── Standard Observatory / Studio Mode ───
      if (p.mode !== prevMode) {
        prevMode = p.mode;
        if (!instant && !prefersReduced) {
          modePulseStartMs = nowMs;
        }
      }

      reticleGroup.visible = p.mode === 'city';
      sat.group.visible = p.mode === 'city' || p.mode === 'asteroids';
      satOrbit.obj.visible = p.mode === 'city' || p.mode === 'asteroids';
      ambientOrbit.obj.visible = p.mode !== 'asteroids';

      // B2: Smooth cross-fade for dataset-specific 3D layers
      const fadeRate = instant || prefersReduced ? 1 : Math.min(1, dt * 4.8);
      const sunTarget = p.mode === 'earth-sun' && !p.horizonMode ? 1 : 0;
      const windTarget = sunTarget > 0 && Boolean(p.sunspotsActive) ? 1 : 0;
      const asteroidTarget = p.mode === 'asteroids' ? 1 : 0;
      const csvTarget = p.mode === 'csv' ? 1 : 0;

      sunFade = THREE.MathUtils.lerp(sunFade, sunTarget, fadeRate);
      windFade = THREE.MathUtils.lerp(windFade, windTarget, fadeRate);
      asteroidFade = THREE.MathUtils.lerp(asteroidFade, asteroidTarget, fadeRate);
      csvFade = THREE.MathUtils.lerp(csvFade, csvTarget, fadeRate);

      sunGroup.visible = sunFade > 0.01;
      solarWind.visible = windFade > 0.01;
      asteroidGroup.visible = asteroidFade > 0.01;
      csvGroup.visible = csvFade > 0.01;

      const targetAtm =
        p.mode === 'earth-sun'
          ? colorSolar
          : p.mode === 'asteroids'
            ? colorAsteroid
            : p.mode === 'csv'
              ? colorCsv
              : colorCyan;
      earthUniforms.uAtmColor.value.lerp(targetAtm, lerp);
      haloUniforms.uColor.value.lerp(targetAtm, lerp);

      if (sunGroup.visible) {
        sunUniforms.uTime.value = elapsed;
        sunUniforms.uBoost.value = p.sunspotsActive ? 1.0 : 0.35;
        sunUniforms.uOpacity.value = sunFade;
        sunMat.depthWrite = sunFade > 0.5;
        const baseScale = p.sunspotsActive ? 3.3 : 2.4;
        const pulse = prefersReduced ? 0 : Math.sin(elapsed * 2.2) * 0.14;
        sunGlow.scale.set(baseScale + pulse, baseScale + pulse, 1);
        sunGlowMat.opacity = (p.sunspotsActive ? 0.96 : 0.72) * sunFade;
      }

      if (solarWind.visible) {
        windMat.opacity = 0.72 * windFade;
        const wArr = windGeo.attributes.position.array as Float32Array;
        for (let i = 0; i < windCount; i++) {
          windPhase[i] = (windPhase[i] + dt * (0.28 + (i % 7) * 0.03)) % 1;
          const t = windPhase[i];
          const spread = Math.sin(i * 12.9898) * 0.75 * t;
          const arcY = Math.cos(i * 78.233) * 0.55 * t;
          wArr[i * 3] = THREE.MathUtils.lerp(2.55, 0.25, t) + spread * 0.3;
          wArr[i * 3 + 1] = THREE.MathUtils.lerp(1.2, 0.22, t) + Math.sin(t * Math.PI) * 0.25 + arcY;
          wArr[i * 3 + 2] = THREE.MathUtils.lerp(-2.0, 0.2, t) + spread * 0.6;
        }
        windGeo.attributes.position.needsUpdate = true;
      }

      const targetY = p.horizonMode ? -2.35 : 0.22;
      const targetScale = p.horizonMode ? 1.4 : 1.0;
      earthGroup.position.x = THREE.MathUtils.lerp(earthGroup.position.x, 0, lerp);
      earthGroup.position.y = THREE.MathUtils.lerp(earthGroup.position.y, targetY, lerp);
      earthGroup.position.z = THREE.MathUtils.lerp(earthGroup.position.z, 0, lerp);
      earthGroup.scale.setScalar(THREE.MathUtils.lerp(earthGroup.scale.x, targetScale, lerp));

      haloUniforms.uCenter.value.copy(earthGroup.position);
      haloUniforms.uRadius.value = EARTH_RADIUS * earthGroup.scale.x;

      // B2: Choreographed 650ms camera zoom breath on dataset switch
      let pulseOffset = 0;
      if (modePulseStartMs >= 0 && !p.horizonMode && !introRunning && !prefersReduced) {
        const pt = (nowMs - modePulseStartMs) / MODE_PULSE_MS;
        if (pt >= 1) {
          modePulseStartMs = -1;
        } else if (pt < 0.5) {
          pulseOffset = easeOutCubic(pt / 0.5) * 0.55;
        } else {
          pulseOffset = (1 - easeInOutCubic((pt - 0.5) / 0.5)) * 0.55;
        }
      }

      const goalZ = (p.horizonMode ? 5.2 : targetZoomRef.current) + pulseOffset;
      camera.position.z = instant ? goalZ : camera.position.z + (goalZ - camera.position.z) * 0.09;

      // B1: Subtle real-time cursor parallax when idle in Observatory mode
      if (!isDragging && !introRunning && !p.horizonMode && !prefersReduced) {
        smoothMouseX += (mouseNormX - smoothMouseX) * 0.04;
        smoothMouseY += (mouseNormY - smoothMouseY) * 0.04;
        camera.position.x = smoothMouseX * 0.35;
        camera.position.y = -smoothMouseY * 0.22;
      } else {
        smoothMouseX += (0 - smoothMouseX) * 0.06;
        smoothMouseY += (0 - smoothMouseY) * 0.06;
        camera.position.x = THREE.MathUtils.lerp(camera.position.x, 0, lerp);
        camera.position.y = THREE.MathUtils.lerp(camera.position.y, 0, lerp);
      }
      camera.lookAt(0, 0, 0);

      if (!isDragging && !instant) {
        if (focusTarget) {
          earthSpinner.rotation.x = THREE.MathUtils.lerp(earthSpinner.rotation.x, focusTarget.x, 0.08);
          earthSpinner.rotation.y = THREE.MathUtils.lerp(earthSpinner.rotation.y, focusTarget.y, 0.08);
          if (
            Math.abs(earthSpinner.rotation.x - focusTarget.x) < 0.002 &&
            Math.abs(earthSpinner.rotation.y - focusTarget.y) < 0.002
          ) {
            focusTarget = null;
          }
        } else if (Math.abs(velY) > 0.00005 || Math.abs(velX) > 0.00005) {
          // Smooth inertial glide after dragging, then calm rest (no forced spin)
          earthSpinner.rotation.y += velY;
          earthSpinner.rotation.x = THREE.MathUtils.clamp(earthSpinner.rotation.x + velX, -1.15, 1.15);
          velX *= 0.92;
          velY *= 0.92;
        }
      }

      if (reticleGroup.visible) {
        const pInner = prefersReduced ? 1 : 0.92 + Math.sin(elapsed * 3.8) * 0.14;
        const pOuter = prefersReduced ? 1 : 0.88 + Math.sin(elapsed * 2.2) * 0.22;
        ringInner.scale.setScalar(pInner);
        ringOuter.scale.setScalar(pOuter);
        ringOuterMat.opacity = prefersReduced ? 0.7 : 0.35 + (1.12 - pOuter) * 0.9;
      }

      if (sat.group.visible) {
        const idx = Math.floor((((elapsed * 0.22) % (Math.PI * 2)) / (Math.PI * 2)) * satOrbit.points.length);
        const nextIdx = (idx + 2) % satOrbit.points.length;
        const pt = satOrbit.points[idx].clone().applyEuler(satOrbit.obj.rotation);
        const ahead = satOrbit.points[nextIdx].clone().applyEuler(satOrbit.obj.rotation);
        sat.group.position.copy(pt);
        sat.group.lookAt(ahead);
        sat.beaconMat.color.setHex(Math.sin(elapsed * 6) > 0 ? 0xeef4fc : 0x5cc8ff);
      }

      if (ambientOrbit.obj.visible) {
        const idx = Math.floor((((elapsed * 0.17 + 2.8) % (Math.PI * 2)) / (Math.PI * 2)) * ambientOrbit.points.length);
        ambientNode.position.copy(ambientOrbit.points[Math.abs(idx) % ambientOrbit.points.length]);
      }

      if (asteroidGroup.visible) {
        lunarRingMat.opacity = 0.48 * asteroidFade;
        for (const lm of asteroidLineMats) lm.opacity = 0.65 * asteroidFade;
        for (const dm of asteroidDotMats) dm.opacity = asteroidFade;
        for (const orb of asteroidDots) {
          const idx = Math.floor((((elapsed * orb.speed + orb.phase) % (Math.PI * 2)) / (Math.PI * 2)) * orb.points.length);
          orb.mesh.position.copy(orb.points[Math.abs(idx) % orb.points.length]);
        }
        if (!instant && !prefersReduced) asteroidGroup.rotation.y += dt * 0.025;
      }

      if (csvGroup.visible) {
        wireMat.opacity = 0.16 * csvFade;
        if (!instant && !prefersReduced) wireMesh.rotation.y -= dt * 0.09;
      }

      if (!instant && !prefersReduced) {
        stars.rotation.y += dt * 0.003;
      }

      updateProjectedCallout(p.horizonMode);
    };

    const animate = () => {
      if (disposed || paused) return;
      rafId = requestAnimationFrame(animate);
      const now = performance.now();
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      elapsed += dt;
      applySceneState(dt, now, false);
      renderer.render(scene, camera);
    };

    const onVisibility = () => {
      paused = document.hidden;
      if (!paused && !disposed && !prefersReduced) {
        lastTime = performance.now();
        rafId = requestAnimationFrame(animate);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    applySceneState(0, performance.now(), !introRunning);
    renderer.render(scene, camera);

    if (prefersReduced) {
      triggerStaticRenderRef.current = () => {
        if (disposed) return;
        applySceneState(0, performance.now(), true);
        renderer.render(scene, camera);
      };
    } else if (!paused) {
      rafId = requestAnimationFrame(animate);
    }

    return () => {
      disposed = true;
      triggerStaticRenderRef.current = null;
      startIntroRef.current = null;
      finishIntroRef.current = null;
      resetViewRef.current = null;
      cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('wheel', onWheel);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);

      proceduralTex.dispose();
      loadedRealTex?.dispose();
      loadedCloudTex?.dispose();
      puffTex.dispose();
      sunGlowTex.dispose();
      rocket.rollTex.dispose();
      for (const geo of createdGeos) geo.dispose();
      for (const mat of createdMats) mat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  if (webglFailed) {
    return <FallbackBackdrop mode={props.mode} horizonMode={props.horizonMode} />;
  }

  return (
    <>
      <div
        ref={containerRef}
        aria-hidden="true"
        className={`fixed inset-0 z-0 select-none touch-none ${
          props.horizonMode || props.introActive ? 'pointer-events-none' : 'pointer-events-auto cursor-grab'
        }`}
      />

      {/* 3D-to-2D Projected City Callout Leader Line (clean unslopped callout, hidden <768px) */}
      <div
        ref={leaderRef}
        aria-hidden="true"
        className="pointer-events-none fixed top-0 left-0 z-10 hidden md:block"
        style={{ opacity: 0, willChange: 'transform, opacity' }}
      >
        <div className="relative">
          <span className="absolute -top-1 -left-1 h-2 w-2 rounded-full border border-white/60 bg-surface" />
          <svg width="52" height="24" viewBox="0 0 52 24" className="absolute -top-6 left-0 overflow-visible">
            <polyline points="0,24 16,4 52,4" fill="none" stroke="rgba(255,255,255,0.32)" strokeWidth="1" />
          </svg>
          <div className="obs-panel absolute -top-10 left-[52px] rounded-[10px] px-2.5 py-1 whitespace-nowrap">
            <span ref={leaderNameRef} className="block text-xs font-semibold text-ink">
              {(props.cityName ?? 'Mumbai').split(',')[0]}
            </span>
            <span ref={leaderMetaRef} className="block font-mono text-[10px] text-subtle tabular-nums">
              {fmtCoordPair(props.lat ?? DEFAULT_LAT, props.lon ?? DEFAULT_LON)}
              {props.cityDelta ? ` · ${props.cityDelta}` : ''}
            </span>
          </div>
        </div>
      </div>

      {/* Live hover cursor coordinate readout */}
      <div
        ref={cursorHudRef}
        aria-hidden="true"
        className="obs-panel pointer-events-none fixed bottom-[184px] left-5 z-20 hidden rounded-[10px] px-3 py-1.5 font-mono text-xs text-muted transition-opacity duration-150 lg:block"
        style={{ opacity: 0 }}
      >
        <span ref={cursorTextRef}>--</span>
      </div>

      {/* Floating Zoom Micro-Controls (Observatory mode only) */}
      {!props.horizonMode && !props.introActive && (
        <div className="pointer-events-auto fixed right-4 bottom-[180px] z-20 hidden flex-col items-end gap-1.5 sm:flex lg:right-5 lg:bottom-[184px]">
          <div className="obs-panel flex items-center divide-x divide-line rounded-full">
            <button
              type="button"
              onClick={() => adjustZoom(-0.7)}
              aria-label="Zoom in"
              title="Zoom in"
              className="p-2 text-muted transition-colors hover:text-ink"
            >
              <Plus size={13} strokeWidth={1.5} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => adjustZoom(0.7)}
              aria-label="Zoom out"
              title="Zoom out"
              className="p-2 text-muted transition-colors hover:text-ink"
            >
              <Minus size={13} strokeWidth={1.5} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={resetZoom}
              aria-label="Reset zoom"
              title="Reset zoom"
              className="p-2 text-muted transition-colors hover:text-ink"
            >
              <RotateCcw size={12} strokeWidth={1.5} aria-hidden="true" />
            </button>
          </div>
          <p className="pointer-events-none caption-label text-[11px] text-subtle">
            Drag to orbit · Scroll to zoom · Click globe
          </p>
        </div>
      )}
    </>
  );
}
