import { useEffect, useRef, useState } from 'react';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import * as THREE from 'three';

export interface SpaceScene3DProps {
  mode: 'city' | 'earth-sun' | 'asteroids' | 'csv';
  /** true in Studio / Draw It First -> pans planet down into a glowing Populous horizon. */
  horizonMode: boolean;
  /** Active city latitude (default Mumbai 19.076). */
  lat?: number;
  /** Active city longitude (default Mumbai 72.877). */
  lon?: number;
  /** Short city label for the 3D-to-2D projected leader callout. */
  cityName?: string;
  /** Active metric delta string for the projected callout (e.g. "+0.45 °C"). */
  cityDelta?: string;
  /** Intensifies solar corona & emits solar-wind particles in earth-sun mode. */
  sunspotsActive?: boolean;
  /** True while the PortalGL 3-beat rocket launch intro is playing inside this single WebGL context. */
  introActive?: boolean;
  /** Incremented whenever the user clicks Replay Launch. */
  introKey?: number;
  /** Direct DOM callback driven from rAF (zero React setState). */
  onIntroFrame?: (progress: number) => void;
  /** Fires once when the 2600ms launch sequence reaches 1.0. */
  onIntroComplete?: () => void;
  /** Called when the user clicks directly on the 3D Earth surface. */
  onSelectLocation?: (coords: { lat: number; lon: number }) => void;
}

const DEFAULT_LAT = 19.076;
const DEFAULT_LON = 72.877;
const DEFAULT_ZOOM = 5.4;
const MIN_ZOOM = 3.4;
const MAX_ZOOM = 8.2;
const EARTH_RADIUS = 1.45;
const INTRO_DURATION_MS = 2600;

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

// ─── Shaders ───
const ATMOS_VERTEX = `
  varying vec3 vNormal;
  varying vec3 vViewPosition;
  void main() {
    vNormal = normalize(normalMatrix * normal);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vViewPosition = -mvPos.xyz;
    gl_Position = projectionMatrix * mvPos;
  }
`;

const ATMOS_INNER_FRAG = `
  uniform vec3 uColor;
  varying vec3 vNormal;
  varying vec3 vViewPosition;
  void main() {
    float viewDot = clamp(dot(normalize(vNormal), normalize(vViewPosition)), 0.0, 1.0);
    float rim = pow(clamp(1.0 - viewDot, 0.0, 1.0), 4.2);
    gl_FragColor = vec4(uColor, rim * 0.92);
  }
`;

const ATMOS_OUTER_FRAG = `
  uniform vec3 uColor;
  varying vec3 vNormal;
  varying vec3 vViewPosition;
  void main() {
    float intensity = clamp(dot(-normalize(vNormal), normalize(vViewPosition)), 0.0, 1.0);
    float glow = pow(intensity, 3.8) * 0.72;
    gl_FragColor = vec4(uColor, glow);
  }
`;

// Cheap 2-octave procedural solar plasma shader for Earth x Sun centerpiece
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
    gl_FragColor = vec4(col * (1.0 + uBoost * 0.2), 1.0);
  }
