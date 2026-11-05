/**
 * Real-time 3D OWNER rank (WebGL, three.js), client-only and lazy-loaded.
 * Extruded obsidian crest with bevels and metal reflections, red neon rim,
 * glowing ∞ tube, horned crown, orbiting rune ring with crystals, rising
 * embers and a red glow. Intro: spins in from tiny with a double flip and a
 * flash; then it keeps rotating with a slow tilt. Pauses off-screen and frees
 * every GPU resource on unmount. Original artwork.
 */
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

const CREST: [number, number][] = [
  [50, 6], [60, 18], [80, 12], [74, 34], [88, 50], [74, 64], [78, 86], [58, 80], [50, 96],
  [42, 80], [22, 86], [26, 64], [12, 50], [26, 34], [20, 12], [40, 18],
];
const CROWN: [number, number][] = [[36, 26], [32, 12], [42, 22], [50, 8], [58, 22], [68, 12], [64, 26]];
// SVG space (0..100, y down) -> centred 3D units (y up).
const P = ([x, y]: [number, number]) => new THREE.Vector2((x - 50) / 50, (50 - y) / 50);

function outlineTube(pts: [number, number][], z: number, r: number, mat: THREE.Material) {
  const path = new THREE.CurvePath<THREE.Vector3>();
  pts.forEach((p, i) => {
    const a = P(p), b = P(pts[(i + 1) % pts.length]!);
    path.add(new THREE.LineCurve3(new THREE.Vector3(a.x, a.y, z), new THREE.Vector3(b.x, b.y, z)));
  });
  return new THREE.Mesh(new THREE.TubeGeometry(path, pts.length * 8, r, 8, true), mat);
}

function glowTexture(color: string) {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d")!; const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, color); grd.addColorStop(0.35, color.replace("1)", "0.45)")); grd.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

