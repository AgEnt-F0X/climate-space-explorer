import { useEffect, useRef, useState } from 'react';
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
}

const DEFAULT_LAT = 19.076;
const DEFAULT_LON = 72.877;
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

// Target Earth Y/X rotation so a lat/lon faces +Z toward the camera.
function targetRotationFor(lat: number, lon: number): { x: number; y: number } {
  return {
    x: THREE.MathUtils.clamp((lat * Math.PI) / 180 * 0.42, -0.55, 0.55),
    y: -(lon * Math.PI) / 180 - Math.PI / 2,
  };
}

// Custom GLSL Fresnel Atmosphere Rim Glow (zero post-processing cost!)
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

const ATMOS_FRAGMENT = `
  uniform vec3 uColor;
  uniform float uIntensity;
  varying vec3 vNormal;
  varying vec3 vViewPosition;
  void main() {
    float viewDot = dot(normalize(vNormal), normalize(vViewPosition));
    float rim = pow(clamp(1.0 - viewDot, 0.0, 1.0), 3.2);
    gl_FragColor = vec4(uColor, rim * uIntensity);
  }
`;

// Instant procedural Canvas2D Earth texture so frame 1 is never black, even offline.
function createProceduralEarthTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Deep ocean gradient
    const ocean = ctx.createLinearGradient(0, 0, 0, 256);
    ocean.addColorStop(0, '#0b1e36');
    ocean.addColorStop(0.5, '#07162b');
    ocean.addColorStop(1, '#091b33');
    ctx.fillStyle = ocean;
    ctx.fillRect(0, 0, 512, 256);

    // Subtle lat/lon telemetry grid
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.09)';
    ctx.lineWidth = 0.8;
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

    // Stylized continental silhouettes (roughly aligned to equirectangular projection)
    ctx.fillStyle = '#15344f';
    const blobs: [number, number, number, number, number][] = [
      // North America
      [112, 74, 46, 26, -0.25],
      [140, 98, 22, 16, 0.3],
      // South America
      [168, 166, 20, 38, 0.2],
      // Europe
      [272, 68, 24, 15, -0.1],
      // Africa
      [284, 134, 28, 40, -0.05],
      // Asia
      [356, 78, 66, 28, 0.08],
      [362, 118, 22, 22, 0.15],
      // Australia
      [428, 182, 22, 14, -0.12],
      // Antarctica / Greenland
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

    // Soft atmospheric cloud wisps
    ctx.fillStyle = 'rgba(226, 240, 255, 0.12)';
    const clouds: [number, number, number, number][] = [
      [80, 56, 48, 5],
      [220, 92, 62, 4],
      [310, 54, 54, 5],
      [410, 128, 58, 4],
      [140, 188, 68, 5],
      [340, 198, 54, 4],
    ];
    for (const [cx, cy, rx, ry] of clouds) {
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Builds an elliptical orbital line loop in 3D space.
function buildOrbitEllipse(
  rx: number,
  rz: number,
  tiltX: number,
  tiltZ: number,
  color: number,
  opacity: number,
  dashed = false,
): { obj: THREE.LineLoop; points: THREE.Vector3[] } {
  const segments = 128;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * rx, 0, Math.sin(a) * rz));
  }
  const geo = new THREE.BufferGeometry().setFromPoints(pts);
  const mat = dashed
    ? new THREE.LineDashedMaterial({ color, transparent: true, opacity, dashSize: 0.12, gapSize: 0.08 })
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
    <div className="fixed inset-0 z-0 overflow-hidden bg-black pointer-events-none select-none" aria-hidden="true">
      <div
        className="absolute left-1/2 -translate-x-1/2 rounded-full transition-all duration-700"
        style={{
          width: horizonMode ? '140vw' : 'min(58vmin, 520px)',
          height: horizonMode ? '140vw' : 'min(58vmin, 520px)',
          bottom: horizonMode ? '-112vw' : '50%',
          transform: horizonMode ? 'translateX(-50%)' : 'translate(-50%, 50%)',
          background:
            'radial-gradient(circle at 38% 28%, #103866 0%, #061428 45%, #000 72%)',
          boxShadow: `0 0 80px 8px ${accent}, inset 0 2px 30px rgba(56,189,248,0.45)`,
          border: '1px solid rgba(56,189,248,0.22)',
        }}
      />
    </div>
  );
}

