import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

// ── 3D solar-glass production line for the login page ───────────────────────
// Furnace → rolling machine → annealing lehr → inspection → cutting bridge → robot picks
// each sheet and stacks it on a pallet. Everything is timed from one number: the ribbon speed.
// A maintenance technician in full PPE stands on the left in his own viewport.

const TAU = Math.PI * 2;

// Line layout (x along the line, ribbon on y = RIB_Y, z = across the line)
const RIB_Y = 0.95, RIB_W = 1.3, RIB_T = 0.03;
const X_THROAT = -6.15;                 // molten glass leaves the furnace
const X_ROLL = -5.85;                   // rolling machine
const X_LEHR0 = -5.35, X_LEHR1 = -0.7;  // annealing lehr
const X_INSPECT = 0.25;                 // inspection bridge
const X_CUT = 2.0;                      // cross-cut position
const SHEET_L = 1.1;                    // sheet length along the line
const X_PICK = X_CUT + 1.95;            // robot picks here
const X_ROBOT = X_PICK + 1.85;          // robot base
const PALLET = new THREE.Vector3(X_ROBOT, 0, 2.05);
const CYCLE = 6;                        // s per sheet → ribbon speed
const RIB_V = SHEET_L / CYCLE;
const STACK_MAX = 12;

type LabelDef = { title: string; unit: string; base: number; jitter: number; digits: number; extra: string; color: string; at: THREE.Vector3; person?: boolean };

function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

type Track = <T extends { dispose: () => void }>(x: T) => T;

// ── Maintenance technician: helmet, safety glasses, hi-vis vest, gloves, safety shoes, spanner ──
function buildWorker(track: Track) {
  const root = new THREE.Group();
  const mat = (color: number, roughness = 0.65, metalness = 0, extra: THREE.MeshStandardMaterialParameters = {}) =>
    track(new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra }));
  const skin = mat(0xC68B5F, 0.7), coverall = mat(0x1E3A8A, 0.85), vest = mat(0xFF7A1A, 0.55, 0, { emissive: 0x7C2D12, emissiveIntensity: 0.15 });
  const refl = mat(0xE5E7EB, 0.25, 0.7, { emissive: 0xCBD5E1, emissiveIntensity: 0.25 });
  const shoe = mat(0x111827, 0.45, 0.2), sole = mat(0xF59E0B, 0.6), toe = mat(0x6B7280, 0.3, 0.8);
  const helmet = mat(0xFACC15, 0.3, 0.05), glove = mat(0xF59E0B, 0.85), belt = mat(0x3B2A1E, 0.7);
  const chrome = mat(0xE5E7EB, 0.18, 1), dark = mat(0x0F172A, 0.4);
  const lens = track(new THREE.MeshStandardMaterial({ color: 0x0EA5E9, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.55 }));
  const mesh = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = root) => {
    const o = new THREE.Mesh(track(geo), m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; parent.add(o); return o;
  };
  const cap = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 8, 20);

  // legs + safety shoes
  for (const s of [-1, 1]) {
    const leg = new THREE.Group(); leg.position.set(s * 0.1, 0.93, 0); leg.rotation.z = s * 0.035; root.add(leg);
    mesh(cap(0.08, 0.66), coverall, 0, -0.41, 0, leg);
    for (const y of [-0.56, -0.63]) mesh(new THREE.CylinderGeometry(0.083, 0.083, 0.028, 24), refl, 0, y, 0, leg);
    const sh = mesh(cap(0.068, 0.17), shoe, 0, -0.86, 0.05, leg); sh.rotation.x = Math.PI / 2; sh.scale.set(1.1, 1, 0.78);
    mesh(new THREE.SphereGeometry(0.06, 16, 10, 0, TAU, 0, Math.PI / 2), toe, 0, -0.885, 0.17, leg).scale.set(1.15, 0.8, 1); // steel toe cap
    mesh(new THREE.BoxGeometry(0.15, 0.035, 0.32), sole, 0, -0.915, 0.05, leg);
  }
  // hips + tool belt
  mesh(new THREE.BoxGeometry(0.33, 0.17, 0.2), coverall, 0, 0.96, 0);
  mesh(new THREE.CylinderGeometry(0.175, 0.175, 0.055, 28), belt, 0, 1.02, 0).scale.set(1, 1, 0.72);
  mesh(new THREE.BoxGeometry(0.11, 0.13, 0.06), belt, 0.15, 0.95, 0.1);
  mesh(new THREE.BoxGeometry(0.03, 0.02, 0.012), chrome, 0, 1.02, 0.128);

  // torso + hi-vis vest (breathes)
  const torso = new THREE.Group(); torso.position.y = 1.02; root.add(torso);
  mesh(cap(0.17, 0.34), coverall, 0, 0.22, 0, torso).scale.set(1, 1, 0.72);
  mesh(cap(0.179, 0.27), vest, 0, 0.2, 0, torso).scale.set(1, 1, 0.77);
  for (const y of [0.1, 0.2]) mesh(new THREE.CylinderGeometry(0.181, 0.181, 0.03, 32), refl, 0, y, 0, torso).scale.set(1, 1, 0.78);
  for (const s of [-1, 1]) for (const z of [0.132, -0.132]) mesh(new THREE.BoxGeometry(0.035, 0.27, 0.012), refl, s * 0.075, 0.3, z, torso);
  mesh(new THREE.BoxGeometry(0.07, 0.045, 0.01), track(new THREE.MeshStandardMaterial({ color: 0xFFFFFF, roughness: 0.5 })), -0.085, 0.39, 0.134, torso); // ID badge

  // head (turns) — face, safety glasses, hard hat
  const head = new THREE.Group(); head.position.y = 1.5; root.add(head);
  mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 16), skin, 0, 0.02, 0, head);
  mesh(new THREE.SphereGeometry(0.115, 32, 24), skin, 0, 0.14, 0, head).scale.set(1, 1.08, 1);
  for (const s of [-1, 1]) {
    mesh(new THREE.SphereGeometry(0.026, 12, 10), skin, s * 0.114, 0.14, 0, head);
    mesh(new THREE.SphereGeometry(0.012, 10, 8), dark, s * 0.04, 0.155, 0.104, head);
  }
  mesh(new THREE.SphereGeometry(0.016, 10, 8), skin, 0, 0.13, 0.116, head);
  mesh(new THREE.BoxGeometry(0.045, 0.008, 0.006), track(new THREE.MeshStandardMaterial({ color: 0x7F1D1D })), 0, 0.095, 0.108, head);
  mesh(new THREE.BoxGeometry(0.2, 0.042, 0.02), lens, 0, 0.158, 0.11, head);                  // safety glasses
  mesh(new THREE.BoxGeometry(0.2, 0.008, 0.022), dark, 0, 0.181, 0.11, head);
  mesh(new THREE.SphereGeometry(0.132, 36, 18, 0, TAU, 0, Math.PI / 2), helmet, 0, 0.195, -0.005, head).scale.set(1, 0.92, 1.1);
  mesh(new THREE.CylinderGeometry(0.148, 0.148, 0.014, 36), helmet, 0, 0.198, 0.02, head).scale.set(1, 1, 1.12);
  mesh(new THREE.BoxGeometry(0.03, 0.025, 0.27), helmet, 0, 0.31, -0.005, head);              // ridge
  mesh(new THREE.BoxGeometry(0.06, 0.035, 0.005), track(new THREE.MeshStandardMaterial({ color: 0x1D4ED8 })), 0, 0.25, 0.138, head).rotation.x = -0.45; // logo

  // arms: left relaxed, right bent holding the spanner
  const arm = (s: number) => {
    const sh = new THREE.Group(); sh.position.set(s * 0.225, 1.44, 0); root.add(sh);
    mesh(new THREE.SphereGeometry(0.065, 16, 12), coverall, 0, 0, 0, sh);
    mesh(cap(0.056, 0.22), coverall, 0, -0.16, 0, sh);
    const el = new THREE.Group(); el.position.y = -0.31; sh.add(el);
    mesh(cap(0.05, 0.2), coverall, 0, -0.13, 0, el);
    mesh(new THREE.CylinderGeometry(0.056, 0.056, 0.05, 16), glove, 0, -0.24, 0, el);
    mesh(new THREE.SphereGeometry(0.058, 16, 12), glove, 0, -0.3, 0, el).scale.set(1, 1.2, 0.9);
    return { sh, el };
  };
  const L = arm(-1), R = arm(1);
  L.sh.rotation.z = -0.12; L.el.rotation.x = -0.12;
  R.sh.rotation.z = 0.1; R.sh.rotation.x = -0.3; R.el.rotation.x = -1.3;
  // spanner (open end on top, ring end below the fist)
  const sp = new THREE.Group(); sp.position.set(0, -0.3, 0.01); sp.rotation.x = 1.6; sp.rotation.z = -0.22; R.el.add(sp);
  mesh(new THREE.BoxGeometry(0.042, 0.36, 0.014), chrome, 0, 0.1, 0, sp);
  const jaw = mesh(new THREE.TorusGeometry(0.048, 0.017, 10, 28, Math.PI * 1.45), chrome, 0, 0.31, 0, sp);
  jaw.rotation.z = Math.PI / 2 - Math.PI * 1.725;
  mesh(new THREE.TorusGeometry(0.036, 0.014, 10, 24), chrome, 0, -0.11, 0, sp);

  // soft contact shadow
  const blob = track(canvasTexture(128, 128, c => {
    const g = c.createRadialGradient(64, 64, 4, 64, 64, 64); g.addColorStop(0, 'rgba(0,0,0,.55)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g; c.fillRect(0, 0, 128, 128);
  }));
  const shadow = new THREE.Mesh(track(new THREE.PlaneGeometry(0.9, 0.7)), track(new THREE.MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false })));
  shadow.rotation.x = -Math.PI / 2; shadow.position.set(0, 0.003, 0.05); root.add(shadow);

  return { root, torso, head, R };
}

