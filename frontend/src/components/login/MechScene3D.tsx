import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

// ── 3D mechanical plant for the login page ───────────────────────────────────
// One connected drive train:  Motor → coupling → 2-stage gearbox (cut-away) → conveyor head pulley.
// Gears mesh at the right ratios, rollers / belt / products move at the belt speed the gearbox
// produces, and IoT sensors stream data packets to a gateway. Live readings float over the machines.

const TAU = Math.PI * 2;

// Drive-train numbers (all motion is derived from the motor speed)
const N_PINION = 12, N_GEAR = 28, MODULE = 0.05;               // teeth; module → radius m·n/2 = 0.30 / 0.70, centre distance 1.0
const RATIO = (N_PINION / N_GEAR) ** 2;                          // 2-stage reduction ≈ 1 : 5.4
const MOTOR_W = 9;                                               // motor shaft, rad/s (scaled for display)
const H = 1.0, RP = 0.26;                                        // conveyor pulley axis height, pulley radius
const X_TAIL = -5, X_HEAD = 4;                                   // conveyor ends
const BELT_V = MOTOR_W * RATIO * RP;                             // belt speed, units/s

type LabelDef = { title: string; unit: string; base: number; jitter: number; digits: number; extra: string; color: string; at: THREE.Vector3 };

// Spur gear with simple trapezoid teeth. Tooth centre at 0.25·step, gap centre at 0.75·step.
function gearGeometry(teeth: number, width: number, bore: number, holes = 0) {
  const r = MODULE * teeth / 2, root = r - MODULE * 1.15, tip = r + MODULE;
  const step = TAU / teeth, s = new THREE.Shape();
  for (let i = 0; i < teeth; i++) {
    const a = i * step;
    const pts: [number, number][] = [[root, a], [tip, a + step * 0.13], [tip, a + step * 0.37], [root, a + step * 0.5], [root, a + step * 0.999]];
    pts.forEach(([rr, aa], j) => { const x = rr * Math.cos(aa), y = rr * Math.sin(aa); if (i === 0 && j === 0) s.moveTo(x, y); else s.lineTo(x, y); });
  }
  s.closePath();
  const b = new THREE.Path(); b.absarc(0, 0, bore, 0, TAU, true); s.holes.push(b);
  for (let k = 0; k < holes; k++) {
    const a = k * TAU / holes + Math.PI / holes, hr = r * 0.17, hc = r * 0.56;
    const p = new THREE.Path(); p.absarc(Math.cos(a) * hc, Math.sin(a) * hc, hr, 0, TAU, true); s.holes.push(p);
  }
  const g = new THREE.ExtrudeGeometry(s, { depth: width, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.012, bevelSegments: 1, curveSegments: 18 });
  g.translate(0, 0, -width / 2);
  return g;
}

