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
  /** Intensifies solar corona & warm rim light in earth-sun mode. */
  sunspotsActive?: boolean;
  /** Called when the user clicks directly on the 3D Earth surface. */
  onSelectLocation?: (coords: { lat: number; lon: number }) => void;
}

const DEFAULT_LAT = 19.076;
const DEFAULT_LON = 72.877;
const DEFAULT_ZOOM = 5.4;
const MIN_ZOOM = 3.2;
const MAX_ZOOM = 8.5;
const EARTH_RADIUS = 1.45;

// Converts geographic lat/lon to 3D coordinates matching Three.js SphereGeometry UV mapping.
function latLonToVec3(lat: number, lon: number, radius: number): THREE.Vector3 {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lon + 180) * (Math.PI / 180);
  return new THREE.Vector3(
    -radius * Math.sin(phi) * Math.cos(theta),
    radius * Math.cos(phi),
    radius * Math.sin(phi) * Math.sin(theta),
  );
}

// Inverse of latLonToVec3: converts local hit point on earthMesh back to (lat, lon).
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

// Target Earth rotation so a lat/lon faces +Z toward the camera.
function targetRotationFor(lat: number, lon: number): { x: number; y: number } {
  return {
    x: THREE.MathUtils.clamp((lat * Math.PI) / 180 * 0.42, -0.55, 0.55),
    y: -(lon * Math.PI) / 180 - Math.PI / 2,
  };
}

// Shared Fresnel Vertex Shader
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

// Razor-sharp inner electric-cyan limb (FrontSide)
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

// Soft outer atmospheric halo that fades seamlessly to zero at its silhouette (BackSide)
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

// Instant procedural Canvas2D Earth texture so frame 1 is never black, even offline.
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