export default function GlassLineScene3D({ onReady }: { onReady?: () => void }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const labelRefs = useRef<(HTMLDivElement | null)[]>([]);
  const valueRefs = useRef<(HTMLSpanElement | null)[]>([]);

  const labels = useRef<LabelDef[]>([
    { title: 'Furnace F-01',     unit: ' °C',    base: 1552, jitter: 3,    digits: 0, extra: ' · melt OK',        color: '#FB923C', at: new THREE.Vector3(-7.9, 3.05, 0) },
    { title: 'Rolling RM-01',    unit: ' mm',    base: 3.2,  jitter: 0.02, digits: 2, extra: ' · 4.6 m/min',      color: '#FBBF24', at: new THREE.Vector3(X_ROLL, 1.75, 0.3) },
    { title: 'Annealing lehr',   unit: ' °C',    base: 62,   jitter: 0.8,  digits: 0, extra: ' exit · zone 4 OK', color: '#F472B6', at: new THREE.Vector3(-2.9, 2.5, 0.2) },
    { title: 'Inspection',       unit: '% yield',base: 99.8, jitter: 0.05, digits: 1, extra: ' · 0 defects',      color: '#22D3EE', at: new THREE.Vector3(X_INSPECT, 1.85, 0) },
    { title: 'Cutting CL-01',    unit: '/min',   base: 10,   jitter: 0,    digits: 0, extra: ' · 2094×1038 mm',   color: '#A78BFA', at: new THREE.Vector3(X_CUT + 0.2, 2.65, 0) },
    { title: 'Robot R-01',       unit: ' kPa',   base: -78,  jitter: 1,    digits: 0, extra: ' vacuum · pick OK', color: '#34D399', at: new THREE.Vector3(X_ROBOT, 2.6, 0) },
    { title: 'Technician',       unit: '',       base: 0,    jitter: 0,    digits: 0, extra: 'PPE ✓ helmet · shoes · gloves', color: '#FACC15', at: new THREE.Vector3(0.3, 0.72, 0.1), person: true },
  ]).current;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch { return; } // no WebGL → page keeps its plain background

    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.autoClear = false;
    renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
    host.prepend(renderer.domElement);

    const disposables: { dispose: () => void }[] = [];
    const track: Track = x => { disposables.push(x); return x; };

    const scene = new THREE.Scene();
    const pmrem = track(new THREE.PMREMGenerator(renderer));
    const envTex = track(pmrem.fromScene(new RoomEnvironment(), 0.04).texture);
    scene.environment = envTex;

    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 200);
    const target = new THREE.Vector3(-1.0, 1.15, 0.2);
    const camDir = new THREE.Vector3(0.13, 0.33, 1).normalize();

    // ── Materials ──
    const std = (color: number, roughness: number, metalness: number, extra: THREE.MeshStandardMaterialParameters = {}) =>
      track(new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra }));
    const M = {
      steel: std(0xA9B4C4, 0.32, 0.9), dark: std(0x334155, 0.45, 0.6), frame: std(0x1E3A5F, 0.5, 0.5),
      yellow: std(0xF2B705, 0.5, 0.25), brick: std(0x9A3B1B, 0.9, 0), brickDark: std(0x5B2413, 0.9, 0),
      lehr: std(0xD6DEE8, 0.45, 0.35), lehrBand: std(0x2563EB, 0.4, 0.3), robot: std(0xF97316, 0.38, 0.3),
      rubber: std(0x111827, 0.8, 0.05), wood: std(0xB7793F, 0.85, 0), alu: std(0xCBD5E1, 0.3, 0.85),
      glass: track(new THREE.MeshPhysicalMaterial({ color: 0x2F8796, roughness: 0.12, metalness: 0, transparent: true, opacity: 0.62, envMapIntensity: 0.35, specularIntensity: 0.5 })),
      lehrWin: track(new THREE.MeshBasicMaterial({ color: 0x93C5FD, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide })),
      hot: track(new THREE.MeshBasicMaterial({ color: 0xFF8A1F })),
      ledG: track(new THREE.MeshBasicMaterial({ color: 0x34D399 })), ledC: track(new THREE.MeshBasicMaterial({ color: 0x22D3EE })),
    };

    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, parent: THREE.Object3D = scene, shadow = true) => {
      const m = new THREE.Mesh(track(geo), mat); m.position.set(x, y, z);
      m.castShadow = shadow; m.receiveShadow = true; parent.add(m); return m;
    };
    const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
    const cylZ = (r: number, len: number, seg = 24) => new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2);

    // ── Lights ──
    scene.add(new THREE.HemisphereLight(0xCFE3FF, 0x0B1A33, 0.5));
    const key = new THREE.DirectionalLight(0xFFFFFF, 2.1);
    key.position.set(-4, 14, 10); key.castShadow = true; key.shadow.mapSize.set(2048, 1024);
    Object.assign(key.shadow.camera, { left: -12, right: 12, top: 7, bottom: -7, near: 1, far: 45 });
    key.shadow.bias = -0.0005; key.shadow.radius = 4;
    scene.add(key);
    const furnaceGlow = new THREE.PointLight(0xFF7A1A, 30, 7, 1.6); furnaceGlow.position.set(X_THROAT + 0.3, 1.4, 0.9); scene.add(furnaceGlow);
    const rim = new THREE.PointLight(0x22D3EE, 14, 14); rim.position.set(3, 3.5, -4); scene.add(rim);

    // ── Floor ──
    const floorTex = track(canvasTexture(1024, 1024, c => {
      const g = c.createRadialGradient(512, 512, 40, 512, 512, 512);
      g.addColorStop(0, 'rgba(30,64,120,0.95)'); g.addColorStop(0.55, 'rgba(15,40,85,0.75)'); g.addColorStop(1, 'rgba(8,24,52,0)');
      c.fillStyle = g; c.fillRect(0, 0, 1024, 1024);
      c.globalCompositeOperation = 'source-atop';
      for (let i = 0; i <= 1024; i += 32) {
        c.strokeStyle = i % 128 === 0 ? 'rgba(96,165,250,0.42)' : 'rgba(96,165,250,0.14)'; c.lineWidth = i % 128 === 0 ? 2 : 1;
        c.beginPath(); c.moveTo(i, 0); c.lineTo(i, 1024); c.stroke(); c.beginPath(); c.moveTo(0, i); c.lineTo(1024, i); c.stroke();
      }
    }));
    const floor = add(new THREE.PlaneGeometry(40, 40), track(new THREE.MeshBasicMaterial({ map: floorTex, transparent: true, depthWrite: false })), -0.5, 0, 0.5, scene, false);
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = false;
    const shadowCatch = add(new THREE.PlaneGeometry(26, 14), track(new THREE.ShadowMaterial({ opacity: 0.4 })), -0.5, 0.005, 0.5, scene, false);
    shadowCatch.rotation.x = -Math.PI / 2;
    const hazard = track(canvasTexture(512, 32, c => {
      c.fillStyle = '#F2B705'; c.fillRect(0, 0, 512, 32); c.fillStyle = '#111827';
      for (let x = -32; x < 544; x += 32) { c.beginPath(); c.moveTo(x, 32); c.lineTo(x + 16, 32); c.lineTo(x + 32, 0); c.lineTo(x + 16, 0); c.fill(); }
    }));
    hazard.wrapS = THREE.RepeatWrapping; hazard.repeat.set(7, 1);
    add(new THREE.PlaneGeometry(12, 0.13), track(new THREE.MeshStandardMaterial({ map: hazard, roughness: 0.7 })), -3.4, 0.01, 1.7, scene, false).rotation.x = -Math.PI / 2;

    const disposeLater: THREE.Material[] = [];
    const flicker: { m: THREE.MeshBasicMaterial; base: THREE.Color; seed: number }[] = [];
    const glowMat = (hex: number) => { const m = track(new THREE.MeshBasicMaterial({ color: hex })); flicker.push({ m, base: new THREE.Color(hex), seed: Math.random() * 10 }); return m; };

    // ── 1. Melting furnace ──
    const FX0 = -9.3, FX1 = X_THROAT - 0.45, FW = 2.6, FH = 1.75; const fcx = (FX0 + FX1) / 2, flen = FX1 - FX0;
    add(box(flen, FH, FW), M.brick, fcx, FH / 2, 0);
    add(box(flen + 0.1, 0.18, FW + 0.1), M.brickDark, fcx, 0.09, 0);
    const crown = add(new THREE.CylinderGeometry(FW / 2, FW / 2, flen, 40, 1, false, 0, Math.PI).rotateZ(Math.PI / 2), M.brickDark, fcx, FH, 0);
    crown.scale.set(1, 0.42, 1);
    for (let x = FX0 + 0.15; x <= FX1 - 0.1; x += 0.52) for (const z of [-(FW / 2 + 0.06), FW / 2 + 0.06]) add(box(0.12, FH + 0.62, 0.12), M.dark, x, (FH + 0.62) / 2, z); // buckstays
    for (let x = FX0 + 0.15; x <= FX1 - 0.1; x += 1.04) add(box(0.05, 0.05, FW + 0.3), M.dark, x, FH + 0.6, 0);               // tie rods
    for (let i = 0; i < 4; i++) {                                                                                               // peep holes + burner ports
      const x = FX0 + 0.45 + i * (flen - 0.9) / 3;
      add(box(0.16, 0.12, 0.02), glowMat(0xFF9F43), x, 1.05, FW / 2 + 0.005, scene, false);
      add(box(0.22, 0.2, 0.16), M.dark, x, 0.55, FW / 2 + 0.08);
      add(cylZ(0.06, 0.02, 16), glowMat(0x60A5FA), x, 0.55, FW / 2 + 0.165, scene, false);
    }
    // throat + forehearth where the melt leaves
    add(box(0.5, 1.1, 1.7), M.brick, X_THROAT - 0.2, 0.55, 0);
    add(box(0.52, 0.08, 1.4), glowMat(0xFF8A1F), X_THROAT - 0.2, RIB_Y + 0.02, 0, scene, false);
    // batch charger at the back wall
    add(box(0.5, 0.4, 0.9), M.frame, FX0 - 0.25, 0.95, 0);
    add(new THREE.CylinderGeometry(0.55, 0.12, 0.7, 4).rotateY(Math.PI / 4), M.alu, FX0 - 0.3, 1.55, 0);
    // flue duct + stack with smoke
    add(box(0.6, 0.6, 1.1), M.brickDark, FX0 + 0.6, 0.6, -(FW / 2 + 0.55));
    const STACK = new THREE.Vector3(FX0 + 0.6, 0, -(FW / 2 + 1.3));
    add(new THREE.CylinderGeometry(0.3, 0.42, 4.2, 28), M.brickDark, STACK.x, 2.1, STACK.z);
    add(new THREE.CylinderGeometry(0.33, 0.33, 0.12, 28), M.dark, STACK.x, 4.2, STACK.z);
    const smokeMat = track(new THREE.MeshBasicMaterial({ color: 0xCBD5E1, transparent: true, opacity: 0.3, depthWrite: false }));
    const smoke = Array.from({ length: 6 }, (_, i) => {
      const s = new THREE.Mesh(track(new THREE.SphereGeometry(0.28, 14, 10)), smokeMat.clone()); disposeLater.push(s.material as THREE.Material);
      s.userData.phase = i / 6; scene.add(s); return s;
    });

    // ── 2. Rolling machine ──
    const rollers: { obj: THREE.Object3D; rate: number }[] = [];
    for (const s of [1, -1]) {
      const r = add(cylZ(0.15, RIB_W + 0.25, 32), M.steel, X_ROLL, RIB_Y + s * 0.17, 0);
      rollers.push({ obj: r, rate: s * RIB_V / 0.15 });
    }
    for (const z of [-(RIB_W / 2 + 0.25), RIB_W / 2 + 0.25]) add(box(0.5, 1.6, 0.14), M.frame, X_ROLL, 0.8, z);
    add(box(0.5, 0.12, RIB_W + 0.65), M.frame, X_ROLL, 1.62, 0);
    add(cylZ(0.16, 0.42, 24), M.lehrBand, X_ROLL, RIB_Y + 0.17, RIB_W / 2 + 0.55);           // drive motor
    add(box(0.55, 0.08, 1.4), glowMat(0xFFB347), (X_THROAT + X_ROLL) / 2 - 0.05, RIB_Y, 0, scene, false); // melt into the rollers

    // ── Glass ribbon: hot (emissive) → annealed → cold, patterned surface scrolls at ribbon speed ──
    const ribLen = X_CUT - X_ROLL;
    const pattern = track(canvasTexture(256, 64, c => {
      c.fillStyle = '#ffffff'; c.fillRect(0, 0, 256, 64);
      c.strokeStyle = 'rgba(120,170,190,0.55)'; c.lineWidth = 1.2;
      for (let x = -64; x < 320; x += 8) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x + 24, 64); c.stroke(); }
    }));
    pattern.wrapS = THREE.RepeatWrapping; const patRepeat = ribLen / 0.6; pattern.repeat.set(patRepeat, 1);
    // hot glass: an unlit glowing layer on the ribbon, bright orange at the rollers fading out by the lehr exit
    const hotLen = X_LEHR1 - 0.2 - X_ROLL;
    const heat = track(canvasTexture(1024, 4, c => {
      const g = c.createLinearGradient(0, 0, 1024, 0), f = (x: number) => (x - X_ROLL) / hotLen;
      g.addColorStop(0, 'rgba(255,200,90,1)'); g.addColorStop(f(X_LEHR0), 'rgba(255,128,20,1)'); g.addColorStop(f(X_LEHR0 + 1.5), 'rgba(235,70,0,.95)');
      g.addColorStop(f(X_LEHR1 - 1.6), 'rgba(150,25,0,.75)'); g.addColorStop(1, 'rgba(90,10,0,0)');
      c.fillStyle = g; c.fillRect(0, 0, 1024, 4);
    }));
    const ribbonMat = track(new THREE.MeshPhysicalMaterial({ color: 0x2F8796, map: pattern, roughness: 0.12, transparent: true, opacity: 0.8, envMapIntensity: 0.35, specularIntensity: 0.5 }));
    add(box(ribLen, RIB_T, RIB_W), ribbonMat, X_ROLL + ribLen / 2, RIB_Y, 0, scene, false);
    const hotLayer = add(new THREE.PlaneGeometry(hotLen, RIB_W - 0.02).rotateX(-Math.PI / 2), track(new THREE.MeshBasicMaterial({ map: heat, transparent: true, depthWrite: false, toneMapped: false })), X_ROLL + hotLen / 2, RIB_Y + RIB_T / 2 + 0.003, 0, scene, false);
    hotLayer.renderOrder = 1;
    const lehrGlow = new THREE.PointLight(0xFF6A00, 10, 3.2, 1.5); lehrGlow.position.set(X_LEHR0 + 0.9, RIB_Y + 0.25, 0); scene.add(lehrGlow);
    const growing = add(box(1, RIB_T, RIB_W), M.glass, X_CUT, RIB_Y, 0, scene, false); // ribbon past the cut line
    growing.geometry.translate(0.5, 0, 0);

    // table rollers under the ribbon + run-out conveyor
    for (let x = X_ROLL + 0.45; x < X_PICK + 0.75; x += 0.34) {
      const r = add(cylZ(0.055, RIB_W + 0.1, 14), M.steel, x, RIB_Y - RIB_T / 2 - 0.056, 0, scene, false);
      rollers.push({ obj: r, rate: -RIB_V / 0.055 });
    }
    for (const z of [-(RIB_W / 2 + 0.12), RIB_W / 2 + 0.12]) {
      add(box(X_PICK + 0.8 - X_LEHR1, 0.14, 0.06), M.yellow, (X_PICK + 0.8 + X_LEHR1) / 2, RIB_Y - 0.12, z);
      for (let x = X_LEHR1 + 0.3; x < X_PICK + 0.8; x += 1.3) add(box(0.08, RIB_Y - 0.15, 0.08), M.yellow, x, (RIB_Y - 0.15) / 2, z);
    }

    // ── 3. Annealing lehr (front wall see-through) ──
    const lehrL = X_LEHR1 - X_LEHR0, lcx = (X_LEHR0 + X_LEHR1) / 2, lz = RIB_W / 2 + 0.28, ly0 = RIB_Y - 0.4, ly1 = RIB_Y + 0.42;
    add(box(lehrL, ly1 - ly0, 0.06), std(0x1F2937, 0.9, 0.1), lcx, (ly0 + ly1) / 2, -lz);     // back wall (insulated, dark inside)
    add(box(lehrL, 0.02, 2 * lz + 0.06), M.lehrWin, lcx, ly1, 0, scene, false).renderOrder = 2;   // see-through roof (cut-away)
    for (const z of [-lz, lz]) add(box(lehrL, 0.06, 0.07), M.lehr, lcx, ly1, z);                     // roof rails
    add(box(lehrL, 0.1, 2 * lz + 0.06), M.dark, lcx, ly0, 0);                                  // floor
    add(box(lehrL, ly1 - ly0, 0.02), M.lehrWin, lcx, (ly0 + ly1) / 2, lz, scene, false).renderOrder = 2;
    for (let i = 0; i <= 4; i++) {                                                             // zone ribs, legs, exhaust fans
      const x = X_LEHR0 + i * lehrL / 4;
      add(box(0.09, ly1 - ly0 + 0.12, 2 * lz + 0.14), M.lehrBand, x, (ly0 + ly1) / 2, 0);
      for (const z of [-lz, lz]) add(box(0.08, ly0, 0.08), M.dark, x, ly0 / 2, z);
      if (i < 4) add(new THREE.CylinderGeometry(0.11, 0.11, 0.3, 18), M.alu, x + lehrL / 8, ly1 + 0.19, -0.2);
    }

    // ── 4. Inspection bridge with scanning beam ──
    const bridge = (x: number, h: number) => {
      for (const z of [-(RIB_W / 2 + 0.35), RIB_W / 2 + 0.35]) add(box(0.12, h, 0.12), M.frame, x, h / 2, z);
      add(box(0.2, 0.16, RIB_W + 0.95), M.frame, x, h, 0);
    };
    bridge(X_INSPECT, 1.75);
    add(box(0.12, 0.08, RIB_W + 0.1), M.dark, X_INSPECT, 1.55, 0);
    add(box(0.04, 0.02, RIB_W), M.ledC, X_INSPECT, 1.505, 0, scene, false);
    const beamMat = track(new THREE.MeshBasicMaterial({ color: 0x22D3EE, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    const beamGeo = new THREE.BufferGeometry();
    beamGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 1.5, -RIB_W / 2, 0, 1.5, RIB_W / 2, -0.25, RIB_Y + 0.02, RIB_W / 2, 0, 1.5, -RIB_W / 2, -0.25, RIB_Y + 0.02, RIB_W / 2, -0.25, RIB_Y + 0.02, -RIB_W / 2], 3));
    add(beamGeo, beamMat, X_INSPECT, 0, 0, scene, false);

    // ── 5. Cutting bridge: head scores across the ribbon just before each cut ──
    bridge(X_CUT, 1.6);
    const head = new THREE.Group(); head.position.set(X_CUT, 0, 0); scene.add(head);
    add(box(0.26, 0.2, 0.22), M.lehrBand, 0, 1.42, 0, head);
    const spindle = add(new THREE.CylinderGeometry(0.025, 0.025, 0.42), M.steel, 0, 1.17, 0, head);
    add(cylZ(0.035, 0.012, 16), M.dark, 0, RIB_Y + 0.05, 0, head);
    const spark = add(new THREE.SphereGeometry(0.035, 10, 8), track(new THREE.MeshBasicMaterial({ color: 0xE0F2FE })), 0, RIB_Y + 0.03, 0, head, false);

    // cut sheets + pallet stack
    const sheetGeo = track(new THREE.BoxGeometry(SHEET_L, RIB_T, RIB_W));
    const sheet = new THREE.Mesh(sheetGeo, M.glass); sheet.castShadow = true; scene.add(sheet);
    add(box(1.4, 0.14, 1.45), M.wood, PALLET.x, 0.07, PALLET.z);
    for (const dx of [-0.55, 0, 0.55]) add(box(0.14, 0.05, 1.45), M.dark, PALLET.x + dx, 0.165, PALLET.z, scene, false);
    const palletTop = 0.19;
    const stack = Array.from({ length: STACK_MAX }, (_, i) => {
      const s = new THREE.Mesh(sheetGeo, M.glass); s.rotation.y = Math.PI / 2;
      s.position.set(PALLET.x, palletTop + RIB_T * (i + 0.5) + i * 0.006, PALLET.z); s.visible = false; scene.add(s); return s;
    });

    // ── 6. Robot (yaw + 2-link arm + wrist kept vertical, vacuum gripper) ──
    const H0 = 1.0, L1 = 1.3, L2 = 1.2, L3 = 0.42;
    add(box(0.8, 0.35, 0.8), M.dark, X_ROBOT, 0.175, 0);
    const yawG = new THREE.Group(); yawG.position.set(X_ROBOT, 0, 0); scene.add(yawG);
    add(new THREE.CylinderGeometry(0.34, 0.38, 0.32, 32), M.robot, 0, 0.51, 0, yawG);
    add(box(0.42, 0.42, 0.46), M.robot, 0, 0.85, 0, yawG);
    const shoulder = new THREE.Group(); shoulder.position.set(0, H0, 0); yawG.add(shoulder);
    add(cylZ(0.17, 0.5, 24), M.dark, 0, 0, 0, shoulder);
    const upper = add(box(L1, 0.2, 0.24), M.robot, L1 / 2, 0, 0, shoulder);
    const elbow = new THREE.Group(); elbow.position.set(L1, 0, 0); shoulder.add(elbow);
    add(cylZ(0.13, 0.36, 24), M.dark, 0, 0, 0, elbow);
    add(box(L2, 0.15, 0.16), M.robot, L2 / 2, 0, 0, elbow);
    const wrist = new THREE.Group(); wrist.position.set(L2, 0, 0); elbow.add(wrist);
    add(new THREE.SphereGeometry(0.09, 16, 12), M.dark, 0, 0, 0, wrist);
    add(new THREE.CylinderGeometry(0.045, 0.045, L3 - 0.06), M.steel, 0, -(L3 - 0.06) / 2, 0, wrist);
    add(box(0.9, 0.035, 0.06), M.alu, 0, -L3 + 0.055, 0, wrist); add(box(0.06, 0.035, 0.9), M.alu, 0, -L3 + 0.055, 0, wrist);
    for (const [cx, cz] of [[0.42, 0], [-0.42, 0], [0, 0.42], [0, -0.42]]) add(new THREE.CylinderGeometry(0.045, 0.06, 0.035, 16), M.rubber, cx, -L3 + 0.02, cz, wrist);
    upper.castShadow = true;
    const ik = (r: number, wy: number) => {
      const h = wy - H0, d = Math.min(Math.hypot(r, h), L1 + L2 - 1e-3);
      const g = Math.acos(THREE.MathUtils.clamp((d * d - L1 * L1 - L2 * L2) / (2 * L1 * L2), -1, 1));
      const a = Math.atan2(h, r) + Math.atan2(L2 * Math.sin(g), L1 + L2 * Math.cos(g));
      return { a, b: -g };
    };
    const rPick = X_ROBOT - X_PICK, rPal = PALLET.z;
    const gripY = (surface: number) => surface + L3;
    const yawPick = Math.PI, yawPal = Math.PI * 1.5, yUp = 2.05;
    // safety fence around the robot cell
    const meshTex = track(canvasTexture(64, 64, c => { c.strokeStyle = 'rgba(203,213,225,.9)'; c.lineWidth = 2; for (let i = 0; i <= 64; i += 16) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, 64); c.stroke(); c.beginPath(); c.moveTo(0, i); c.lineTo(64, i); c.stroke(); } }));
    meshTex.wrapS = meshTex.wrapT = THREE.RepeatWrapping; meshTex.repeat.set(8, 4);
    const fenceMat = track(new THREE.MeshBasicMaterial({ map: meshTex, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }));
    const fence = (x0: number, z0: number, x1: number, z1: number) => {
      const len = Math.hypot(x1 - x0, z1 - z0), p = add(new THREE.PlaneGeometry(len, 1.5), fenceMat, (x0 + x1) / 2, 0.85, (z0 + z1) / 2, scene, false);
      p.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
      for (const [x, z] of [[x0, z0], [x1, z1]]) add(box(0.07, 1.7, 0.07), M.yellow, x, 0.85, z);
    };
    fence(X_PICK + 0.9, -1.4, X_ROBOT + 1.5, -1.4); fence(X_ROBOT + 1.5, -1.4, X_ROBOT + 1.5, 3.0);

    // ── IoT: sensors, pulse rings, gateway, data packets ──
    const gwTop = new THREE.Vector3(-3.2, 2.55, -1.9);
    add(new THREE.CylinderGeometry(0.05, 0.06, gwTop.y, 16), M.dark, gwTop.x, gwTop.y / 2, gwTop.z);
    add(box(0.46, 0.34, 0.2), std(0xE2E8F0, 0.4, 0.2), gwTop.x, gwTop.y, gwTop.z);
    for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.015, 0.015, 0.5), M.dark, gwTop.x + s * 0.14, gwTop.y + 0.4, gwTop.z);
    const waves = [0, 1, 2].map(i => {
      const w = add(new THREE.TorusGeometry(0.25 + i * 0.18, 0.016, 8, 32, Math.PI * 0.6), track(new THREE.MeshBasicMaterial({ color: 0xA78BFA, transparent: true, opacity: 0.6 })), gwTop.x, gwTop.y + 0.55, gwTop.z, scene, false);
      w.rotation.z = Math.PI * 0.2; return w;
    });
    const sensorPts = [
      new THREE.Vector3(fcx, FH + FW / 2 * 0.42 + 0.03, 0.3),
      new THREE.Vector3(X_LEHR0 + lehrL * 0.62, ly1 + 0.07, 0.4),
      new THREE.Vector3(X_INSPECT, 1.86, 0.3),
      new THREE.Vector3(X_CUT, 1.71, -0.3),
      new THREE.Vector3(X_ROBOT + 0.3, 0.38, 0.3),
    ];
    const ringGeo = track(new THREE.RingGeometry(0.07, 0.095, 32).rotateX(-Math.PI / 2));
    const packetGeo = track(new THREE.SphereGeometry(0.045, 10, 10));
    const rings: THREE.Mesh[] = [], packets: { m: THREE.Mesh; curve: THREE.QuadraticBezierCurve3; phase: number }[] = [];
    sensorPts.forEach((p, i) => {
      add(new THREE.CylinderGeometry(0.07, 0.07, 0.06, 20), M.dark, p.x, p.y - 0.02, p.z, scene, false);
      add(new THREE.SphereGeometry(0.03, 10, 10), M.ledG, p.x, p.y + 0.02, p.z, scene, false);
      const ring = new THREE.Mesh(ringGeo, track(new THREE.MeshBasicMaterial({ color: 0x34D399, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false })));
      ring.position.copy(p); ring.userData.phase = i * 0.37; scene.add(ring); rings.push(ring);
      const ctrl = p.clone().lerp(gwTop, 0.5); ctrl.y = Math.max(p.y, gwTop.y) + 1.2;
      const curve = new THREE.QuadraticBezierCurve3(p.clone(), ctrl, gwTop.clone());
      const line = new THREE.Line(track(new THREE.BufferGeometry().setFromPoints(curve.getPoints(40))), track(new THREE.LineDashedMaterial({ color: 0x22D3EE, dashSize: 0.08, gapSize: 0.1, transparent: true, opacity: 0.3 })));
      line.computeLineDistances(); scene.add(line);
      for (let j = 0; j < 3; j++) { const m = new THREE.Mesh(packetGeo, M.ledC); scene.add(m); packets.push({ m, curve, phase: j / 3 + i * 0.13 }); }
    });

    // ── Technician: own scene + camera, drawn in a viewport on the left ──
    const pScene = new THREE.Scene(); pScene.environment = envTex;
    pScene.add(new THREE.HemisphereLight(0xDCEBFF, 0x0B1A33, 0.7));
    const pKey = new THREE.DirectionalLight(0xFFFFFF, 2.4); pKey.position.set(-2, 5, 4); pScene.add(pKey);
    const pWarm = new THREE.PointLight(0xFF8A3D, 6, 6); pWarm.position.set(1.6, 1.4, -0.6); pScene.add(pWarm);   // glow from the line
    const pCool = new THREE.PointLight(0x22D3EE, 3, 6); pCool.position.set(-1.4, 1.8, -0.8); pScene.add(pCool);
    const worker = buildWorker(track); worker.root.rotation.y = 0.38; pScene.add(worker.root);
    const pCam = new THREE.PerspectiveCamera(24, 0.5, 0.1, 30);
    pCam.position.set(0.55, 1.15, 4.9); pCam.lookAt(0, 0.95, 0);
    const pRect = { x: 0, y: 0, w: 1, h: 1, show: true };

    // ── Resize / framing ──
    let w = 1, h = 1;
    const resize = () => {
      w = host.clientWidth || 1; h = host.clientHeight || 1;
      renderer.setSize(w, h, false);
      const mobile = window.innerWidth <= 900, aspect = w / h;
      camera.aspect = aspect;
      const cx = mobile ? 0.58 : 0.415, cy = mobile ? 0.66 : 0.7;
      const frac = mobile ? 1.25 : 0.5, sceneW = 18.5, vFov = THREE.MathUtils.degToRad(camera.fov);
      camera.userData.dist = Math.max(12, (sceneW / frac) / (2 * Math.tan(vFov / 2) * aspect));
      camera.setViewOffset(w, h, (0.5 - cx) * w, (0.5 - cy) * h, w, h);
      camera.updateProjectionMatrix();
      // technician viewport (y measured from the bottom of the canvas)
      const ph = mobile ? 165 : Math.max(220, Math.min(h * 0.56, 560, h - 400)), pw = ph * 0.52;
      pRect.w = pw; pRect.h = ph;
      pRect.x = mobile ? 4 : Math.max(10, w * 0.012);
      pRect.y = mobile ? h - 312 : h * 0.015;
      pCam.aspect = pw / ph; pCam.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize); ro.observe(host);

    const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
    const onMove = (e: PointerEvent) => { mouse.tx = (e.clientX / window.innerWidth) * 2 - 1; mouse.ty = (e.clientY / window.innerHeight) * 2 - 1; };
    window.addEventListener('pointermove', onMove, { passive: true });

    const tick = () => labels.forEach((l, i) => {
      const el = valueRefs.current[i]; if (!el) return;
      if (l.person) { el.textContent = l.extra; return; }
      const v = l.base + (l.jitter ? (Math.random() * 2 - 1) * l.jitter : 0);
      el.textContent = v.toLocaleString('en-US', { minimumFractionDigits: l.digits, maximumFractionDigits: l.digits }) + l.unit + l.extra;
    });
    tick();
    const tickId = reduceMotion ? 0 : window.setInterval(tick, 1100);

    const clock = new THREE.Clock();
    const v3 = new THREE.Vector3(), yAxis = new THREE.Vector3(0, 1, 0);
    let raf = 0, readySent = false;

    const frame = () => {
      const t = reduceMotion ? CYCLE * 3 + 2.6 : clock.getElapsedTime();
      const cycleIdx = Math.floor(t / CYCLE), ph = (t % CYCLE) / CYCLE;

      // ribbon + rollers
      pattern.offset.x = -(RIB_V * t) * patRepeat / ribLen;
      rollers.forEach(r => { r.obj.rotation.z = r.rate * t; });
      growing.scale.x = Math.max(ph * SHEET_L, 0.001);

      // cutting head: score across in the last 15 % of the cycle, then return
      const scoring = ph > 0.85;
      head.position.z = scoring ? lerp(-RIB_W / 2, RIB_W / 2, smooth(0.85, 0.99, ph)) : lerp(RIB_W / 2, -RIB_W / 2, smooth(0.05, 0.6, ph));
      spindle.position.y = scoring ? 1.17 : 1.24; spark.visible = scoring && !reduceMotion;
      spark.scale.setScalar(0.6 + Math.random() * 0.8);

      // robot cycle for the sheet cut at the start of this cycle
      const placed = cycleIdx + (ph >= 0.85 ? 1 : 0);
      const nOnPallet = placed % (STACK_MAX + 1);
      const stackTop = (n: number) => palletTop + RIB_T * n + n * 0.006;
      const placeY = gripY(stackTop(cycleIdx % (STACK_MAX + 1)) + RIB_T);
      const pickY = gripY(RIB_Y + RIB_T / 2);
      type Pose = [number, number, number];
      const hp: Pose = [yawPick, rPick, yUp], pk: Pose = [yawPick, rPick, pickY], hl: Pose = [yawPal, rPal, yUp], pl: Pose = [yawPal, rPal, placeY];
      const seg: [number, number, Pose, Pose][] = [[0, 0.25, hl, hp], [0.25, 0.35, hp, pk], [0.35, 0.42, pk, pk], [0.42, 0.52, pk, hp], [0.52, 0.72, hp, hl], [0.72, 0.82, hl, pl], [0.82, 0.88, pl, pl], [0.88, 1.0, pl, hl]];
      const [s0, s1, A, B] = seg.find(s => ph >= s[0] && ph < s[1]) ?? seg[0];
      const k = smooth(s0, s1, ph);
      const yaw = lerp(A[0], B[0], k), rr = lerp(A[1], B[1], k), wy = lerp(A[2], B[2], k);
      const { a, b } = ik(rr, wy);
      yawG.rotation.y = yaw; shoulder.rotation.z = a; elbow.rotation.z = b; wrist.rotation.z = -(a + b);

      // current sheet: travels to the pick point, then rides on the gripper until released
      if (ph < 0.42) {
        sheet.position.set(lerp(X_CUT + SHEET_L / 2, X_PICK, smooth(0, 0.25, ph)), RIB_Y, 0); sheet.rotation.y = 0; sheet.visible = true;
      } else if (ph < 0.85) {
        sheet.position.set(X_ROBOT + Math.cos(yaw) * rr, wy - L3 - RIB_T / 2, -Math.sin(yaw) * rr); sheet.rotation.y = yaw - Math.PI; sheet.visible = true;
      } else sheet.visible = false;
      stack.forEach((s, i) => { s.visible = i < nOnPallet; });

      // furnace glow, smoke, IoT
      const fl = 0.85 + 0.15 * Math.sin(t * 7.3) * Math.sin(t * 3.1 + 1);
      furnaceGlow.intensity = 30 * fl; lehrGlow.intensity = 10 * fl;
      flicker.forEach(f => f.m.color.copy(f.base).multiplyScalar(0.8 + 0.2 * Math.sin(t * 6 + f.seed)));
      smoke.forEach(s => {
        const p = (t * 0.12 + s.userData.phase) % 1;
        s.position.set(STACK.x + p * 0.9, 4.3 + p * 2.2, STACK.z + Math.sin(p * 5 + s.userData.phase * 9) * 0.15);
        s.scale.setScalar(0.6 + p * 1.8); (s.material as THREE.MeshBasicMaterial).opacity = 0.32 * (1 - p);
      });
      rings.forEach(r => { const p = (t * 0.65 + r.userData.phase) % 1; r.scale.setScalar(1 + p * 4); (r.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - p); });
      packets.forEach(p => p.m.position.copy(p.curve.getPoint((t * 0.3 + p.phase) % 1)));
      waves.forEach((wv, i) => { (wv.material as THREE.MeshBasicMaterial).opacity = 0.15 + 0.75 * Math.max(0, Math.sin(t * 3 - i * 0.9)); });
      beamMat.opacity = 0.12 + 0.08 * Math.sin(t * 9);

      // technician idle: breathing, looking along the line, tapping the spanner
      worker.torso.scale.y = 1 + Math.sin(t * 1.6) * 0.012;
      worker.head.rotation.y = Math.sin(t * 0.45) * 0.35 + 0.1;
      worker.R.el.rotation.x = -1.3 + Math.sin(t * 1.3) * 0.08;

      // camera: slow drift + parallax
      mouse.x += (mouse.tx - mouse.x) * 0.04; mouse.y += (mouse.ty - mouse.y) * 0.04;
      const dist = camera.userData.dist as number;
      v3.copy(camDir).applyAxisAngle(yAxis, Math.sin(t * 0.07) * 0.08 + mouse.x * 0.1);
      v3.y += mouse.y * 0.04; v3.normalize().multiplyScalar(dist);
      camera.position.copy(target).add(v3); camera.lookAt(target);
      pCam.position.x = 0.55 + mouse.x * 0.25; pCam.lookAt(0, 0.95, 0);

      // draw: plant, then technician on top
      renderer.setScissorTest(false); renderer.setViewport(0, 0, w, h); renderer.clear();
      renderer.render(scene, camera);
      if (pRect.show) {
        renderer.setScissorTest(true);
        renderer.setScissor(pRect.x, pRect.y, pRect.w, pRect.h); renderer.setViewport(pRect.x, pRect.y, pRect.w, pRect.h);
        renderer.clearDepth(); renderer.render(pScene, pCam);
        renderer.setScissorTest(false);
      }

      // floating labels
      labels.forEach((l, i) => {
        const el = labelRefs.current[i]; if (!el) return;
        let x: number, y: number;
        if (l.person) {
          v3.copy(l.at).project(pCam);
          x = pRect.x + (v3.x * 0.5 + 0.5) * pRect.w; y = h - pRect.y - pRect.h + (-v3.y * 0.5 + 0.5) * pRect.h;
        } else {
          v3.copy(l.at).project(camera);
          x = (v3.x * 0.5 + 0.5) * w; y = (-v3.y * 0.5 + 0.5) * h;
        }
        const vis = v3.z < 1 && x > -40 && x < w + 40 && y > -40 && y < h + 40;
        el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        el.style.opacity = vis ? '1' : '0';
      });

      if (!readySent) { readySent = true; onReady?.(); }
      if (!reduceMotion) raf = requestAnimationFrame(frame);
    };
    frame();
    const roStatic = reduceMotion ? new ResizeObserver(() => frame()) : null;
    roStatic?.observe(host);

    return () => {
      cancelAnimationFrame(raf); clearInterval(tickId);
      ro.disconnect(); roStatic?.disconnect();
      window.removeEventListener('pointermove', onMove);
      disposables.forEach(d => d.dispose()); disposeLater.forEach(m => m.dispose());
      renderer.dispose(); renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, [labels, onReady]);

  return (
    <div ref={hostRef} className="m3d" aria-hidden="true">
      {labels.map((l, i) => (
        <div key={l.title} ref={el => { labelRefs.current[i] = el; }} className={`m3d-label${l.person ? ' m3d-person' : ''}`} style={{ opacity: 0 }}>
          <div className="m3d-chip" style={{ borderColor: l.color + '88' }}>
            <span className="m3d-dot" style={{ background: l.color, boxShadow: `0 0 10px ${l.color}` }}/>
            <span className="m3d-title">{l.title}</span>
            <span ref={el => { valueRefs.current[i] = el; }} className="m3d-val" style={{ color: l.color }}/>
          </div>
          <div className="m3d-stem" style={{ background: `linear-gradient(${l.color}, transparent)` }}/>
        </div>
      ))}
    </div>
  );
}