export default function OwnerRank3D({ size, onFail }: { size: number; onFail: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current; if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
    } catch { onFail(); return; }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.setSize(size, size);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = env;
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
    camera.position.set(0, 0, 5.2);

    const disposables: { dispose: () => void }[] = [env, pmrem];
    const track = <T extends { dispose: () => void }>(x: T) => (disposables.push(x), x);

    const root = new THREE.Group(); scene.add(root);
    const emblem = new THREE.Group(); root.add(emblem);

    // Crest: extruded, bevelled obsidian metal.
    const shape = new THREE.Shape(CREST.map(P));
    const crestGeo = track(new THREE.ExtrudeGeometry(shape, { depth: 0.22, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.045, bevelSegments: 4 }));
    crestGeo.translate(0, 0, -0.11);
    const obsidian = track(new THREE.MeshPhysicalMaterial({ color: 0x0b0b0d, metalness: 0.9, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.4 }));
    emblem.add(new THREE.Mesh(crestGeo, obsidian));
    const sideRed = track(new THREE.MeshStandardMaterial({ color: 0x400000, emissive: 0xff0000, emissiveIntensity: 0.55, metalness: 0.6, roughness: 0.35 }));
    const inner = new THREE.Mesh(track(new THREE.ExtrudeGeometry(shape, { depth: 0.18, bevelEnabled: false })), sideRed);
    inner.scale.set(1.035, 1.035, 1); inner.position.z = -0.09; emblem.add(inner);

    // Neon rims (front + back) and crown.
    const neon = track(new THREE.MeshBasicMaterial({ color: 0xff1f1f, toneMapped: false }));
    const rimF = outlineTube(CREST, 0.18, 0.028, neon), rimB = outlineTube(CREST, -0.18, 0.02, neon);
    track(rimF.geometry); track(rimB.geometry); emblem.add(rimF, rimB);
    const crownGeo = track(new THREE.ExtrudeGeometry(new THREE.Shape(CROWN.map(P)), { depth: 0.12, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.02, bevelSegments: 2 }));
    const crown = new THREE.Mesh(crownGeo, obsidian); crown.position.z = 0.24; emblem.add(crown);
    const crownRim = outlineTube(CROWN, 0.4, 0.018, neon); track(crownRim.geometry); emblem.add(crownRim);
    const gem = new THREE.Mesh(track(new THREE.OctahedronGeometry(0.06)), neon); gem.position.set(0, P([50, 14]).y, 0.42); emblem.add(gem);

    // ∞ core: glowing tube on a lemniscate.
    class Lemniscate extends THREE.Curve<THREE.Vector3> {
      constructor() { super(); }
      override getPoint(t: number, out = new THREE.Vector3()) {
        const a = t * Math.PI * 2, d = 1 + Math.sin(a) ** 2;
        return out.set((0.3 * Math.cos(a)) / d, (0.3 * Math.sin(a) * Math.cos(a)) / d - 0.08, 0.3 + 0.03 * Math.sin(a * 2));
      }
    }
    const hot = track(new THREE.MeshBasicMaterial({ color: 0xfff0f0, toneMapped: false }));
    const inf = new THREE.Mesh(track(new THREE.TubeGeometry(new Lemniscate(), 160, 0.032, 10, true)), hot); emblem.add(inf);
    const coreTex = track(glowTexture("rgba(255,40,40,1)"));
    const coreMat = track(new THREE.SpriteMaterial({ map: coreTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    const core = new THREE.Sprite(coreMat); core.scale.set(1.1, 1.1, 1); core.position.set(0, -0.08, 0.32); emblem.add(core);

    // Back face gets the same crown + ∞ + core, so the spin never shows a blank side.
    const back = new THREE.Group(); back.rotation.y = Math.PI;
    back.add(crown.clone(), crownRim.clone(), gem.clone(), inf.clone());
    const coreBack = core.clone(); back.add(coreBack); emblem.add(back);

    // Rune ring + orbiting crystals (outside the emblem's own rotation).
    const ring = new THREE.Group(); root.add(ring);
    const torus = new THREE.Mesh(track(new THREE.TorusGeometry(1.22, 0.012, 8, 160)), neon); ring.add(torus);
    const dashMat = track(new THREE.MeshBasicMaterial({ color: 0xb30000, toneMapped: false }));
    const dashGeo = track(new THREE.BoxGeometry(0.03, 0.09, 0.03));
    for (let i = 0; i < 24; i++) { const d = new THREE.Mesh(dashGeo, dashMat); const a = (i / 24) * Math.PI * 2; d.position.set(Math.cos(a) * 1.12, Math.sin(a) * 1.12, 0); d.rotation.z = a; ring.add(d); }
    const crystalGeo = track(new THREE.OctahedronGeometry(0.07));
    const crystals: THREE.Mesh[] = [];
    for (let i = 0; i < 8; i++) { const c = new THREE.Mesh(crystalGeo, neon); const a = (i / 8) * Math.PI * 2; c.position.set(Math.cos(a) * 1.32, Math.sin(a) * 1.32, 0); ring.add(c); crystals.push(c); }
    ring.rotation.x = 0.35;

    // Glow + embers + flash.
    const glowMat = track(new THREE.SpriteMaterial({ map: track(glowTexture("rgba(255,0,0,1)")), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.7 }));
    const glow = new THREE.Sprite(glowMat); glow.scale.set(3.4, 3.4, 1); glow.position.z = -0.6; root.add(glow);
    const flashMat = track(new THREE.SpriteMaterial({ map: track(glowTexture("rgba(255,220,220,1)")), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
    const flash = new THREE.Sprite(flashMat); flash.position.z = 0.8; root.add(flash);
    const N = 40, emberPos = new Float32Array(N * 3), emberSeed = new Float32Array(N);
    for (let i = 0; i < N; i++) { emberSeed[i] = Math.random(); emberPos[i * 3] = (Math.random() - 0.5) * 1.6; emberPos[i * 3 + 2] = (Math.random() - 0.5) * 0.8; }
    const emberGeo = track(new THREE.BufferGeometry()); emberGeo.setAttribute("position", new THREE.BufferAttribute(emberPos, 3));
    const emberMat = track(new THREE.PointsMaterial({ color: 0xff4a1a, size: 0.05, map: coreTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    root.add(new THREE.Points(emberGeo, emberMat));

    // Lights for metal highlights.
    scene.add(new THREE.AmbientLight(0x330000, 0.6));
    const key = new THREE.DirectionalLight(0xffffff, 2.2); key.position.set(2, 3, 4); scene.add(key);
    const redBack = new THREE.PointLight(0xff0000, 18, 8); redBack.position.set(0, 0, -1.6); scene.add(redBack);
    const redFront = new THREE.PointLight(0xff2a2a, 6, 6); redFront.position.set(-1.5, -1, 2); scene.add(redFront);

    // Animation loop (paused when off-screen or tab hidden).
    let visible = true, raf = 0, last = performance.now(); const t0 = last;
    const io = new IntersectionObserver(([e]) => { visible = !!e?.isIntersecting; });
    io.observe(el);
    const ease = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (!visible || document.hidden) { last = now; return; }
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const t = (now - t0) / 1000, k = ease(t / 1.5);
      // Intro: grows from tiny with a double flip, overshoots, then idles.
      const s = t < 1.5 ? k * (1 + 0.12 * Math.sin(k * Math.PI)) : 1;
      root.scale.setScalar(Math.max(0.001, s));
      const idle = Math.max(0, t - 1.5);
      emblem.rotation.y = t < 1.5 ? (1 - k) * -Math.PI * 4 : idle * 0.7;
      emblem.rotation.x = Math.sin(t * 0.8) * 0.18;
      root.position.y = Math.sin(t * 1.3) * 0.04;
      ring.rotation.z += dt * 0.9; crystals.forEach((c) => { c.rotation.y += dt * 3; });
      gem.rotation.y += dt * 2;
      const pulse = 0.8 + 0.25 * Math.sin(t * 5);
      core.scale.setScalar(1.05 * pulse); coreBack.scale.setScalar(1.05 * pulse); glowMat.opacity = 0.55 + 0.2 * Math.sin(t * 3);
      redBack.intensity = 14 + 6 * Math.sin(t * 4);
      const f = t > 1.1 && t < 1.9 ? Math.sin(((t - 1.1) / 0.8) * Math.PI) : 0;
      flashMat.opacity = f * 0.85; flash.scale.setScalar(1 + f * 2.6);
      for (let i = 0; i < N; i++) { const y = ((t * (0.25 + emberSeed[i]! * 0.35) + emberSeed[i]!) % 1) * 2.6 - 1.3; emberPos[i * 3 + 1] = y; }
      emberGeo.attributes.position!.needsUpdate = true;
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(loop);
    const lost = (e: Event) => { e.preventDefault(); onFail(); };
    renderer.domElement.addEventListener("webglcontextlost", lost);

    return () => {
      cancelAnimationFrame(raf); io.disconnect();
      renderer.domElement.removeEventListener("webglcontextlost", lost);
      disposables.forEach((d) => d.dispose());
      renderer.dispose(); renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, [size, onFail]);
  return <div ref={host} aria-hidden="true" style={{ width: size, height: size, filter: "drop-shadow(0 0 10px rgba(255,0,0,0.55))" }} />;
}