function FallbackBackdrop({ mode, horizonMode }: { mode: SpaceScene3DProps['mode']; horizonMode: boolean }) {
  const accent =
    mode === 'earth-sun'
      ? 'rgba(245, 158, 11, 0.25)'
      : mode === 'asteroids'
        ? 'rgba(251, 113, 133, 0.25)'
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
  const targetZoomRef = useRef(DEFAULT_ZOOM);
  const triggerStaticRenderRef = useRef<(() => void) | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);
  const [hoverGlobe, setHoverGlobe] = useState(false);
  const [draggingUi, setDraggingUi] = useState(false);

  // Notify static reduced-motion renderer whenever reactive props change.
  useEffect(() => {
    triggerStaticRenderRef.current?.();
  }, [props.mode, props.horizonMode, props.lat, props.lon, props.sunspotsActive]);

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

    // React 19 StrictMode guard: never stack two canvases.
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
    renderer.toneMappingExposure = 1.08;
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

    // ─── 3-Point Space Lighting Rig (crisp NASA day/night terminator + contour rim) ───
    const hemiLight = new THREE.HemisphereLight(0x38bdf8, 0x050814, 0.45);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff8e7, 2.6);
    sunLight.position.set(6, 2.5, 4);
    scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.9);
    rimLight.position.set(-5, -2, -4);
    scene.add(rimLight);

    // ─── Multi-Depth Starfield (1,400 crisp stars) ───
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

    // ─── Earth Group ───
    const earthGroup = new THREE.Group();
    earthGroup.position.set(0, 0.14, 0);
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

    // Razor-sharp inner electric-cyan atmospheric limb (FrontSide)
    const innerAtmosGeo = new THREE.SphereGeometry(EARTH_RADIUS * 1.028, 64, 64);
    const atmosUniforms = {
      uColor: { value: new THREE.Color(0x38bdf8) },
    };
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

    // Seamless outer glowing halo (BackSide)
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

    // Async real Earth + Cloud texture swaps (silent fallback if missing)
    const loader = new THREE.TextureLoader();
    let disposed = false;
    loader.load(
      '/textures/earth-day.jpg',
      (tex) => {
        if (disposed) {
          tex.dispose();
          return;
        }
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
        if (disposed) {
          tex.dispose();
          return;
        }
        loadedCloudTex = tex;
        cloudMat.map = tex;
        cloudMat.opacity = 0.34;
        cloudMat.needsUpdate = true;
        if (prefersReduced) renderer.render(scene, camera);
      },
      undefined,
      () => {},
    );

    // ─── Crisp 3D Aerospace Target Reticle (replaces cartoon pin) ───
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

    // Tiny perpendicular laser tick extending 0.12 units outward from the surface
    const tickGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0.005),
      new THREE.Vector3(0, 0, 0.12),
    ]);
    const tickMat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85 });
    reticleGroup.add(new THREE.Line(tickGeo, tickMat));

    earthSpinner.add(reticleGroup);

    const positionReticle = (lat: number, lon: number) => {
      const pos = latLonToVec3(lat, lon, EARTH_RADIUS + 0.022);
      reticleGroup.position.copy(pos);
      reticleGroup.lookAt(pos.clone().multiplyScalar(2));
    };
    positionReticle(propsRef.current.lat ?? DEFAULT_LAT, propsRef.current.lon ?? DEFAULT_LON);

    // ─── Persistent Glowing Orbital Arcs + Traveling Nodes ───
    const createdGeos: THREE.BufferGeometry[] = [
      starGeo,
      earthGeo,
      cloudGeo,
      innerAtmosGeo,
      outerAtmosGeo,
      coreDotGeo,
      ringInnerGeo,
      ringOuterGeo,
      tickGeo,
    ];
    const createdMats: THREE.Material[] = [
      starMat,
      earthMat,
      cloudMat,
      innerAtmosMat,
      outerAtmosMat,
      coreDotMat,
      ringInnerMat,
      ringOuterMat,
      tickMat,
    ];

    const ambientOrbitsGroup = new THREE.Group();
    earthGroup.add(ambientOrbitsGroup);
    const ambientOrbitSpecs = [
      { rx: 2.08, rz: 1.72, tiltX: 0.36, tiltZ: -0.22, color: 0x38bdf8, opacity: 0.45, speed: 0.24, phase: 0.4 },
      { rx: 2.38, rz: 1.92, tiltX: -0.44, tiltZ: 0.34, color: 0x2dd4bf, opacity: 0.52, speed: 0.17, phase: 2.8 },
    ];
    const nodeGeo = new THREE.SphereGeometry(0.026, 12, 12);
    createdGeos.push(nodeGeo);
    const orbitNodes: { mesh: THREE.Mesh; points: THREE.Vector3[]; speed: number; phase: number }[] = [];

    for (const spec of ambientOrbitSpecs) {
      const orb = buildOrbitEllipse(spec.rx, spec.rz, spec.tiltX, spec.tiltZ, spec.color, spec.opacity, false);
      ambientOrbitsGroup.add(orb.obj);
      createdGeos.push(orb.obj.geometry);
      createdMats.push(orb.obj.material as THREE.Material);

      const nodeMat = new THREE.MeshBasicMaterial({ color: spec.color });
      createdMats.push(nodeMat);
      const node = new THREE.Mesh(nodeGeo, nodeMat);
      orb.obj.add(node);
      orbitNodes.push({ mesh: node, points: orb.points, speed: spec.speed, phase: spec.phase });
    }

    // ─── Solar Corona Group (mode === 'earth-sun') ───
    const sunGroup = new THREE.Group();
    sunGroup.position.set(2.9, 1.35, -2.2);
    sunGroup.visible = false;
    scene.add(sunGroup);

    const sunGeo = new THREE.SphereGeometry(0.48, 32, 32);
    const sunMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
    sunGroup.add(new THREE.Mesh(sunGeo, sunMat));
    createdGeos.push(sunGeo);
    createdMats.push(sunMat);

    const sunGlowTex = createGlowTexture('rgba(255, 224, 130, 0.95)', 'rgba(245, 158, 11, 0.36)');
    const sunGlowMat = new THREE.SpriteMaterial({
      map: sunGlowTex,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      opacity: 0.92,
    });
    const sunGlow = new THREE.Sprite(sunGlowMat);
    sunGlow.scale.set(2.8, 2.8, 1);
    sunGroup.add(sunGlow);
    createdMats.push(sunGlowMat);

    // ─── Asteroid Orbital Radar Group (mode === 'asteroids') ───
    const asteroidGroup = new THREE.Group();
    asteroidGroup.visible = false;
    earthGroup.add(asteroidGroup);

    const lunarRing = buildOrbitEllipse(2.15, 2.15, 0.28, -0.1, 0x94a3b8, 0.45, true);
    asteroidGroup.add(lunarRing.obj);
    createdGeos.push(lunarRing.obj.geometry);
    createdMats.push(lunarRing.obj.material as THREE.Material);

    const asteroidSpecs = [
      { rx: 2.52, rz: 1.88, tiltX: 0.56, tiltZ: 0.34, color: 0xfb7185, speed: 0.42, phase: 0.2 },
      { rx: 2.82, rz: 2.02, tiltX: -0.48, tiltZ: 0.65, color: 0x38bdf8, speed: 0.28, phase: 2.1 },
      { rx: 2.6, rz: 2.18, tiltX: 0.9, tiltZ: -0.42, color: 0x818cf8, speed: 0.34, phase: 4.3 },
    ];
    const asteroidDots: { mesh: THREE.Mesh; points: THREE.Vector3[]; speed: number; phase: number }[] = [];

    for (const spec of asteroidSpecs) {
      const orb = buildOrbitEllipse(spec.rx, spec.rz, spec.tiltX, spec.tiltZ, spec.color, 0.65, false);
      asteroidGroup.add(orb.obj);
      createdGeos.push(orb.obj.geometry);
      createdMats.push(orb.obj.material as THREE.Material);

      const dotMat = new THREE.MeshBasicMaterial({ color: spec.color });
      createdMats.push(dotMat);
      const dot = new THREE.Mesh(nodeGeo, dotMat);
      orb.obj.add(dot);
      asteroidDots.push({ mesh: dot, points: orb.points, speed: spec.speed, phase: spec.phase });
    }

    // ─── CSV Hologram Shell (mode === 'csv') ───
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

    // ─── Interaction: Drag-to-orbit, Zoom, Click-to-Select Raycast ───
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let dragging = false;
    let downX = 0;
    let downY = 0;
    let lastX = 0;
    let lastY = 0;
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
      if (propsRef.current.horizonMode) return;
      dragging = true;
      setDraggingUi(true);
      downX = e.clientX;
      downY = e.clientY;
      lastX = e.clientX;
      lastY = e.clientY;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (propsRef.current.horizonMode) {
        setHoverGlobe(false);
        return;
      }
      if (!dragging) {
        const hit = getEarthHit(e.clientX, e.clientY);
        setHoverGlobe(hit !== null);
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

      // Click vs Drag: < 6px travel casts ray onto Earth and selects exact (lat, lon)
      if (!propsRef.current.horizonMode && Math.hypot(e.clientX - downX, e.clientY - downY) < 6) {
        const hit = getEarthHit(e.clientX, e.clientY);
        if (hit && propsRef.current.onSelectLocation) {
          const localPt = earthMesh.worldToLocal(hit.point.clone());
          const coords = vec3ToLatLon(localPt);
          propsRef.current.onSelectLocation(coords);
        }
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (propsRef.current.horizonMode) return;
      // Zoom smoothly when Shift+Scroll or directly over the open 3D canvas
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

    // Reusable target colors
    const colorCyan = new THREE.Color(0x38bdf8);
    const colorSolar = new THREE.Color(0x60a5fa);
    const colorAsteroid = new THREE.Color(0x818cf8);
    const colorCsv = new THREE.Color(0x34d399);
    const lightWarmWhite = new THREE.Color(0xfff8e7);
    const lightSolarBoost = new THREE.Color(0xffdfa3);

    let rafId = 0;
    let paused = document.hidden;
    let elapsed = 0;
    let lastTime = performance.now();

    const applySceneState = (dt: number, instant = false) => {
      const p = propsRef.current;
      const lerp = instant ? 1 : Math.min(1, dt * 4.2);

      // Update reticle & smoothly rotate Earth to face newly selected coordinates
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

      // Visibility
      reticleGroup.visible = p.mode === 'city';
      sunGroup.visible = p.mode === 'earth-sun' && !p.horizonMode;
      asteroidGroup.visible = p.mode === 'asteroids';
      csvGroup.visible = p.mode === 'csv';
      ambientOrbitsGroup.visible = p.mode !== 'asteroids';

      // Atmosphere & light colors by mode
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
      const targetIntensity = p.mode === 'earth-sun' ? (p.sunspotsActive ? 3.1 : 2.3) : 2.6;
      sunLight.intensity = THREE.MathUtils.lerp(sunLight.intensity, targetIntensity, lerp);

      // Solar corona pulse
      if (sunGroup.visible) {
        const baseScale = p.sunspotsActive ? 3.2 : 2.3;
        const pulse = prefersReduced ? 0 : Math.sin(elapsed * 2.1) * 0.14;
        sunGlow.scale.set(baseScale + pulse, baseScale + pulse, 1);
        sunGlowMat.opacity = p.sunspotsActive ? 0.95 : 0.68;
      }

      // Horizon mode transition (Populous-style planetary horizon in Studio / Draw)
      const targetY = p.horizonMode ? -2.35 : 0.14;
      const targetScale = p.horizonMode ? 1.4 : 1.0;
      earthGroup.position.y = THREE.MathUtils.lerp(earthGroup.position.y, targetY, lerp);
      const s = THREE.MathUtils.lerp(earthGroup.scale.x, targetScale, lerp);
      earthGroup.scale.setScalar(s);

      // Smooth camera zoom lerp (keep fixed comfortable distance in horizonMode)
      const goalZ = p.horizonMode ? 5.2 : targetZoomRef.current;
      camera.position.z = instant
        ? goalZ
        : camera.position.z + (goalZ - camera.position.z) * 0.08;

      // Gentle auto-rotation when idle
      if (!instant && !dragging && !prefersReduced) {
        if (p.mode !== 'city') {
          userOffsetY += dt * 0.075;
        } else {
          userOffsetY += dt * 0.015;
        }
        cloudMesh.rotation.y += dt * 0.018;
      }

      earthSpinner.rotation.x = THREE.MathUtils.lerp(earthSpinner.rotation.x, goalRotX + userOffsetX, lerp * 1.4);
      earthSpinner.rotation.y = THREE.MathUtils.lerp(earthSpinner.rotation.y, goalRotY + userOffsetY, lerp * 1.4);

      // Aerospace reticle subtle pulse
      if (reticleGroup.visible) {
        const pInner = prefersReduced ? 1 : 0.92 + Math.sin(elapsed * 3.8) * 0.14;
        const pOuter = prefersReduced ? 1 : 0.88 + Math.sin(elapsed * 2.2) * 0.22;
        ringInner.scale.setScalar(pInner);
        ringOuter.scale.setScalar(pOuter);
        ringOuterMat.opacity = prefersReduced ? 0.7 : 0.35 + (1.12 - pOuter) * 0.9;
      }

      // Update traveling orbital nodes
      for (const orb of orbitNodes) {
        const idx = Math.floor((((elapsed * orb.speed + orb.phase) % (Math.PI * 2)) / (Math.PI * 2)) * orb.points.length);
        orb.mesh.position.copy(orb.points[Math.abs(idx) % orb.points.length]);
      }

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
    };

    const animate = () => {
      if (disposed || paused) return;
      rafId = requestAnimationFrame(animate);
      const now = performance.now();
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      elapsed += dt;
      applySceneState(dt, false);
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

    applySceneState(0, true);
    renderer.render(scene, camera);

    if (prefersReduced) {
      triggerStaticRenderRef.current = () => {
        if (disposed) return;
        applySceneState(0, true);
        renderer.render(scene, camera);
      };
    } else if (!paused) {
      rafId = requestAnimationFrame(animate);
    }

    return () => {
      disposed = true;
      triggerStaticRenderRef.current = null;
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

  const cursorClass = props.horizonMode
    ? 'pointer-events-none'
    : draggingUi
      ? 'cursor-grabbing'
      : hoverGlobe
        ? 'cursor-crosshair'
        : 'cursor-grab';

  return (
    <>
      <div ref={containerRef} aria-hidden="true" className={`fixed inset-0 z-0 ${cursorClass}`} />

      {/* Subtle Floating Zoom Micro-Controls (Observatory mode only) */}
      {!props.horizonMode && (
        <div className="pointer-events-auto fixed right-3 bottom-[168px] z-20 hidden flex-col items-end gap-1.5 lg:right-6 lg:bottom-[176px] sm:flex">
          <div className="hud-glass flex items-center divide-x divide-white/10">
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
          <p className="pointer-events-none font-mono text-[9px] tracking-[0.14em] text-muted/70 uppercase">
            Drag to orbit · Shift+Scroll to zoom · Click globe
          </p>
        </div>
      )}
    </>
  );
}