function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  draw(cv.getContext('2d')!);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export default function MechScene3D({ onReady }: { onReady?: () => void }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const labelRefs = useRef<(HTMLDivElement | null)[]>([]);
  const valueRefs = useRef<(HTMLSpanElement | null)[]>([]);

  // Anchor points of the floating labels (world space) + the readings they show
  const labels = useRef<LabelDef[]>([
    { title: 'Motor M-01',      unit: ' rpm',  base: 1450, jitter: 6,   digits: 0, extra: ' · 4.2 A',          color: '#60A5FA', at: new THREE.Vector3(X_HEAD + 1.8, H - 0.6 + 0.5, 2.6) },
    { title: 'Gearbox GB-01',   unit: ' °C',   base: 62,   jitter: 0.6, digits: 1, extra: ' · oil OK',         color: '#FBBF24', at: new THREE.Vector3(X_HEAD + 0.7, H + 0.95, 1.35) },
    { title: 'Bearing B-04',    unit: ' mm/s', base: 2.1,  jitter: 0.15,digits: 1, extra: ' vib · healthy',    color: '#34D399', at: new THREE.Vector3(X_TAIL, H + 0.25, 0.8) },
    { title: 'Conveyor CV-01',  unit: ' m/s',  base: 0.46, jitter: 0.01,digits: 2, extra: ' · 312 pcs/h',      color: '#22D3EE', at: new THREE.Vector3(-0.6, H + RP + 0.55, 0) },
    { title: 'IoT Gateway',     unit: '',      base: 24,   jitter: 0,   digits: 0, extra: ' sensors online',   color: '#A78BFA', at: new THREE.Vector3(-2.4, 3.3, -1.9) },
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
    renderer.domElement.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
    host.prepend(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 200);
    const target = new THREE.Vector3(0.6, 1.0, 0.2);
    const camDir = new THREE.Vector3(-0.28, 0.42, 1).normalize(); // from target towards camera

    // ── Materials ──
    const M = {
      steel:   new THREE.MeshStandardMaterial({ color: 0xA9B4C4, metalness: 0.9, roughness: 0.32 }),
      dark:    new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.6, roughness: 0.45 }),
      brass:   new THREE.MeshStandardMaterial({ color: 0xD9A441, metalness: 0.95, roughness: 0.28 }),
      yellow:  new THREE.MeshStandardMaterial({ color: 0xF2B705, metalness: 0.25, roughness: 0.5 }),
      motor:   new THREE.MeshStandardMaterial({ color: 0x1D4ED8, metalness: 0.55, roughness: 0.35 }),
      rubber:  new THREE.MeshStandardMaterial({ color: 0x1E293B, metalness: 0.05, roughness: 0.9 }),
      carton:  new THREE.MeshStandardMaterial({ color: 0xC68A4C, metalness: 0, roughness: 0.85 }),
      glass:   new THREE.MeshPhysicalMaterial({ color: 0xA5F3FC, metalness: 0, roughness: 0.05, transparent: true, opacity: 0.5, clearcoat: 1 }),
      housing: new THREE.MeshPhysicalMaterial({ color: 0x93C5FD, metalness: 0.1, roughness: 0.08, transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide }),
      ledG:    new THREE.MeshBasicMaterial({ color: 0x34D399 }),
      ledC:    new THREE.MeshBasicMaterial({ color: 0x22D3EE }),
    };
    const disposables: { dispose: () => void }[] = [...Object.values(M), envTex, pmrem];
    const track = <T extends { dispose: () => void }>(x: T) => { disposables.push(x); return x; };

    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0, parent: THREE.Object3D = scene, shadow = true) => {
      const m = new THREE.Mesh(track(geo), mat); m.position.set(x, y, z);
      m.castShadow = shadow; m.receiveShadow = true; parent.add(m); return m;
    };
    const cylZ = (r: number, len: number, seg = 28) => new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2); // axis along z

    // ── Lights ──
    scene.add(new THREE.HemisphereLight(0xCFE3FF, 0x0B1A33, 0.55));
    const key = new THREE.DirectionalLight(0xFFFFFF, 2.2);
    key.position.set(-6, 12, 9); key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -9, right: 9, top: 7, bottom: -7, near: 1, far: 40 });
    key.shadow.bias = -0.0005; key.shadow.radius = 4;
    scene.add(key);
    const rim = new THREE.PointLight(0x22D3EE, 18, 14); rim.position.set(2, 3.5, -4); scene.add(rim);
    const warm = new THREE.PointLight(0xFBBF24, 8, 8); warm.position.set(X_HEAD + 1, 2.6, 3); scene.add(warm);

    // ── Floor: glowing blueprint grid that fades out, plus a shadow catcher ──
    const floorTex = track(canvasTexture(1024, 1024, c => {
      const g = c.createRadialGradient(512, 512, 40, 512, 512, 512);
      g.addColorStop(0, 'rgba(30,64,120,0.95)'); g.addColorStop(0.55, 'rgba(15,40,85,0.75)'); g.addColorStop(1, 'rgba(8,24,52,0)');
      c.fillStyle = g; c.fillRect(0, 0, 1024, 1024);
      c.globalCompositeOperation = 'source-atop';
      for (let i = 0; i <= 1024; i += 32) {
        c.strokeStyle = i % 128 === 0 ? 'rgba(96,165,250,0.45)' : 'rgba(96,165,250,0.16)'; c.lineWidth = i % 128 === 0 ? 2 : 1;
        c.beginPath(); c.moveTo(i, 0); c.lineTo(i, 1024); c.stroke(); c.beginPath(); c.moveTo(0, i); c.lineTo(1024, i); c.stroke();
      }
    }));
    const floor = add(new THREE.PlaneGeometry(30, 30), track(new THREE.MeshBasicMaterial({ map: floorTex, transparent: true, depthWrite: false })), 0.5, 0, 0.5, scene, false);
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = false;
    const shadowCatch = add(new THREE.PlaneGeometry(22, 14), track(new THREE.ShadowMaterial({ opacity: 0.4 })), 0.5, 0.005, 0.5, scene, false);
    shadowCatch.rotation.x = -Math.PI / 2;
    // hazard walkway stripe in front of the line
    const hazard = track(canvasTexture(512, 32, c => {
      c.fillStyle = '#F2B705'; c.fillRect(0, 0, 512, 32); c.fillStyle = '#111827';
      for (let x = -32; x < 544; x += 32) { c.beginPath(); c.moveTo(x, 32); c.lineTo(x + 16, 32); c.lineTo(x + 32, 0); c.lineTo(x + 16, 0); c.fill(); }
    }));
    hazard.wrapS = THREE.RepeatWrapping; hazard.repeat.set(5, 1);
    const stripe = add(new THREE.PlaneGeometry(9.5, 0.14), track(new THREE.MeshStandardMaterial({ map: hazard, roughness: 0.7 })), -0.4, 0.01, -1.25, scene, false);
    stripe.rotation.x = -Math.PI / 2;

    // ── Conveyor ──
    const len = X_HEAD - X_TAIL, midX = (X_HEAD + X_TAIL) / 2, beltW = 1.12;
    const beltTex = track(canvasTexture(256, 128, c => {
      c.fillStyle = '#1F2937'; c.fillRect(0, 0, 256, 128);
      c.fillStyle = '#374151'; for (let x = 0; x < 256; x += 64) { c.fillRect(x, 0, 10, 128); }   // cleats
      c.strokeStyle = 'rgba(148,163,184,0.25)'; c.lineWidth = 2; c.beginPath(); c.moveTo(0, 8); c.lineTo(256, 8); c.moveTo(0, 120); c.lineTo(256, 120); c.stroke();
    }));
    beltTex.wrapS = THREE.RepeatWrapping; const beltRepeat = len / 1.2; beltTex.repeat.set(beltRepeat, 1);
    const beltMat = track(new THREE.MeshStandardMaterial({ map: beltTex, roughness: 0.85, metalness: 0.05 }));
    add(new THREE.BoxGeometry(len, 0.03, beltW), beltMat, midX, H + RP - 0.015, 0);
    add(new THREE.BoxGeometry(len, 0.03, beltW), M.rubber, midX, H - RP + 0.015, 0, scene, false);
    const spinners: { obj: THREE.Object3D; rate: number }[] = []; // rotation about z, rad/s
    const pulleyW = beltW + 0.12;
    for (const x of [X_TAIL, X_HEAD]) {
      const p = add(cylZ(RP, pulleyW, 36), M.rubber, x, H, 0);
      add(cylZ(RP * 0.55, pulleyW + 0.04), M.steel, 0, 0, 0, p);                       // hub flash
      spinners.push({ obj: p, rate: -BELT_V / RP });
      add(new THREE.BoxGeometry(0.22, 0.3, 0.12), M.dark, x, H, -(pulleyW / 2 + 0.12)); // bearing blocks
      add(new THREE.BoxGeometry(0.22, 0.3, 0.12), M.dark, x, H, (pulleyW / 2 + 0.12));
    }
    // carry and return idlers
    for (let x = X_TAIL + 0.55; x < X_HEAD - 0.3; x += 0.62) {
      const r = add(cylZ(0.085, beltW + 0.02, 18), M.steel, x, H + RP - 0.03 - 0.085, 0, scene, false);
      spinners.push({ obj: r, rate: -BELT_V / 0.085 });
    }
    for (let x = X_TAIL + 1.2; x < X_HEAD - 0.6; x += 2.0) {
      const r = add(cylZ(0.07, beltW + 0.02, 16), M.steel, x, H - RP - 0.07, 0, scene, false);
      spinners.push({ obj: r, rate: BELT_V / 0.07 });
    }
    // frame: side channels, legs, cross members
    for (const z of [-(beltW / 2 + 0.1), beltW / 2 + 0.1]) {
      add(new THREE.BoxGeometry(len + 0.3, 0.22, 0.06), M.yellow, midX, H + 0.05, z);
      for (const x of [X_TAIL + 0.35, X_TAIL + 3, X_TAIL + 5.8, X_HEAD - 0.45]) add(new THREE.BoxGeometry(0.09, H - 0.06, 0.09), M.yellow, x, (H - 0.06) / 2, z);
    }
    for (const x of [X_TAIL + 0.35, X_TAIL + 3, X_TAIL + 5.8, X_HEAD - 0.45]) add(new THREE.BoxGeometry(0.06, 0.06, beltW + 0.2), M.yellow, x, 0.3, 0, scene, false);

    // products on the belt: cartons and stacks of glass sheets
    const items: THREE.Group[] = [];
    const ITEM_N = 7, travel = len - 0.9;
    for (let i = 0; i < ITEM_N; i++) {
      const g = new THREE.Group();
      if (i % 2 === 0) {
        add(new THREE.BoxGeometry(0.5, 0.34, 0.5), M.carton, 0, 0.17, 0, g);
        add(new THREE.BoxGeometry(0.505, 0.05, 0.12), track(new THREE.MeshStandardMaterial({ color: 0xE7C08F, roughness: 0.8 })), 0, 0.3, 0, g, false); // tape
      } else {
        add(new THREE.BoxGeometry(0.72, 0.05, 0.12), M.dark, 0, 0.025, -0.2, g); add(new THREE.BoxGeometry(0.72, 0.05, 0.12), M.dark, 0, 0.025, 0.2, g);
        for (let k = 0; k < 4; k++) add(new THREE.BoxGeometry(0.7, 0.035, 0.52), M.glass, 0, 0.07 + k * 0.045, 0, g, k === 0);
      }
      g.position.set(0, H + RP, 0); scene.add(g); items.push(g);
    }

    // ── Gearbox (cut-away) ──
    const O = new THREE.Vector2(X_HEAD, H);                 // output shaft = head pulley axis
    const Mi = new THREE.Vector2(X_HEAD + 1.0, H);          // intermediate shaft
    const I = new THREE.Vector2(X_HEAD + 1.8, H - 0.6);     // input shaft (motor)
    const zA = 1.2, zB = 1.52, gw = 0.15;                    // gear planes (stage 2 / stage 1)
    const hb = { x0: O.x - 0.9, x1: I.x + 0.45, y0: 0.06, y1: H + 0.86, z0: 0.98, z1: 1.76 };
    const hW = hb.x1 - hb.x0, hH = hb.y1 - hb.y0, hD = hb.z1 - hb.z0;
    const hc = new THREE.Vector3((hb.x0 + hb.x1) / 2, (hb.y0 + hb.y1) / 2, (hb.z0 + hb.z1) / 2);
    const housingGeo = new THREE.BoxGeometry(hW, hH, hD);
    const housing = add(housingGeo, M.housing, hc.x, hc.y, hc.z, scene, false); housing.renderOrder = 2;
    const edges = new THREE.LineSegments(track(new THREE.EdgesGeometry(housingGeo)), track(new THREE.LineBasicMaterial({ color: 0x93C5FD, transparent: true, opacity: 0.75 })));
    edges.position.copy(hc); scene.add(edges);
    add(new THREE.BoxGeometry(hW, 0.06, hD), M.dark, hc.x, hb.y0 - 0.03, hc.z);                         // base plate
    add(new THREE.BoxGeometry(hW, hH, 0.03), track(new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.6, roughness: 0.4 })), hc.x, hc.y, hb.z0 + 0.015); // solid back wall
    // shafts
    add(cylZ(0.05, hb.z1 + 0.1 - (-pulleyW / 2)), M.steel, O.x, O.y, (hb.z1 + 0.1 - pulleyW / 2) / 2);
    add(cylZ(0.045, hD + 0.1), M.steel, Mi.x, Mi.y, hc.z);

    // gears: stage 1 at zB (input pinion → intermediate gear), stage 2 at zA (intermediate pinion → output gear)
    const sP = TAU / N_PINION, sG = TAU / N_GEAR;
    const pinionGeo = gearGeometry(N_PINION, gw, 0.05), gearGeo = gearGeometry(N_GEAR, gw, 0.05, 5);
    const mk = (geo: THREE.BufferGeometry, mat: THREE.Material, c: THREE.Vector2, z: number) => add(geo, mat, c.x, c.y, z);
    const gP1 = mk(pinionGeo, M.steel, I, zB), gG1 = mk(gearGeo, M.brass, Mi, zB);
    const gP2 = mk(pinionGeo, M.steel, Mi, zA), gG2 = mk(gearGeo, M.brass, O, zA);
    // initial phases: driver tooth points at the driven gear, driven gear shows a gap there
    const phi1 = Math.atan2(Mi.y - I.y, Mi.x - I.x), phi2 = Math.atan2(O.y - Mi.y, O.x - Mi.x);
    const p1_0 = phi1 - 0.25 * sP, g1_0 = phi1 + Math.PI - 0.75 * sG;
    const p2_0 = phi2 - 0.25 * sP, g2_0 = phi2 + Math.PI - 0.75 * sG;
    const k = N_PINION / N_GEAR;

    // ── Motor + coupling ──
    const motor = new THREE.Group(); motor.position.set(I.x, I.y, 0); scene.add(motor);
    const mz0 = hb.z1 + 0.32, mLen = 0.95;
    add(cylZ(0.05, mz0 - hb.z1 + 0.25), M.steel, 0, 0, hb.z1 + (mz0 - hb.z1) / 2 - 0.05, motor);
    const coupling = add(cylZ(0.12, 0.16, 6), M.dark, 0, 0, hb.z1 + 0.16, motor);
    add(cylZ(0.34, mLen, 40), M.motor, 0, 0, mz0 + mLen / 2, motor);
    for (let i = 0; i < 14; i++) { // cooling fins
      const fin = add(new THREE.BoxGeometry(0.035, 0.07, mLen * 0.82), M.motor, 0, 0, mz0 + mLen / 2, motor, false);
      const a = (i / 14) * TAU; fin.position.x = Math.cos(a) * 0.37; fin.position.y = Math.sin(a) * 0.37; fin.rotation.z = a + Math.PI / 2;
    }
    add(cylZ(0.3, 0.2, 32), M.dark, 0, 0, mz0 + mLen + 0.1, motor);                                   // fan cowl
    const fan = add(cylZ(0.24, 0.03, 6), M.steel, 0, 0, mz0 + mLen + 0.21, motor, false);
    add(new THREE.BoxGeometry(0.3, 0.2, 0.26), M.motor, 0, 0.4, mz0 + 0.4, motor);                     // terminal box
    add(new THREE.BoxGeometry(0.72, 0.08, mLen), M.dark, 0, -0.36, mz0 + mLen / 2, motor);             // feet

    // ── IoT: sensors, pulse rings, gateway, data packets ──
    const gwTop = new THREE.Vector3(-2.4, 2.6, -1.9);
    add(new THREE.CylinderGeometry(0.05, 0.06, gwTop.y, 16), M.dark, gwTop.x, gwTop.y / 2, gwTop.z);
    add(new THREE.BoxGeometry(0.46, 0.34, 0.2), track(new THREE.MeshStandardMaterial({ color: 0xE2E8F0, metalness: 0.2, roughness: 0.4 })), gwTop.x, gwTop.y, gwTop.z);
    add(new THREE.CylinderGeometry(0.015, 0.015, 0.5), M.dark, gwTop.x + 0.14, gwTop.y + 0.4, gwTop.z);
    add(new THREE.CylinderGeometry(0.015, 0.015, 0.5), M.dark, gwTop.x - 0.14, gwTop.y + 0.4, gwTop.z);
    const gwLed = add(new THREE.SphereGeometry(0.035, 12, 12), M.ledC, gwTop.x, gwTop.y + 0.05, gwTop.z + 0.105, scene, false);
    const waves: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const w = add(new THREE.TorusGeometry(0.25 + i * 0.18, 0.016, 8, 32, Math.PI * 0.6), track(new THREE.MeshBasicMaterial({ color: 0xA78BFA, transparent: true, opacity: 0.6 })), gwTop.x, gwTop.y + 0.55, gwTop.z, scene, false);
      w.rotation.z = Math.PI * 0.2; waves.push(w);
    }

    const sensorPts = [
      new THREE.Vector3(I.x, I.y + 0.36, mz0 + 0.75),           // motor
      new THREE.Vector3(hc.x, hb.y1 + 0.03, hc.z),               // gearbox
      new THREE.Vector3(X_TAIL, H + 0.17, beltW / 2 + 0.22),     // tail bearing
      new THREE.Vector3(-0.6, H + 0.16, beltW / 2 + 0.13),       // belt speed sensor on the frame
      new THREE.Vector3(X_HEAD, H + 0.17, -(pulleyW / 2 + 0.12)),// head bearing
    ];
    const rings: THREE.Mesh[] = [], packets: { m: THREE.Mesh; curve: THREE.QuadraticBezierCurve3; phase: number }[] = [];
    const ringGeo = track(new THREE.RingGeometry(0.07, 0.095, 32).rotateX(-Math.PI / 2));
    const packetGeo = track(new THREE.SphereGeometry(0.045, 10, 10));
    sensorPts.forEach((p, i) => {
      add(new THREE.CylinderGeometry(0.07, 0.07, 0.06, 20), M.dark, p.x, p.y - 0.02, p.z, scene, false);
      add(new THREE.SphereGeometry(0.03, 10, 10), M.ledG, p.x, p.y + 0.02, p.z, scene, false);
      const ring = new THREE.Mesh(ringGeo, track(new THREE.MeshBasicMaterial({ color: 0x34D399, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false })));
      ring.position.copy(p); ring.userData.phase = i * 0.37; scene.add(ring); rings.push(ring);
      const ctrl = p.clone().lerp(gwTop, 0.5); ctrl.y = Math.max(p.y, gwTop.y) + 1.4;
      const curve = new THREE.QuadraticBezierCurve3(p.clone(), ctrl, gwTop.clone());
      const line = new THREE.Line(track(new THREE.BufferGeometry().setFromPoints(curve.getPoints(40))), track(new THREE.LineDashedMaterial({ color: 0x22D3EE, dashSize: 0.08, gapSize: 0.1, transparent: true, opacity: 0.35 })));
      line.computeLineDistances(); scene.add(line);
      for (let j = 0; j < 3; j++) {
        const m = new THREE.Mesh(packetGeo, M.ledC); scene.add(m);
        packets.push({ m, curve, phase: j / 3 + i * 0.13 });
      }
    });

    // ── Resize: frame the machinery in the open part of the page (left hero on desktop, top on phones) ──
    let w = 1, h = 1;
    const resize = () => {
      w = host.clientWidth || 1; h = host.clientHeight || 1;
      renderer.setSize(w, h, false);
      const mobile = window.innerWidth <= 900, aspect = w / h;
      camera.aspect = aspect;
      const cx = mobile ? 0.43 : 0.315, cy = mobile ? 0.66 : 0.7;      // where the plant's centre sits on screen
      const frac = mobile ? 1.08 : 0.5;                               // share of width the plant spans
      const sceneW = 13.2, vFov = THREE.MathUtils.degToRad(camera.fov);
      const dist = Math.max(10, (sceneW / frac) / (2 * Math.tan(vFov / 2) * aspect));
      camera.userData.dist = dist;
      camera.setViewOffset(w, h, (0.5 - cx) * w, (0.5 - cy) * h, w, h);
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize); ro.observe(host);

    // gentle parallax with the mouse
    const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
    const onMove = (e: PointerEvent) => { mouse.tx = (e.clientX / window.innerWidth) * 2 - 1; mouse.ty = (e.clientY / window.innerHeight) * 2 - 1; };
    window.addEventListener('pointermove', onMove, { passive: true });

    // live readings tick once a second
    const tick = () => labels.forEach((l, i) => {
      const el = valueRefs.current[i]; if (!el) return;
      const v = l.base + (l.jitter ? (Math.random() * 2 - 1) * l.jitter : 0);
      el.textContent = v.toFixed(l.digits) + l.unit + l.extra;
    });
    tick();
    const tickId = reduceMotion ? 0 : window.setInterval(tick, 1100);

    const clock = new THREE.Clock();
    const v3 = new THREE.Vector3();
    let raf = 0, readySent = false;
    const frame = () => {
      const t = reduceMotion ? 4 : clock.getElapsedTime();

      // drive train
      const a = -MOTOR_W * t;                     // motor angle; output turns the belt top towards the head (+x)
      gP1.rotation.z = p1_0 + a;
      gG1.rotation.z = g1_0 - a * k;
      gP2.rotation.z = p2_0 - a * k;
      gG2.rotation.z = g2_0 + a * k * k;
      coupling.rotation.z = a; fan.rotation.z = a;
      spinners.forEach(s => { s.obj.rotation.z = s.rate * t; });
      beltTex.offset.x = -(BELT_V * t) * beltRepeat / len;
      items.forEach((g, i) => {
        const d = ((BELT_V * t) + (i * travel) / ITEM_N) % travel;
        g.position.x = X_TAIL + 0.45 + d;
        const edge = Math.min(d / 0.35, (travel - d) / 0.35, 1);
        g.scale.setScalar(Math.max(edge, 0.001));
      });

      // IoT
      rings.forEach(r => {
        const p = ((t * 0.65 + r.userData.phase) % 1);
        r.scale.setScalar(1 + p * 4); (r.material as THREE.MeshBasicMaterial).opacity = 0.85 * (1 - p);
      });
      packets.forEach(p => p.m.position.copy(p.curve.getPoint((t * 0.32 + p.phase) % 1)));
      waves.forEach((wv, i) => { (wv.material as THREE.MeshBasicMaterial).opacity = 0.15 + 0.75 * Math.max(0, Math.sin(t * 3 - i * 0.9)); });
      (gwLed.material as THREE.MeshBasicMaterial).color.setHSL(0.52, 0.9, 0.45 + 0.2 * Math.sin(t * 6));

      // camera: slow drift + parallax
      mouse.x += (mouse.tx - mouse.x) * 0.04; mouse.y += (mouse.ty - mouse.y) * 0.04;
      const dist = camera.userData.dist as number;
      const yaw = Math.sin(t * 0.08) * 0.1 + mouse.x * 0.12, pitch = mouse.y * 0.05;
      v3.copy(camDir).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      v3.y += pitch; v3.normalize().multiplyScalar(dist);
      camera.position.copy(target).add(v3);
      camera.lookAt(target);

      renderer.render(scene, camera);

      // floating labels follow their machines
      labels.forEach((l, i) => {
        const el = labelRefs.current[i]; if (!el) return;
        v3.copy(l.at).project(camera);
        const x = (v3.x * 0.5 + 0.5) * w, y = (-v3.y * 0.5 + 0.5) * h;
        const vis = v3.z < 1 && x > -40 && x < w + 40 && y > -40 && y < h + 40;
        el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
        el.style.opacity = vis ? '1' : '0';
      });

      if (!readySent) { readySent = true; onReady?.(); }
      if (!reduceMotion) raf = requestAnimationFrame(frame);
    };
    frame();
    // reduced motion: still redraw on resize
    const roStatic = reduceMotion ? new ResizeObserver(() => frame()) : null;
    roStatic?.observe(host);

    return () => {
      cancelAnimationFrame(raf); clearInterval(tickId);
      ro.disconnect(); roStatic?.disconnect();
      window.removeEventListener('pointermove', onMove);
      disposables.forEach(d => d.dispose());
      renderer.dispose(); renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, [labels, onReady]);

  return (
    <div ref={hostRef} className="m3d" aria-hidden="true">
      {labels.map((l, i) => (
        <div key={l.title} ref={el => { labelRefs.current[i] = el; }} className="m3d-label" style={{ opacity: 0 }}>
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