export default function SpaceScene3D(props: SpaceScene3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef<SpaceScene3DProps>(props);
  propsRef.current = props;
  const triggerStaticRenderRef = useRef<(() => void) | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  // Notify static reduced-motion renderer whenever reactive props change.
  useEffect(() => {
    triggerStaticRenderRef.current?.();
  }, [props.mode, props.horizonMode, props.lat, props.lon, props.sunspotsActive]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // React 19 StrictMode guard: ensure no stacked canvases.
    container.innerHTML = '';

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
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
    renderer.setClearColor(0x000000, 1);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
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
    camera.position.set(0, 0, 4.2);

    // ─── Lighting (dramatic NASA day/night terminator) ───
    const ambient = new THREE.AmbientLight(0x162440, 0.55);
    scene.add(ambient);

    const sunLight = new THREE.DirectionalLight(0xf0f7ff, 2.35);
    sunLight.position.set(5, 2.2, 3.6);
    scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.7);
    rimLight.position.set(-4.5, -1.5, -3);
    scene.add(rimLight);

    // ─── Starfield (1,200 crisp points) ───
    const starCount = 1200;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const r = 18 + Math.random() * 28;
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
      size: 0.065,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    const stars = new THREE.Points(starGeo, starMat);
    scene.add(stars);

    // ─── Earth Group ───
    const earthGroup = new THREE.Group();
    earthGroup.position.set(0, 0.08, 0);
    scene.add(earthGroup);

    const earthSpinner = new THREE.Group();
    earthGroup.add(earthSpinner);

    const initialRot = targetRotationFor(propsRef.current.lat ?? DEFAULT_LAT, propsRef.current.lon ?? DEFAULT_LON);
    earthSpinner.rotation.set(initialRot.x, initialRot.y, 0);

    const proceduralTex = createProceduralEarthTexture();
    let loadedRealTex: THREE.Texture | null = null;
    const earthGeo = new THREE.SphereGeometry(EARTH_RADIUS, 48, 48);
    const earthMat = new THREE.MeshStandardMaterial({
      map: proceduralTex,
      roughness: 0.82,
      metalness: 0.08,
    });
    const earthMesh = new THREE.Mesh(earthGeo, earthMat);
    earthSpinner.add(earthMesh);

    // Fresnel Atmosphere Rim Shell
    const atmosGeo = new THREE.SphereGeometry(EARTH_RADIUS * 1.055, 48, 48);
    const atmosUniforms = {
      uColor: { value: new THREE.Color(0x38bdf8) },
      uIntensity: { value: 0.88 },
    };
    const atmosMat = new THREE.ShaderMaterial({
      vertexShader: ATMOS_VERTEX,
      fragmentShader: ATMOS_FRAGMENT,
      uniforms: atmosUniforms,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
    });
    const atmosMesh = new THREE.Mesh(atmosGeo, atmosMat);
    earthGroup.add(atmosMesh);

    // Subtle background telemetry equator ring around Earth
    const eqOrbit = buildOrbitEllipse(EARTH_RADIUS * 1.24, EARTH_RADIUS * 1.24, 0.14, 0.06, 0x38bdf8, 0.18, true);
    earthGroup.add(eqOrbit.obj);

    // Async real Earth texture swap (silently ignore if unavailable)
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
      () => {
        // Silent fallback: procedural texture already active.
      },
    );

    // ─── City Beacon Pin (mode === 'city') ───
    const pinGroup = new THREE.Group();
    const pinDotGeo = new THREE.SphereGeometry(0.042, 16, 16);
    const pinDotMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const pinDot = new THREE.Mesh(pinDotGeo, pinDotMat);
    pinGroup.add(pinDot);

    const pinRingGeo = new THREE.RingGeometry(0.065, 0.095, 32);
    const pinRingMat = new THREE.MeshBasicMaterial({
      color: 0xfb7185,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const pinRing = new THREE.Mesh(pinRingGeo, pinRingMat);
    pinGroup.add(pinRing);
    earthSpinner.add(pinGroup);

    const positionPin = (lat: number, lon: number) => {
      const pos = latLonToVec3(lat, lon, EARTH_RADIUS + 0.03);
      pinGroup.position.copy(pos);
      pinRing.lookAt(pos.clone().multiplyScalar(2));
    };
    positionPin(propsRef.current.lat ?? DEFAULT_LAT, propsRef.current.lon ?? DEFAULT_LON);

    // ─── Solar Corona Group (mode === 'earth-sun') ───
    const sunGroup = new THREE.Group();
    sunGroup.position.set(2.35, 1.05, -2.2);
    sunGroup.visible = false;
    scene.add(sunGroup);

    const sunGeo = new THREE.SphereGeometry(0.46, 32, 32);
    const sunMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
    const sunMesh = new THREE.Mesh(sunGeo, sunMat);
    sunGroup.add(sunMesh);

    const sunGlowTex = createGlowTexture('rgba(255, 224, 130, 0.95)', 'rgba(245, 158, 11, 0.35)');
    const sunGlowMat = new THREE.SpriteMaterial({
      map: sunGlowTex,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      opacity: 0.9,
    });
    const sunGlow = new THREE.Sprite(sunGlowMat);
    sunGlow.scale.set(2.6, 2.6, 1);
    sunGroup.add(sunGlow);

    // ─── Asteroid Orbital Radar Group (mode === 'asteroids') ───
    const asteroidGroup = new THREE.Group();
    asteroidGroup.visible = false;
    earthGroup.add(asteroidGroup);

    const lunarRing = buildOrbitEllipse(2.15, 2.15, 0.28, -0.1, 0x94a3b8, 0.42, true);
    asteroidGroup.add(lunarRing.obj);

    const orbitSpecs = [
      { rx: 2.38, rz: 1.82, tiltX: 0.55, tiltZ: 0.32, color: 0xfb7185, speed: 0.42, phase: 0.2 },
      { rx: 2.75, rz: 1.98, tiltX: -0.48, tiltZ: 0.65, color: 0x38bdf8, speed: 0.28, phase: 2.1 },
      { rx: 2.52, rz: 2.12, tiltX: 0.92, tiltZ: -0.42, color: 0x818cf8, speed: 0.34, phase: 4.3 },
    ];
    const orbiters: { mesh: THREE.Mesh; points: THREE.Vector3[]; speed: number; phase: number; parent: THREE.LineLoop }[] = [];
    const dotGeo = new THREE.SphereGeometry(0.036, 12, 12);
    const createdGeos: THREE.BufferGeometry[] = [starGeo, earthGeo, atmosGeo, pinDotGeo, pinRingGeo, sunGeo, dotGeo];
    const createdMats: THREE.Material[] = [starMat, earthMat, atmosMat, pinDotMat, pinRingMat, sunMat, sunGlowMat];
    createdGeos.push(eqOrbit.obj.geometry, lunarRing.obj.geometry);
    createdMats.push(eqOrbit.obj.material as THREE.Material, lunarRing.obj.material as THREE.Material);

    for (const spec of orbitSpecs) {
      const orbit = buildOrbitEllipse(spec.rx, spec.rz, spec.tiltX, spec.tiltZ, spec.color, 0.62, false);
      asteroidGroup.add(orbit.obj);
      createdGeos.push(orbit.obj.geometry);
      createdMats.push(orbit.obj.material as THREE.Material);

      const dotMat = new THREE.MeshBasicMaterial({ color: spec.color });
      createdMats.push(dotMat);
      const dot = new THREE.Mesh(dotGeo, dotMat);
      orbit.obj.add(dot);
      orbiters.push({ mesh: dot, points: orbit.points, speed: spec.speed, phase: spec.phase, parent: orbit.obj });
    }

    // ─── CSV Hologram Shell (mode === 'csv') ───
    const csvGroup = new THREE.Group();
    csvGroup.visible = false;
    earthGroup.add(csvGroup);

    const wireGeo = new THREE.IcosahedronGeometry(EARTH_RADIUS * 1.12, 2);
    const wireMat = new THREE.MeshBasicMaterial({
      color: 0x34d399,
      wireframe: true,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
    });
    const wireMesh = new THREE.Mesh(wireGeo, wireMat);
    csvGroup.add(wireMesh);
    createdGeos.push(wireGeo);
    createdMats.push(wireMat);

    const csvRing = buildOrbitEllipse(1.92, 1.92, 1.18, 0.25, 0x34d399, 0.45, true);
    csvGroup.add(csvRing.obj);
    createdGeos.push(csvRing.obj.geometry);
    createdMats.push(csvRing.obj.material as THREE.Material);

    // ─── Drag-to-orbit state ───
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    let userOffsetX = 0;
    let userOffsetY = 0;
    let lastCityKey = `${propsRef.current.lat ?? DEFAULT_LAT},${propsRef.current.lon ?? DEFAULT_LON}`;
    let goalRotX = initialRot.x;
    let goalRotY = initialRot.y;

    const onPointerDown = (e: PointerEvent) => {
      if (propsRef.current.horizonMode) return;
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      userOffsetY += dx * 0.0055;
      userOffsetX = THREE.MathUtils.clamp(userOffsetX + dy * 0.004, -0.55, 0.55);
    };
    const onPointerUp = () => {
      dragging = false;
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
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
    const lightWhite = new THREE.Color(0xf0f7ff);
    const lightWarm = new THREE.Color(0xffdfa3);

    let rafId = 0;
    let paused = document.hidden;
    let elapsed = 0;
    let lastTime = performance.now();

    const applySceneState = (dt: number, instant = false) => {
      const p = propsRef.current;
      const lerp = instant ? 1 : Math.min(1, dt * 3.8);

      // Update city pin & smoothly rotate Earth to face newly chosen city
      const lat = p.lat ?? DEFAULT_LAT;
      const lon = p.lon ?? DEFAULT_LON;
      const cityKey = `${lat},${lon}`;
      if (cityKey !== lastCityKey) {
        lastCityKey = cityKey;
        positionPin(lat, lon);
        const target = targetRotationFor(lat, lon);
        goalRotX = target.x;
        goalRotY = target.y;
        userOffsetX = 0;
        userOffsetY = 0;
      }

      // Mode visibility
      pinGroup.visible = p.mode === 'city';
      sunGroup.visible = p.mode === 'earth-sun' && !p.horizonMode;
      asteroidGroup.visible = p.mode === 'asteroids';
      csvGroup.visible = p.mode === 'csv';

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
      sunLight.color.lerp(p.mode === 'earth-sun' ? lightWarm : lightWhite, lerp);
      const targetLightIntensity =
        p.mode === 'earth-sun' ? (p.sunspotsActive ? 2.85 : 2.15) : 2.35;
      sunLight.intensity = THREE.MathUtils.lerp(sunLight.intensity, targetLightIntensity, lerp);

      // Solar corona pulse
      if (sunGroup.visible) {
        const baseScale = p.sunspotsActive ? 2.95 : 2.2;
        const pulse = prefersReduced ? 0 : Math.sin(elapsed * 2.1) * 0.14;
        sunGlow.scale.set(baseScale + pulse, baseScale + pulse, 1);
        sunGlowMat.opacity = p.sunspotsActive ? 0.95 : 0.65;
      }

      // Horizon mode transition (Populous-style planetary horizon in Studio / Draw)
      const targetY = p.horizonMode ? -2.25 : 0.08;
      const targetScale = p.horizonMode ? 1.38 : 1.0;
      earthGroup.position.y = THREE.MathUtils.lerp(earthGroup.position.y, targetY, lerp);
      const s = THREE.MathUtils.lerp(earthGroup.scale.x, targetScale, lerp);
      earthGroup.scale.setScalar(s);

      // Gentle auto-rotation when not dragging
      if (!instant && !dragging && !prefersReduced) {
        if (p.mode !== 'city') {
          userOffsetY += dt * 0.085;
        } else {
          userOffsetY += dt * 0.02;
        }
      }

      earthSpinner.rotation.x = THREE.MathUtils.lerp(earthSpinner.rotation.x, goalRotX + userOffsetX, lerp * 1.4);
      earthSpinner.rotation.y = THREE.MathUtils.lerp(earthSpinner.rotation.y, goalRotY + userOffsetY, lerp * 1.4);

      // Pin pulse
      if (pinGroup.visible) {
        const ps = prefersReduced ? 1 : 0.85 + Math.sin(elapsed * 3.4) * 0.25;
        pinRing.scale.setScalar(ps);
        pinRingMat.opacity = prefersReduced ? 0.85 : 0.5 + (1.1 - ps) * 0.9;
      }

      // Asteroid orbiters
      if (asteroidGroup.visible) {
        for (const orb of orbiters) {
          const idx = Math.floor(((elapsed * orb.speed + orb.phase) % (Math.PI * 2)) / (Math.PI * 2) * orb.points.length);
          const pt = orb.points[Math.abs(idx) % orb.points.length];
          orb.mesh.position.copy(pt);
        }
        if (!instant && !prefersReduced) {
          asteroidGroup.rotation.y += dt * 0.03;
        }
      }

      // CSV wireframe rotation
      if (csvGroup.visible && !instant && !prefersReduced) {
        wireMesh.rotation.y -= dt * 0.1;
        csvRing.obj.rotation.z += dt * 0.08;
      }

      if (!instant && !prefersReduced) {
        stars.rotation.y += dt * 0.004;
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

    // Initial render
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
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);

      proceduralTex.dispose();
      loadedRealTex?.dispose();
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

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className={`fixed inset-0 z-0 bg-black ${
        props.horizonMode ? 'pointer-events-none' : 'cursor-grab active:cursor-grabbing'
      }`}
    />
  );
}