`;

// ─── Procedural Textures ───
function createProceduralEarthTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const ocean = ctx.createLinearGradient(0, 0, 0, 256);
    ocean.addColorStop(0, '#0a2240');
    ocean.addColorStop(0.5, '#071b33');
    ocean.addColorStop(1, '#0a203b');
    ctx.fillStyle = ocean;
    ctx.fillRect(0, 0, 512, 256);

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.1)';
    ctx.lineWidth = 0.7;
    for (let x = 0; x <= 512; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 256);
      ctx.stroke();
    }
    for (let y = 0; y <= 256; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(512, y);
      ctx.stroke();
    }

    ctx.fillStyle = '#1b445e';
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

function createRocketRollTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#e8eef5';
    ctx.fillRect(0, 0, 256, 256);
    // NASA-style black roll-pattern bands
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 24, 128, 42);
    ctx.fillRect(128, 96, 128, 36);
    ctx.fillRect(0, 196, 256, 22);
    // Subtle signal-red stripe
    ctx.fillStyle = '#ff3b30';
    ctx.fillRect(0, 74, 256, 6);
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

// ─── Procedural Multi-Stage Rocket Assembly (PortalGL Launch Sequence) ───
interface RocketRig {
  root: THREE.Group;
  stage1: THREE.Group;
  stage2: THREE.Group;
  plume1: THREE.Mesh;
  plume2: THREE.Mesh;
  gantry: THREE.LineSegments;
  stage1Mats: THREE.MeshStandardMaterial[];
  geos: THREE.BufferGeometry[];
  mats: THREE.Material[];
  rollTex: THREE.CanvasTexture;
}

function buildRocketGroup(): RocketRig {
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const stage1Mats: THREE.MeshStandardMaterial[] = [];

  const root = new THREE.Group();
  const stage1 = new THREE.Group();
  const stage2 = new THREE.Group();
  root.add(stage1);
  root.add(stage2);

  const rollTex = createRocketRollTexture();

  // Stage 1 Booster fuselage
  const s1Geo = new THREE.CylinderGeometry(0.11, 0.12, 1.05, 24);
  const s1Mat = new THREE.MeshStandardMaterial({
    map: rollTex,
    roughness: 0.55,
    metalness: 0.15,
    transparent: true,
    opacity: 1,
  });
  stage1.add(new THREE.Mesh(s1Geo, s1Mat));
  geos.push(s1Geo);
  mats.push(s1Mat);
  stage1Mats.push(s1Mat);

  // Interstage dark collar
  const collarGeo = new THREE.CylinderGeometry(0.106, 0.112, 0.14, 24);
  const collarMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.4,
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

  // 4 flared aerodynamic fins
  const finGeo = new THREE.BoxGeometry(0.02, 0.3, 0.16);
  geos.push(finGeo);
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(finGeo, collarMat);
    const angle = (i * Math.PI) / 2;
    fin.position.set(Math.sin(angle) * 0.145, -0.37, Math.cos(angle) * 0.145);
    fin.rotation.y = angle;
    stage1.add(fin);
  }

  // 3 metallic engine bells
  const bellGeo = new THREE.ConeGeometry(0.042, 0.12, 12, 1, true);
  geos.push(bellGeo);
  for (let i = 0; i < 3; i++) {
    const bell = new THREE.Mesh(bellGeo, collarMat);
    const a = (i / 3) * Math.PI * 2;
    bell.position.set(Math.cos(a) * 0.052, -0.56, Math.sin(a) * 0.052);
    stage1.add(bell);
  }

  // Stage 1 additive ignition plume cone
  const p1Geo = new THREE.ConeGeometry(0.11, 0.78, 16);
  p1Geo.translate(0, -0.39, 0);
  const p1Mat = new THREE.MeshBasicMaterial({
    color: 0xffa726,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
  });
  const plume1 = new THREE.Mesh(p1Geo, p1Mat);
  plume1.rotation.x = Math.PI;
  plume1.position.y = -0.58;
  stage1.add(plume1);
  geos.push(p1Geo);
  mats.push(p1Mat);

  // Stage 2 Orbital Telemetry Payload
  const s2Geo = new THREE.CylinderGeometry(0.095, 0.102, 0.44, 24);
  const s2Mat = new THREE.MeshStandardMaterial({
    color: 0xf1f5f9,
    roughness: 0.45,
    metalness: 0.25,
  });
  const s2Body = new THREE.Mesh(s2Geo, s2Mat);
  s2Body.position.y = 0.86;
  stage2.add(s2Body);
  geos.push(s2Geo);
  mats.push(s2Mat);

  const bandGeo = new THREE.CylinderGeometry(0.097, 0.097, 0.06, 24);
  const bandMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const band = new THREE.Mesh(bandGeo, bandMat);
  band.position.y = 0.92;
  stage2.add(band);
  geos.push(bandGeo);
  mats.push(bandMat);

  // Conical payload fairing tip
  const coneGeo = new THREE.ConeGeometry(0.096, 0.34, 24);
  const cone = new THREE.Mesh(coneGeo, s2Mat);
  cone.position.y = 1.25;
  stage2.add(cone);
  geos.push(coneGeo);

  // Stage 2 upper cyan-white plasma thruster cone (starts scaled to 0)
  const p2Geo = new THREE.ConeGeometry(0.075, 0.65, 16);
  p2Geo.translate(0, -0.325, 0);
  const p2Mat = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc,
    blending: THREE.AdditiveBlending,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  const plume2 = new THREE.Mesh(p2Geo, p2Mat);
  plume2.rotation.x = Math.PI;
  plume2.position.y = 0.63;
  plume2.scale.set(0, 0, 0);
  stage2.add(plume2);
  geos.push(p2Geo);
  mats.push(p2Mat);

  // Minimal vector gantry lattice beside rocket during Beat 1
  const gPts: number[] = [];
  const gx = -0.34;
  for (let i = 0; i <= 6; i++) {
    const y = -0.65 + i * 0.32;
    gPts.push(gx - 0.09, y, 0, gx + 0.09, y, 0);
    if (i < 6) {
      gPts.push(gx - 0.09, y, 0, gx + 0.09, y + 0.32, 0);
      gPts.push(gx + 0.09, y, 0, gx - 0.09, y + 0.32, 0);
    }
  }
  gPts.push(gx - 0.09, -0.65, 0, gx - 0.09, 1.27, 0);
  gPts.push(gx + 0.09, -0.65, 0, gx + 0.09, 1.27, 0);
  // Umbilical arm toward rocket
  gPts.push(gx + 0.09, 0.62, 0, -0.1, 0.62, 0);
  const gantryGeo = new THREE.BufferGeometry();
  gantryGeo.setAttribute('position', new THREE.Float32BufferAttribute(gPts, 3));
  const gantryMat = new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.55 });
  const gantry = new THREE.LineSegments(gantryGeo, gantryMat);
  geos.push(gantryGeo);
  mats.push(gantryMat);

  return { root, stage1, stage2, plume1, plume2, gantry, stage1Mats, geos, mats, rollTex };
}

// ─── Procedural Climate Sentinel Satellite ───
function buildSatellite(): { group: THREE.Group; trailGeo: THREE.BufferGeometry; beaconMat: THREE.MeshBasicMaterial; geos: THREE.BufferGeometry[]; mats: THREE.Material[] } {
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const group = new THREE.Group();

  const busGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.068, 6);
  const busMat = new THREE.MeshStandardMaterial({ color: 0xdbeafe, metalness: 0.85, roughness: 0.25 });
  group.add(new THREE.Mesh(busGeo, busMat));
  geos.push(busGeo);
  mats.push(busMat);

  const wingGeo = new THREE.BoxGeometry(0.16, 0.004, 0.042);
  const wingMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, metalness: 0.6, roughness: 0.25, emissive: 0x0c4a6e, emissiveIntensity: 0.4 });
  const leftWing = new THREE.Mesh(wingGeo, wingMat);
  leftWing.position.x = -0.11;
  const rightWing = new THREE.Mesh(wingGeo, wingMat);
  rightWing.position.x = 0.11;
  group.add(leftWing, rightWing);
  geos.push(wingGeo);
  mats.push(wingMat);

  const beaconGeo = new THREE.SphereGeometry(0.014, 10, 10);
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  const beacon = new THREE.Mesh(beaconGeo, beaconMat);
  beacon.position.y = 0.045;
  group.add(beacon);
  geos.push(beaconGeo);
  mats.push(beaconMat);

  // Faint tapered thruster trail
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.04, 0, 0, -0.28], 3));
  const trailMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.5 });
  group.add(new THREE.Line(trailGeo, trailMat));
  geos.push(trailGeo);
  mats.push(trailMat);

  return { group, trailGeo, beaconMat, geos, mats };
}

function FallbackBackdrop({ mode, horizonMode }: { mode: SpaceScene3DProps['mode']; horizonMode: boolean }) {
  const accent =
    mode === 'earth-sun'
      ? 'rgba(245, 158, 11, 0.25)'
      : mode === 'asteroids'
        ? 'rgba(255, 59, 48, 0.25)'
        : mode === 'csv'
          ? 'rgba(52, 211, 153, 0.25)'
          : 'rgba(56, 189, 248, 0.28)';

  return (
    <div className="fixed inset-0 z-0 overflow-hidden pointer-events-none select-none" aria-hidden="true">
      <div
        className="absolute left-1/2 -translate-x-1/2 rounded-full transition-all duration-700"
        style={{
          width: horizonMode ? '140vw' : 'min(52vmin, 460px)',
          height: horizonMode ? '140vw' : 'min(52vmin, 460px)',
          bottom: horizonMode ? '-114vw' : '52%',
          transform: horizonMode ? 'translateX(-50%)' : 'translate(-50%, 50%)',
          background: 'radial-gradient(circle at 38% 28%, #103866 0%, #061428 45%, #000 72%)',
          boxShadow: `0 0 80px 8px ${accent}, inset 0 2px 30px rgba(56,189,248,0.5)`,
          border: '1px solid rgba(56,189,248,0.28)',
        }}
      />
    </div>
  );
}

export default function SpaceScene3D(props: SpaceScene3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef<SpaceScene3DProps>(props);
  propsRef.current = props;

  // Direct DOM refs (zero React setState inside rAF!)
  const leaderRef = useRef<HTMLDivElement>(null);
  const leaderNameRef = useRef<HTMLSpanElement>(null);
  const leaderMetaRef = useRef<HTMLSpanElement>(null);
  const cursorHudRef = useRef<HTMLDivElement>(null);
  const cursorTextRef = useRef<HTMLSpanElement>(null);

  const targetZoomRef = useRef(DEFAULT_ZOOM);
  const triggerStaticRenderRef = useRef<(() => void) | null>(null);
  const startIntroRef = useRef<(() => void) | null>(null);
  const finishIntroRef = useRef<(() => void) | null>(null);

  const [webglFailed, setWebglFailed] = useState(false);
  const [hoverGlobe, setHoverGlobe] = useState(false);
  const [draggingUi, setDraggingUi] = useState(false);

  // Sync static reduced-motion frame & projected callout text when props change
  useEffect(() => {
    if (leaderNameRef.current) {
      leaderNameRef.current.textContent = (props.cityName ?? 'Mumbai').split(',')[0].toUpperCase();
    }
    if (leaderMetaRef.current) {
      const coord = fmtCoordPair(props.lat ?? DEFAULT_LAT, props.lon ?? DEFAULT_LON);
      leaderMetaRef.current.textContent = props.cityDelta ? `${coord} · ${props.cityDelta}` : coord;
    }
    triggerStaticRenderRef.current?.();
  }, [props.mode, props.horizonMode, props.lat, props.lon, props.cityName, props.cityDelta, props.sunspotsActive]);

  // Handle replay / skip transitions without remounting WebGL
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
    triggerStaticRenderRef.current?.();
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // React 19 StrictMode guard: never stack two canvases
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

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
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

    // ─── 3-Point Space Lighting Rig ───
    const hemiLight = new THREE.HemisphereLight(0x38bdf8, 0x050814, 0.5);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff8e7, 2.65);
    sunLight.position.set(6, 2.5, 4);
    scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.95);
    rimLight.position.set(-5, -2, -4);
    scene.add(rimLight);

    // ─── Multi-Depth Starfield (1,400 stars) ───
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
      color: 0xe2e8f0,
      size: 0.06,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    const stars = new THREE.Points(starGeo, starMat);
    scene.add(stars);

    // ─── Warp Streaks (140 thin glowing Z-axis streaks for Beat 2) ───
    const warpCount = 140;
    const warpPos = new Float32Array(warpCount * 6);
    const warpSpeeds = new Float32Array(warpCount);
    for (let i = 0; i < warpCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const rad = 0.8 + Math.random() * 5.2;
      const x = Math.cos(a) * rad;
      const y = Math.sin(a) * rad;
      const z = -12 + Math.random() * 16;
      warpSpeeds[i] = 14 + Math.random() * 18;
      warpPos[i * 6] = x;
      warpPos[i * 6 + 1] = y;
      warpPos[i * 6 + 2] = z;
      warpPos[i * 6 + 3] = x;
      warpPos[i * 6 + 4] = y;
      warpPos[i * 6 + 5] = z + 1.1;
    }
    const warpGeo = new THREE.BufferGeometry();
    warpGeo.setAttribute('position', new THREE.BufferAttribute(warpPos, 3));
    const warpMat = new THREE.LineBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const warpLines = new THREE.LineSegments(warpGeo, warpMat);
    warpLines.visible = false;
    scene.add(warpLines);

    // ─── Rocket Launch Assembly (Lives inside same WebGL context!) ───
    const rocket = buildRocketGroup();
    rocket.root.visible = false;
    rocket.gantry.visible = false;
    scene.add(rocket.root);
    scene.add(rocket.gantry);

    // ─── Earth Group ───
    const earthGroup = new THREE.Group();
    earthGroup.position.set(0, 0.24, 0);
    scene.add(earthGroup);

    const earthSpinner = new THREE.Group();
    earthGroup.add(earthSpinner);

    const initialRot = targetRotationFor(propsRef.current.lat ?? DEFAULT_LAT, propsRef.current.lon ?? DEFAULT_LON);
    earthSpinner.rotation.set(initialRot.x, initialRot.y, 0);

    const proceduralTex = createProceduralEarthTexture();
    let loadedRealTex: THREE.Texture | null = null;
    let loadedCloudTex: THREE.Texture | null = null;
    const earthGeo = new THREE.SphereGeometry(EARTH_RADIUS, 64, 64);
    const earthMat = new THREE.MeshPhongMaterial({
      map: proceduralTex,
      specular: new THREE.Color('#2a4d6e'),
      shininess: 22,
    });
    const earthMesh = new THREE.Mesh(earthGeo, earthMat);
    earthSpinner.add(earthMesh);

    // Independent slowly rotating Cloud Shell
    const cloudGeo = new THREE.SphereGeometry(EARTH_RADIUS + 0.02, 48, 48);
    const cloudMat = new THREE.MeshLambertMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
    earthSpinner.add(cloudMesh);

    // Double-layer Fresnel Atmosphere
    const innerAtmosGeo = new THREE.SphereGeometry(EARTH_RADIUS * 1.028, 64, 64);
    const atmosUniforms = { uColor: { value: new THREE.Color(0x38bdf8) } };
    const innerAtmosMat = new THREE.ShaderMaterial({
      vertexShader: ATMOS_VERTEX,
      fragmentShader: ATMOS_INNER_FRAG,
      uniforms: atmosUniforms,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      side: THREE.FrontSide,
    });
    earthGroup.add(new THREE.Mesh(innerAtmosGeo, innerAtmosMat));

    const outerAtmosGeo = new THREE.SphereGeometry(EARTH_RADIUS * 1.13, 64, 64);
    const outerAtmosMat = new THREE.ShaderMaterial({
      vertexShader: ATMOS_VERTEX,
      fragmentShader: ATMOS_OUTER_FRAG,
      uniforms: atmosUniforms,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
    });
    earthGroup.add(new THREE.Mesh(outerAtmosGeo, outerAtmosMat));

    // Async real Earth + Cloud texture swaps
    const loader = new THREE.TextureLoader();
    let disposed = false;
    loader.load(
      '/textures/earth-day.jpg',
      (tex) => {
        if (disposed) { tex.dispose(); return; }
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
        loadedRealTex = tex;
        earthMat.map = tex;
        earthMat.needsUpdate = true;
        if (prefersReduced) renderer.render(scene, camera);
      },
      undefined,
      () => {},
    );
    loader.load(
      '/textures/earth-clouds.png',
      (tex) => {
        if (disposed) { tex.dispose(); return; }
        loadedCloudTex = tex;
        cloudMat.map = tex;
        cloudMat.opacity = 0.34;
        cloudMat.needsUpdate = true;
        if (prefersReduced) renderer.render(scene, camera);
      },
      undefined,
      () => {},
    );

    // ─── Crisp 3D Aerospace Target Reticle ───
    const reticleGroup = new THREE.Group();
    const coreDotGeo = new THREE.SphereGeometry(0.022, 16, 16);
    const coreDotMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe });
    reticleGroup.add(new THREE.Mesh(coreDotGeo, coreDotMat));

    const ringInnerGeo = new THREE.RingGeometry(0.045, 0.052, 32);
    const ringInnerMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    const ringInner = new THREE.Mesh(ringInnerGeo, ringInnerMat);
    reticleGroup.add(ringInner);

    const ringOuterGeo = new THREE.RingGeometry(0.08, 0.085, 48);
    const ringOuterMat = new THREE.MeshBasicMaterial({
      color: 0x2dd4bf,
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
    const tickMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9 });
    reticleGroup.add(new THREE.Line(tickGeo, tickMat));
    earthSpinner.add(reticleGroup);

    // Secondary hover surface crosshair ring
    const hoverRingGeo = new THREE.RingGeometry(0.036, 0.043, 28);
    const hoverRingMat = new THREE.MeshBasicMaterial({
      color: 0xff3b30,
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
    const satOrbit = buildOrbitEllipse(1.86, 1.72, 0.42, -0.24, 0x38bdf8, 0.36, false);
    earthGroup.add(satOrbit.obj);

    // ─── Collect geometries/materials for guaranteed StrictMode disposal ───
    const createdGeos: THREE.BufferGeometry[] = [
      starGeo, warpGeo, earthGeo, cloudGeo, innerAtmosGeo, outerAtmosGeo,
      coreDotGeo, ringInnerGeo, ringOuterGeo, tickGeo, hoverRingGeo,
      satOrbit.obj.geometry, ...rocket.geos, ...sat.geos,
    ];
    const createdMats: THREE.Material[] = [
      starMat, warpMat, earthMat, cloudMat, innerAtmosMat, outerAtmosMat,
      coreDotMat, ringInnerMat, ringOuterMat, tickMat, hoverRingMat,
      satOrbit.obj.material as THREE.Material, ...rocket.mats, ...sat.mats,
    ];

    // Persistent ambient orbit arc (non-asteroid modes)
    const ambientOrbit = buildOrbitEllipse(2.36, 1.9, -0.44, 0.34, 0x2dd4bf, 0.48, false);
    earthGroup.add(ambientOrbit.obj);
    createdGeos.push(ambientOrbit.obj.geometry);
    createdMats.push(ambientOrbit.obj.material as THREE.Material);

    const nodeGeo = new THREE.SphereGeometry(0.026, 12, 12);
    createdGeos.push(nodeGeo);
    const ambientNodeMat = new THREE.MeshBasicMaterial({ color: 0x2dd4bf });
    createdMats.push(ambientNodeMat);
    const ambientNode = new THREE.Mesh(nodeGeo, ambientNodeMat);
    ambientOrbit.obj.add(ambientNode);

    // ─── PortalGL Eclipse / Plasma Corona Sun (earth-sun mode) ───
    const sunGroup = new THREE.Group();
    sunGroup.position.set(2.9, 1.38, -2.2);
    sunGroup.visible = false;
    scene.add(sunGroup);

    const sunUniforms = { uTime: { value: 0 }, uBoost: { value: 0.4 } };
    const sunGeo = new THREE.SphereGeometry(0.5, 40, 40);
    const sunMat = new THREE.ShaderMaterial({
      vertexShader: SUN_VERTEX,
      fragmentShader: SUN_FRAG,
      uniforms: sunUniforms,
    });
    sunGroup.add(new THREE.Mesh(sunGeo, sunMat));
    createdGeos.push(sunGeo);
    createdMats.push(sunMat);

    const sunGlowTex = createGlowTexture('rgba(255, 240, 180, 0.95)', 'rgba(234, 88, 12, 0.38)');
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

    // Solar wind particles streaming from Sun toward Earth (active when sunspotsActive)
    const windCount = 180;
    const windPos = new Float32Array(windCount * 3);
    const windPhase = new Float32Array(windCount);
    for (let i = 0; i < windCount; i++) {
      windPhase[i] = Math.random();
    }
    const windGeo = new THREE.BufferGeometry();
    windGeo.setAttribute('position', new THREE.BufferAttribute(windPos, 3));
    const windMat = new THREE.PointsMaterial({
      color: 0xfbbf24,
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

    // ─── Asteroid Deep-Space Threat Radar (asteroids mode) ───
    const asteroidGroup = new THREE.Group();
    asteroidGroup.visible = false;
    earthGroup.add(asteroidGroup);

    const lunarRing = buildOrbitEllipse(2.15, 2.15, 0.28, -0.1, 0x94a3b8, 0.48, true);
    asteroidGroup.add(lunarRing.obj);
    createdGeos.push(lunarRing.obj.geometry);
    createdMats.push(lunarRing.obj.material as THREE.Material);

    const asteroidSpecs = [
      { rx: 2.52, rz: 1.88, tiltX: 0.56, tiltZ: 0.34, color: 0xff3b30, speed: 0.46, phase: 0.2 },
      { rx: 2.82, rz: 2.02, tiltX: -0.48, tiltZ: 0.65, color: 0x38bdf8, speed: 0.28, phase: 2.1 },
      { rx: 2.6, rz: 2.18, tiltX: 0.9, tiltZ: -0.42, color: 0xff3b30, speed: 0.36, phase: 4.3 },
      { rx: 2.28, rz: 1.98, tiltX: -0.78, tiltZ: -0.35, color: 0x38bdf8, speed: 0.31, phase: 1.4 },
    ];
    const asteroidDots: { mesh: THREE.Mesh; points: THREE.Vector3[]; speed: number; phase: number }[] = [];

    for (const spec of asteroidSpecs) {
      const orb = buildOrbitEllipse(spec.rx, spec.rz, spec.tiltX, spec.tiltZ, spec.color, 0.68, false);
      asteroidGroup.add(orb.obj);
      createdGeos.push(orb.obj.geometry);
      createdMats.push(orb.obj.material as THREE.Material);

      const dotMat = new THREE.MeshBasicMaterial({ color: spec.color });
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
      color: 0x34d399,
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
      rocket.root.visible = true;
      rocket.gantry.visible = true;
      rocket.stage1.position.set(0, 0, 0);
      rocket.stage1.rotation.set(0, 0, 0);
      rocket.stage2.position.set(0, 0, 0);
      rocket.stage2.rotation.set(0, 0, 0);
      rocket.plume2.scale.set(0, 0, 0);
      for (const m of rocket.stage1Mats) m.opacity = 1;
      warpLines.visible = false;
      warpMat.opacity = 0;
    };

    finishIntroRef.current = () => {
      if (!introRunning) return;
      introRunning = false;
      rocket.root.visible = false;
      rocket.gantry.visible = false;
      warpLines.visible = false;
      warpMat.opacity = 0;
      camera.position.z = propsRef.current.horizonMode ? 5.2 : targetZoomRef.current;
    };

    // ─── Interaction: Drag, Zoom, Throttled Hover Crosshair, Click-to-Select ───
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const projVec = new THREE.Vector3();
    const pinNormal = new THREE.Vector3();
    const camDir = new THREE.Vector3();

    let dragging = false;
    let downX = 0;
    let downY = 0;
    let downTime = 0;
    let lastX = 0;
    let lastY = 0;
    let lastHoverTime = 0;
    let userOffsetX = 0;
    let userOffsetY = 0;
    let lastCityKey = `${propsRef.current.lat ?? DEFAULT_LAT},${propsRef.current.lon ?? DEFAULT_LON}`;
    let goalRotX = initialRot.x;
    let goalRotY = initialRot.y;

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
      dragging = true;
      setDraggingUi(true);
      hoverRing.visible = false;
      if (cursorHudRef.current) cursorHudRef.current.style.opacity = '0';
      downX = e.clientX;
      downY = e.clientY;
      downTime = performance.now();
      lastX = e.clientX;
      lastY = e.clientY;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (propsRef.current.horizonMode || introRunning) {
        setHoverGlobe(false);
        hoverRing.visible = false;
        if (cursorHudRef.current) cursorHudRef.current.style.opacity = '0';
        return;
      }
      if (!dragging) {
        const now = performance.now();
        if (now - lastHoverTime < 60) return; // Throttled ~60ms hover raycast
        lastHoverTime = now;
        const hit = getEarthHit(e.clientX, e.clientY);
        if (hit && propsRef.current.mode === 'city') {
          setHoverGlobe(true);
          const localPt = earthMesh.worldToLocal(hit.point.clone());
          const surfacePos = localPt.clone().normalize().multiplyScalar(EARTH_RADIUS + 0.024);
          hoverRing.position.copy(surfacePos);
          hoverRing.lookAt(surfacePos.clone().multiplyScalar(2));
          hoverRing.visible = true;
          const coords = vec3ToLatLon(localPt);
          if (cursorTextRef.current) {
            cursorTextRef.current.textContent = `CURSOR · ${fmtCoordPair(coords.lat, coords.lon)} · CLICK TO SAMPLE`;
          }
          if (cursorHudRef.current) cursorHudRef.current.style.opacity = '1';
        } else {
          setHoverGlobe(hit !== null);
          hoverRing.visible = false;
          if (cursorHudRef.current) cursorHudRef.current.style.opacity = '0';
        }
        return;
      }
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      userOffsetY += dx * 0.0055;
      userOffsetX = THREE.MathUtils.clamp(userOffsetX + dy * 0.004, -0.65, 0.65);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      setDraggingUi(false);

      // Strict drag vs. click safety: < 5px travel AND < 350ms duration
      const dist = Math.hypot(e.clientX - downX, e.clientY - downY);
      const dur = performance.now() - downTime;
      if (!propsRef.current.horizonMode && !introRunning && dist < 5 && dur < 350) {
        const hit = getEarthHit(e.clientX, e.clientY);
        if (hit && propsRef.current.onSelectLocation) {
          const localPt = earthMesh.worldToLocal(hit.point.clone());
          propsRef.current.onSelectLocation(vec3ToLatLon(localPt));
        }
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (propsRef.current.horizonMode || introRunning) return;
      if (e.shiftKey || e.target === renderer.domElement) {
        e.preventDefault();
        const delta = Math.sign(e.deltaY) * 0.42;
        targetZoomRef.current = THREE.MathUtils.clamp(targetZoomRef.current + delta, MIN_ZOOM, MAX_ZOOM);
        if (prefersReduced) {
          camera.position.z = targetZoomRef.current;
          renderer.render(scene, camera);
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });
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

    // Reusable colors
    const colorCyan = new THREE.Color(0x38bdf8);
    const colorSolar = new THREE.Color(0x60a5fa);
    const colorAsteroid = new THREE.Color(0xff3b30);
    const colorCsv = new THREE.Color(0x34d399);
    const lightWarmWhite = new THREE.Color(0xfff8e7);
    const lightSolarBoost = new THREE.Color(0xffdfa3);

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

      // Fade out cleanly when city rotates behind Earth
      const facing = pinNormal.dot(camDir);
      if (facing <= 0.08) {
        el.style.opacity = '0';
        return;
      }

      projVec.project(camera);
      const sx = (projVec.x * 0.5 + 0.5) * w;
      const sy = (-projVec.y * 0.5 + 0.5) * h;

      // Clamp/fade smoothly near edges or bottom chart dock
      if (sx < 28 || sx > w - 180 || sy < 70 || sy > h - 178) {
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

      // Update reticle & smoothly rotate Earth to face newly chosen coordinates
      const lat = p.lat ?? DEFAULT_LAT;
      const lon = p.lon ?? DEFAULT_LON;
      const cityKey = `${lat},${lon}`;
      if (cityKey !== lastCityKey) {
        lastCityKey = cityKey;
        positionReticle(lat, lon);
        const target = targetRotationFor(lat, lon);
        goalRotX = target.x;
        goalRotY = target.y;
        userOffsetX = 0;
        userOffsetY = 0;
      }

      // ─── 3-Beat Rocket Launch Choreography ───
      if (introRunning) {
        const prog = Math.min(1, (nowMs - introStartMs) / INTRO_DURATION_MS);
        p.onIntroFrame?.(prog);

        rocket.root.visible = prog < 0.84;
        rocket.gantry.visible = prog < 0.36;

        // Tuck Earth dimly in deep background during Beat 1–2, then emerge into Beat 3 lock
        if (prog < 0.68) {
          earthGroup.scale.setScalar(0.55 + prog * 0.25);
          earthGroup.position.set(0.55, 0.08, -2.4 + prog * 2.2);
          camera.position.z = 5.8 - prog * 0.4;
        } else {
          const t3 = (prog - 0.68) / 0.32;
          const eased = 1 - Math.pow(1 - t3, 3);
          earthGroup.scale.setScalar(THREE.MathUtils.lerp(0.72, 1.0, eased));
          earthGroup.position.set(
            THREE.MathUtils.lerp(0.55, 0, eased),
            THREE.MathUtils.lerp(0.08, 0.24, eased),
            THREE.MathUtils.lerp(-0.9, 0, eased),
          );
          camera.position.z = THREE.MathUtils.lerp(5.53, DEFAULT_ZOOM, eased);
        }

        // Beat 1 (0.00 - 0.35): Vertical pad ignition + flicker + gantry drop
        if (prog < 0.35) {
          const b1 = prog / 0.35;
          const vib = Math.sin(elapsed * 65) * 0.012;
          const lift = Math.pow(b1, 2.2) * 1.1;
          rocket.root.position.set(-0.95 + vib, -0.55 + lift, 0.8);
          rocket.root.rotation.set(0, 0, 0);
          rocket.gantry.position.set(-0.95, -0.55 - Math.pow(b1, 2.4) * 3.8, 0.8);
          rocket.plume1.scale.set(1, 0.85 + Math.abs(Math.sin(elapsed * 58)) * 0.55, 1);
          rocket.plume2.scale.set(0, 0, 0);
          warpLines.visible = false;
        } else if (prog < 0.68) {
          // Beat 2 (0.35 - 0.68): Pitch-over, Stage Separation at 0.48, Warp Streaks
          const b2 = (prog - 0.35) / 0.33;
          const easedPitch = 1 - Math.pow(1 - Math.min(1, b2 * 1.4), 2);
          rocket.root.position.set(-0.95 + b2 * 1.65, 0.55 + b2 * 0.25, 0.8);
          rocket.root.rotation.set(0, 0, -easedPitch * (Math.PI / 2));

          // Warp streaks burst
          warpLines.visible = true;
          warpMat.opacity = Math.sin(b2 * Math.PI) * 0.72;
          const arr = warpGeo.attributes.position.array as Float32Array;
          for (let i = 0; i < warpCount; i++) {
            const sp = warpSpeeds[i] * dt;
            arr[i * 6 + 2] += sp;
            arr[i * 6 + 5] += sp;
            if (arr[i * 6 + 2] > 6) {
              const nz = -14 + Math.random() * 4;
              arr[i * 6 + 2] = nz;
              arr[i * 6 + 5] = nz + 1.4;
            }
          }
          warpGeo.attributes.position.needsUpdate = true;

          if (prog >= 0.48) {
            const sep = (prog - 0.48) / 0.2;
            rocket.stage1.position.y = -sep * 1.9;
            rocket.stage1.rotation.z = sep * 0.55;
            for (const m of rocket.stage1Mats) m.opacity = Math.max(0, 1 - sep * 1.15);
            rocket.plume1.scale.set(1 - sep * 0.8, 0.5 * (1 - sep), 1 - sep * 0.8);
            rocket.stage2.position.y = sep * 1.5;
            const p2 = 0.9 + Math.abs(Math.sin(elapsed * 62)) * 0.5;
            rocket.plume2.scale.set(1, p2, 1);
          }
        } else {
          // Beat 3 (0.68 - 1.00): Rocket exits right, cockpit lock onto live Earth
          const b3 = (prog - 0.68) / 0.32;
          rocket.root.position.set(0.7 + b3 * 5.2, 0.8 + b3 * 0.2, 0.8);
          warpMat.opacity = Math.max(0, (1 - b3 * 2.4) * 0.5);
          warpLines.visible = warpMat.opacity > 0.01;
        }

        reticleGroup.visible = false;
        sat.group.visible = false;
        satOrbit.obj.visible = false;
        ambientOrbit.obj.visible = false;
        sunGroup.visible = false;
        solarWind.visible = false;
        asteroidGroup.visible = false;
        csvGroup.visible = false;
        updateProjectedCallout(true);

        if (prog >= 1) {
          introRunning = false;
          rocket.root.visible = false;
          rocket.gantry.visible = false;
          warpLines.visible = false;
          warpMat.opacity = 0;
          p.onIntroComplete?.();
        }
        return;
      }

      // ─── Standard Observatory / Studio Mode ───
      reticleGroup.visible = p.mode === 'city';
      sat.group.visible = p.mode === 'city' || p.mode === 'asteroids';
      satOrbit.obj.visible = p.mode === 'city' || p.mode === 'asteroids';
      ambientOrbit.obj.visible = p.mode !== 'asteroids';
      sunGroup.visible = p.mode === 'earth-sun' && !p.horizonMode;
      solarWind.visible = p.mode === 'earth-sun' && Boolean(p.sunspotsActive) && !p.horizonMode;
      asteroidGroup.visible = p.mode === 'asteroids';
      csvGroup.visible = p.mode === 'csv';

      const targetAtmos =
        p.mode === 'earth-sun'
          ? colorSolar
          : p.mode === 'asteroids'
            ? colorAsteroid
            : p.mode === 'csv'
              ? colorCsv
              : colorCyan;
      atmosUniforms.uColor.value.lerp(targetAtmos, lerp);
      sunLight.color.lerp(p.mode === 'earth-sun' ? lightSolarBoost : lightWarmWhite, lerp);
      const targetIntensity = p.mode === 'earth-sun' ? (p.sunspotsActive ? 3.15 : 2.35) : 2.65;
      sunLight.intensity = THREE.MathUtils.lerp(sunLight.intensity, targetIntensity, lerp);

      // Animated Eclipse / Volumetric Solar Corona
      if (sunGroup.visible) {
        sunUniforms.uTime.value = elapsed;
        sunUniforms.uBoost.value = p.sunspotsActive ? 1.0 : 0.35;
        const baseScale = p.sunspotsActive ? 3.3 : 2.4;
        const pulse = prefersReduced ? 0 : Math.sin(elapsed * 2.2) * 0.14;
        sunGlow.scale.set(baseScale + pulse, baseScale + pulse, 1);
        sunGlowMat.opacity = p.sunspotsActive ? 0.96 : 0.72;
      }

      // Solar-wind particle stream from Sun toward Earth
      if (solarWind.visible) {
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

      // Populous Horizon transition in Studio / Draw
      const targetY = p.horizonMode ? -2.35 : 0.24;
      const targetScale = p.horizonMode ? 1.4 : 1.0;
      earthGroup.position.x = THREE.MathUtils.lerp(earthGroup.position.x, 0, lerp);
      earthGroup.position.y = THREE.MathUtils.lerp(earthGroup.position.y, targetY, lerp);
      earthGroup.position.z = THREE.MathUtils.lerp(earthGroup.position.z, 0, lerp);
      earthGroup.scale.setScalar(THREE.MathUtils.lerp(earthGroup.scale.x, targetScale, lerp));

      const goalZ = p.horizonMode ? 5.2 : targetZoomRef.current;
      camera.position.z = instant ? goalZ : camera.position.z + (goalZ - camera.position.z) * 0.08;

      if (!instant && !dragging && !prefersReduced) {
        userOffsetY += dt * (p.mode === 'city' ? 0.015 : 0.075);
        cloudMesh.rotation.y += dt * 0.018;
      }

      earthSpinner.rotation.x = THREE.MathUtils.lerp(earthSpinner.rotation.x, goalRotX + userOffsetX, lerp * 1.4);
      earthSpinner.rotation.y = THREE.MathUtils.lerp(earthSpinner.rotation.y, goalRotY + userOffsetY, lerp * 1.4);

      if (reticleGroup.visible) {
        const pInner = prefersReduced ? 1 : 0.92 + Math.sin(elapsed * 3.8) * 0.14;
        const pOuter = prefersReduced ? 1 : 0.88 + Math.sin(elapsed * 2.2) * 0.22;
        ringInner.scale.setScalar(pInner);
        ringOuter.scale.setScalar(pOuter);
        ringOuterMat.opacity = prefersReduced ? 0.7 : 0.35 + (1.12 - pOuter) * 0.9;
      }

      // Update Sentinel Satellite on inclined orbit
      if (sat.group.visible) {
        const idx = Math.floor((((elapsed * 0.22) % (Math.PI * 2)) / (Math.PI * 2)) * satOrbit.points.length);
        const nextIdx = (idx + 2) % satOrbit.points.length;
        const pt = satOrbit.points[idx].clone().applyEuler(satOrbit.obj.rotation);
        const ahead = satOrbit.points[nextIdx].clone().applyEuler(satOrbit.obj.rotation);
        sat.group.position.copy(pt);
        sat.group.lookAt(ahead);
        sat.beaconMat.color.setHex(Math.sin(elapsed * 6) > 0 ? 0xe0f2fe : 0x38bdf8);
      }

      // Update ambient orbit node
      if (ambientOrbit.obj.visible) {
        const idx = Math.floor((((elapsed * 0.17 + 2.8) % (Math.PI * 2)) / (Math.PI * 2)) * ambientOrbit.points.length);
        ambientNode.position.copy(ambientOrbit.points[Math.abs(idx) % ambientOrbit.points.length]);
      }

      // Update Asteroid Threat Radar nodes
      if (asteroidGroup.visible) {
        for (const orb of asteroidDots) {
          const idx = Math.floor((((elapsed * orb.speed + orb.phase) % (Math.PI * 2)) / (Math.PI * 2)) * orb.points.length);
          orb.mesh.position.copy(orb.points[Math.abs(idx) % orb.points.length]);
        }
        if (!instant && !prefersReduced) asteroidGroup.rotation.y += dt * 0.025;
      }

      if (csvGroup.visible && !instant && !prefersReduced) {
        wireMesh.rotation.y -= dt * 0.09;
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
      cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('wheel', onWheel);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);

      proceduralTex.dispose();
      loadedRealTex?.dispose();
      loadedCloudTex?.dispose();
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

  const cursorClass = props.horizonMode || props.introActive
    ? 'pointer-events-none'
    : draggingUi
      ? 'cursor-grabbing'
      : hoverGlobe
        ? 'cursor-crosshair'
        : 'cursor-grab';

  return (
    <>
      <div ref={containerRef} aria-hidden="true" className={`fixed inset-0 z-0 ${cursorClass}`} />

      {/* 3D-to-2D Projected City Callout Leader Line (hidden on <768px, DOM-ref mutated at 60fps) */}
      <div
        ref={leaderRef}
        aria-hidden="true"
        className="pointer-events-none fixed top-0 left-0 z-10 hidden md:block"
        style={{ opacity: 0, willChange: 'transform, opacity' }}
      >
        <div className="relative">
          <span className="absolute -top-1 -left-1 h-2 w-2 rounded-full border border-accent bg-[#050914]" />
          <svg width="56" height="28" viewBox="0 0 56 28" className="absolute -top-7 left-0 overflow-visible">
            <polyline points="0,28 18,4 56,4" fill="none" stroke="rgba(56,189,248,0.75)" strokeWidth="1" />
          </svg>
          <div className="hud-chamfer-sm absolute -top-10 left-[56px] border border-accent/45 bg-[#050914]/90 px-2.5 py-1 whitespace-nowrap">
            <span ref={leaderNameRef} className="block font-mono text-[10px] font-semibold tracking-[0.14em] text-ink">
              {(props.cityName ?? 'Mumbai').split(',')[0].toUpperCase()}
            </span>
            <span ref={leaderMetaRef} className="block font-mono text-[9px] text-accent tabular-nums">
              {fmtCoordPair(props.lat ?? DEFAULT_LAT, props.lon ?? DEFAULT_LON)}
              {props.cityDelta ? ` · ${props.cityDelta}` : ''}
            </span>
          </div>
        </div>
      </div>

      {/* Live hover cursor coordinate readout bottom-left above telemetry dock */}
      <div
        ref={cursorHudRef}
        aria-hidden="true"
        className="pointer-events-none fixed bottom-[174px] left-6 z-20 hidden border border-[#ff3b30]/45 bg-black/80 px-2.5 py-1 font-mono text-[9px] tracking-[0.14em] text-ink uppercase transition-opacity duration-150 lg:block"
        style={{ opacity: 0 }}
      >
        <span ref={cursorTextRef}>CURSOR · --</span>
      </div>

      {/* Floating Zoom Micro-Controls (Observatory mode only) */}
      {!props.horizonMode && !props.introActive && (
        <div className="pointer-events-auto fixed right-3 bottom-[168px] z-20 hidden flex-col items-end gap-1.5 sm:flex lg:right-6 lg:bottom-[176px]">
          <div className="hud-glass hud-chamfer-sm flex items-center divide-x divide-white/10">
            <button
              type="button"
              onClick={() => adjustZoom(-0.7)}
              aria-label="Zoom in"
              title="Zoom in"
              className="p-1.5 text-muted transition-colors hover:text-accent"
            >
              <Plus size={12} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => adjustZoom(0.7)}
              aria-label="Zoom out"
              title="Zoom out"
              className="p-1.5 text-muted transition-colors hover:text-accent"
            >
              <Minus size={12} aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={resetZoom}
              aria-label="Reset zoom"
              title="Reset zoom"
              className="p-1.5 text-muted transition-colors hover:text-ink"
            >
              <RotateCcw size={11} aria-hidden="true" />
            </button>
          </div>
          <p className="pointer-events-none font-mono text-[9px] tracking-[0.14em] text-muted/75 uppercase">
            Drag to orbit · Shift+Scroll to zoom · Click Earth to sample
          </p>
        </div>
      )}
    </>
  );
}
