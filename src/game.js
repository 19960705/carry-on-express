import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

// ============================================================================
// CARRY-ON EXPRESS · 60fps Three.js 3D Airport Baggage-Carousel Rhythm Runner
// Built for Chroma Awards Season 2:
//   - Game -> Music & Rhythm
//   - Hyper3D Gold Sponsor (4 custom Rodin Gen-2.5 2K PBR .glb assets)
//   - ElevenCreative Sponsor (Music v2.5 + SFX v3 + Eleven v4 Airport PA TTS)
// ============================================================================

const LANE_X = [-2.55, 0.0, 2.55];
const SCROLL_SPEED = 24.0;      // World meters per second along -Z -> +Z (judgment line at z = 0)
const SPAWN_AHEAD_SEC = 2.85;   // Lookahead horizon (~68m down the terminal!)
const DESPAWN_BEHIND_SEC = 0.75;
const PERFECT_WIN = 0.115;      // Forgiving arcade Perfect window (±115ms)
const GREAT_WIN = 0.205;        // Great window (±205ms)
const JUMP_DURATION = 0.46;     // Crisp beat-locked jump arc (~1 beat at 128 BPM)
const JUMP_HEIGHT = 1.95;

// DOM elements (Solari Split-Flap HUD + Priority Baggage Tag + Live FFT EQ)
const wrap = document.getElementById('canvas-wrap');
const scoreFlaps = [...document.querySelectorAll('#score-flaps .flap-tile')];
const comboTag = document.getElementById('combo-tag');
const comboNumEl = document.getElementById('combo-num');
const accEl = document.getElementById('acc-val');
const multBadge = document.getElementById('mult-badge');
const gaugeSegs = [...document.querySelectorAll('#gauge-segs .g-seg')];
const progEl = document.getElementById('song-progress');
const planeMarker = document.getElementById('plane-marker');
const beatDot = document.getElementById('beat-dot');
const eqBars = [...document.querySelectorAll('#eq-bars .eq-bar')];
const feverBanner = document.getElementById('fever-banner');
const feverFrame = document.getElementById('fever-frame');
const judgePop = document.getElementById('judge-pop');
const paTicker = document.getElementById('pa-ticker');
const paText = document.getElementById('pa-text');
const startOverlay = document.getElementById('start-overlay');
const endOverlay = document.getElementById('end-overlay');
const btnPlay = document.getElementById('btn-play');
const btnAutoplay = document.getElementById('btn-autoplay');
const btnAutoToggle = document.getElementById('btn-auto');
const loadStatus = document.getElementById('load-status');
const assetCount = document.getElementById('asset-count');
let prevScoreStr = '000000';

// ----------------------------------------------------------------------------
// 1. THREE.JS SCENE, RENDERER & MIDNIGHT TERMINAL 3 ARCHITECTURE
// ----------------------------------------------------------------------------
const CAPTURE_MODE = new URLSearchParams(location.search).has('capture');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: CAPTURE_MODE });
renderer.setPixelRatio(CAPTURE_MODE ? 1 : Math.min(window.devicePixelRatio, 2));
renderer.setSize(CAPTURE_MODE ? 1920 : window.innerWidth, CAPTURE_MODE ? 1080 : window.innerHeight, !CAPTURE_MODE);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.18;
renderer.outputColorSpace = THREE.SRGBColorSpace;
wrap.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x060b18);
scene.fog = new THREE.FogExp2(0x060b18, 0.0155);

const camera = new THREE.PerspectiveCamera(52, CAPTURE_MODE ? 16 / 9 : window.innerWidth / window.innerHeight, 0.1, 160);
camera.position.set(0, 4.2, 8.85);
camera.lookAt(0, 1.05, -10.5);

// Studio + Midnight Terminal Lighting (zero harsh clipping, rich PBR speculars!)
const hemi = new THREE.HemisphereLight(0x9bd4ff, 0x1c2947, 1.55);
scene.add(hemi);

const keyLight = new THREE.DirectionalLight(0xfff4de, 2.5);
keyLight.position.set(6, 14, 12);
scene.add(keyLight);

const cyanRim = new THREE.DirectionalLight(0x38bdf8, 1.75);
cyanRim.position.set(-9, 7, -6);
scene.add(cyanRim);

const heroSpot = new THREE.PointLight(0x38bdf8, 8.5, 20, 1.3);
heroSpot.position.set(0, 4.0, 4.2);
scene.add(heroSpot);

// Procedural scrolling baggage-conveyor belt texture (high-contrast chevrons & lane dividers)
function makeConveyorTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  // Dark rubber slate slats
  g.fillStyle = '#0e172a';
  g.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 32) {
    g.fillStyle = y % 64 === 0 ? '#142038' : '#0f192d';
    g.fillRect(0, y, 512, 28);
    g.fillStyle = '#060a14';
    g.fillRect(0, y + 28, 512, 4);
  }
  // Glowing lane rails
  const dividers = [170, 342];
  for (const x of dividers) {
    g.fillStyle = 'rgba(56, 189, 248, 0.72)';
    g.fillRect(x - 3, 0, 6, 512);
  }
  // Directional chevrons inside each of 3 lanes
  g.strokeStyle = 'rgba(56, 189, 248, 0.24)';
  g.lineWidth = 6;
  for (const cx of [85, 256, 427]) {
    for (let y = 40; y < 512; y += 128) {
      g.beginPath();
      g.moveTo(cx - 32, y + 26);
      g.lineTo(cx, y);
      g.lineTo(cx + 32, y + 26);
      g.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 14);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const beltTex = makeConveyorTexture();
const beltGeo = new THREE.PlaneGeometry(8.4, 130);
const beltMat = new THREE.MeshStandardMaterial({
  map: beltTex, roughness: 0.42, metalness: 0.35
});
const belt = new THREE.Mesh(beltGeo, beltMat);
belt.rotation.x = -Math.PI / 2;
belt.position.set(0, 0, -52);
scene.add(belt);

// Brushed-aluminum conveyor side rails + beat-reactive LED strips
const railMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.78, roughness: 0.28 });
const ledMat = new THREE.MeshStandardMaterial({
  color: 0x38bdf8, emissive: 0x38bdf8, emissiveIntensity: 1.8, roughness: 0.2
});
for (const side of [-1, 1]) {
  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.55, 130), railMat);
  rail.position.set(side * 4.4, 0.24, -52);
  scene.add(rail);
  const strip = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 130), ledMat);
  strip.position.set(side * 4.18, 0.52, -52);
  scene.add(strip);
}

// Glowing Judgment Zone at z = 0 (3 crisp landing pads!)
const judgePads = [];
for (let l = 0; l < 3; l++) {
  const padGroup = new THREE.Group();
  const ringMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8, emissive: 0x38bdf8, emissiveIntensity: 1.35, transparent: true, opacity: 0.9
  });
  const bar = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.06, 0.26), ringMat);
  bar.position.set(LANE_X[l], 0.04, 0);
  padGroup.add(bar);
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(2.15, 1.35),
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.12 })
  );
  glow.rotation.x = -Math.PI / 2;
  glow.position.set(LANE_X[l], 0.02, 0);
  padGroup.add(glow);
  scene.add(padGroup);
  judgePads.push({ bar, glow, ringMat });
}

// Terminal 3 Ceiling Rib Arches + Runway Lights (scrolling smoothly for speed sensation!)
const terminalArches = [];
const archMat = new THREE.MeshStandardMaterial({ color: 0x111c33, metalness: 0.65, roughness: 0.35 });
const archStripMat = new THREE.MeshStandardMaterial({
  color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 1.2
});
const ARCH_SPACING = 12;
const ARCH_COUNT = 11;
for (let i = 0; i < ARCH_COUNT; i++) {
  const g = new THREE.Group();
  const leftP = new THREE.Mesh(new THREE.BoxGeometry(0.55, 8.5, 0.7), archMat);
  leftP.position.set(-7.6, 4.2, 0);
  const rightP = leftP.clone();
  rightP.position.x = 7.6;
  const topB = new THREE.Mesh(new THREE.BoxGeometry(15.8, 0.55, 0.8), archMat);
  topB.position.set(0, 8.5, 0);
  const lightBar = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.16, 0.24), archStripMat);
  lightBar.position.set(0, 8.15, 0);
  // Runway tarmac beacons outside left & right glass walls
  const beaconMat = new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? 0x38bdf8 : 0xf59e0b });
  const bL = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), beaconMat);
  bL.position.set(-14.5, 0.4, 0);
  const bR = bL.clone();
  bR.position.x = 14.5;
  g.add(leftP, rightP, topB, lightBar, bL, bR);
  g.position.z = 8 - i * ARCH_SPACING;
  scene.add(g);
  terminalArches.push(g);
}

// Starry midnight sky particles outside terminal windows
const starGeo = new THREE.BufferGeometry();
const starPos = new Float32Array(260 * 3);
for (let i = 0; i < 260; i++) {
  const side = i % 2 === 0 ? -1 : 1;
  starPos[i * 3] = side * (12 + Math.random() * 42);
  starPos[i * 3 + 1] = 2 + Math.random() * 28;
  starPos[i * 3 + 2] = -10 - Math.random() * 110;
}
starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xcbe8ff, size: 0.26, transparent: true, opacity: 0.75 })));

// ----------------------------------------------------------------------------
// 2. LOAD ALL 4 CUSTOM HYPER3D RODIN PBR .GLB ASSETS (+ Clean Fallbacks)
// ----------------------------------------------------------------------------
const gltfLoader = new GLTFLoader();
const models = {
  suitcase: null,
  gate: null,
  cart: null,
  jet: null,
};
let loadedGlbCount = 0;

function loadGlb(key, path, rotY = 0, scaleMult = 1.0) {
  return new Promise((resolve) => {
    gltfLoader.load(
      path,
      (gltf) => {
        const root = gltf.scene;
        root.rotation.y = rotY;
        root.scale.multiplyScalar(scaleMult);
        // Enhance PBR readability under midnight lighting
        root.traverse((obj) => {
          if (obj.isMesh && obj.material) {
            obj.material.envMapIntensity = 1.2;
            if (obj.material.roughness !== undefined) {
              obj.material.roughness = Math.min(obj.material.roughness, 0.65);
            }
          }
        });
        const wrapper = new THREE.Group();
        wrapper.add(root);
        models[key] = wrapper;
        loadedGlbCount++;
        assetCount.textContent = loadedGlbCount === 4 ? '✓ 4/4 HYPER3D GLB READY' : `LOADING ${loadedGlbCount}/4 GLB`;
        resolve(true);
      },
      undefined,
      () => resolve(false)
    );
  });
}

// Fallback procedural builders (only used if a GLB fails to load)
function makeFallbackSuitcase() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(1.05, 1.35, 0.56),
    new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.25, metalness: 0.2 })
  );
  body.position.y = 0.85;
  const trim = new THREE.Mesh(
    new THREE.BoxGeometry(1.12, 0.14, 0.6),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.35 })
  );
  trim.position.y = 1.5;
  g.add(body, trim);
  return g;
}
function makeFallbackGate() {
  const g = new THREE.Group();
  const m = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.7, roughness: 0.3 });
  const em = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x38bdf8, emissiveIntensity: 2.2 });
  const l = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.7, 0.55), m); l.position.set(-1.12, 1.35, 0);
  const r = l.clone(); r.position.x = 1.12;
  const t = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.32, 0.55), m); t.position.set(0, 2.72, 0);
  const beam = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.14, 0.18), em); beam.position.set(0, 2.52, 0.24);
  g.add(l, r, t, beam);
  return g;
}
function makeFallbackCart() {
  const g = new THREE.Group();
  const b1 = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.6, 1.0), new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4 }));
  b1.position.y = 0.55;
  const b2 = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.52, 0.9), new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.4 }));
  b2.position.y = 1.12;
  const b3 = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.46, 0.8), new THREE.MeshStandardMaterial({ color: 0x14b8a6, roughness: 0.4 }));
  b3.position.y = 1.62;
  g.add(b1, b2, b3);
  return g;
}
function makeFallbackJet() {
  const g = new THREE.Group();
  const fuse = new THREE.Mesh(new THREE.CapsuleGeometry(0.65, 3.2, 8, 16), new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.25 }));
  fuse.rotation.z = Math.PI / 2;
  const wings = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.14, 5.2), new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.3 }));
  g.add(fuse, wings);
  return g;
}

// Player Avatar Group + Fever Aura Ring
const playerGroup = new THREE.Group();
scene.add(playerGroup);
const feverRing = new THREE.Mesh(
  new THREE.RingGeometry(0.75, 1.05, 32),
  new THREE.MeshBasicMaterial({ color: 0xfde047, side: THREE.DoubleSide, transparent: true, opacity: 0.0 })
);
feverRing.rotation.x = -Math.PI / 2;
feverRing.position.y = 0.06;
playerGroup.add(feverRing);
let playerAvatar = null;

// Overhead Hyper3D Jet Flyover Group (swoops across terminal during Boarding Fever!)
const jetGroup = new THREE.Group();
jetGroup.position.set(-45, 7.6, -24);
jetGroup.visible = false;
scene.add(jetGroup);

// ----------------------------------------------------------------------------
// 3. PARTICLE BURST ENGINE (Crisp Perfect / Fever Explosions!)
// ----------------------------------------------------------------------------
const particles = [];
const pGeo = new THREE.OctahedronGeometry(0.14, 0);
function spawnBurst(x, y, z, colorHex, count = 18) {
  const mat = new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 1.0 });
  for (let i = 0; i < count; i++) {
    const m = new THREE.Mesh(pGeo, mat.clone());
    m.position.set(x, y, z);
    const a = (Math.PI * 2 * i) / count + Math.random() * 0.4;
    const spd = 2.8 + Math.random() * 5.2;
    scene.add(m);
    particles.push({
      mesh: m,
      vx: Math.cos(a) * spd,
      vy: 2.4 + Math.random() * 4.8,
      vz: (Math.random() - 0.5) * 4.5,
      life: 0.52 + Math.random() * 0.25,
      maxLife: 0.72,
    });
  }
}

// ----------------------------------------------------------------------------
// 4. WEB AUDIO ENGINE (ElevenLabs Music v2.5 + SFX v3 + Airport PA TTS)
// ----------------------------------------------------------------------------
let audioCtx = null;
let analyser = null;
let fftData = null;
const buffers = {};
let musicSource = null;
let songStartCtxTime = 0;
let beatmaps = {};
let selectedTrackKey = 'carryon';
let beatmap = null;

async function decodeUrl(key, url) {
  try {
    const res = await fetch(url);
    if (!res.ok) return false;
    const ab = await res.arrayBuffer();
    buffers[key] = await audioCtx.decodeAudioData(ab);
    return true;
  } catch {
    return false;
  }
}

function playBuffer(key, gainVal = 0.85) {
  if (!audioCtx || !buffers[key]) return false;
  const src = audioCtx.createBufferSource();
  src.buffer = buffers[key];
  const g = audioCtx.createGain();
  g.gain.value = gainVal;
  src.connect(g).connect(audioCtx.destination);
  src.start();
  return true;
}

// Crisp Web Audio harmonic synth fallback for arcade hit ticks (always zero-latency!)
function playArcadeTone(type) {
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  if (type === 'perfect') {
    if (playBuffer('sfx_perfect', 0.48)) return;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.exponentialRampToValueAtTime(1320, now + 0.08);
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
  } else if (type === 'great') {
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.07);
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
  } else if (type === 'lane') {
    if (playBuffer('sfx_lane', 0.32)) return;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.05);
    g.gain.setValueAtTime(0.09, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
  } else if (type === 'jump') {
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.11);
    g.gain.setValueAtTime(0.15, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
  } else if (type === 'fever') {
    if (playBuffer('sfx_fever', 0.65)) return;
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(523.25, now);
    osc.frequency.setValueAtTime(659.25, now + 0.08);
    osc.frequency.setValueAtTime(783.99, now + 0.16);
    osc.frequency.setValueAtTime(1046.5, now + 0.24);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
  } else {
    if (playBuffer('sfx_miss', 0.45)) return;
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(165, now);
    osc.frequency.exponentialRampToValueAtTime(92, now + 0.16);
    g.gain.setValueAtTime(0.15, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
  }
  osc.connect(g).connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + 0.46);
}

let paTimer = null;
function triggerPA(bufKey, caption) {
  playBuffer(bufKey, 0.95);
  paText.textContent = caption;
  paTicker.classList.add('show');
  clearTimeout(paTimer);
  paTimer = setTimeout(() => paTicker.classList.remove('show'), 3600);
}

// ----------------------------------------------------------------------------
// 5. GAMEPLAY STATE & SPAWNABLE 3D OBJECT FACTORIES
// ----------------------------------------------------------------------------
let state = 'loading'; // loading | menu | playing | ended
let autoPilot = false;
let currentLane = 1;
let playerX = 0;
let jumpTimer = 0;
let jumpBuffer = 0;
let score = 0;
let combo = 0;
let maxCombo = 0;
let perfects = 0;
let greats = 0;
let misses = 0;
let activeEvents = [];
let nextSpawnIdx = 0;
let feverActive = false;
let paFlags = { fever: false, combo50: false, complete: false };
let judgeHideTimer = null;

function showJudge(text, color) {
  judgePop.textContent = text;
  judgePop.style.color = color;
  judgePop.classList.add('show');
  clearTimeout(judgeHideTimer);
  judgeHideTimer = setTimeout(() => judgePop.classList.remove('show'), 280);
}

function buildEventMesh(ev) {
  const g = new THREE.Group();
  if (ev.type === 'gate') {
    const model = models.gate ? models.gate.clone() : makeFallbackGate();
    g.add(model);
    // Translucent cyan X-Ray scan curtain inside open arch
    const curtain = new THREE.Mesh(
      new THREE.PlaneGeometry(1.75, 2.25),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.24, side: THREE.DoubleSide })
    );
    curtain.position.y = 1.25;
    curtain.name = 'curtain';
    g.add(curtain);
  } else if (ev.type === 'note') {
    // Glowing golden boarding-sticker diamond + orbital ring
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.48, 0),
      new THREE.MeshStandardMaterial({
        color: 0xfde047, emissive: 0xf59e0b, emissiveIntensity: 1.5, roughness: 0.15, metalness: 0.6
      })
    );
    core.position.y = 1.05;
    core.name = 'spin';
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(0.68, 0.055, 10, 24),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
    );
    halo.position.y = 1.05;
    halo.name = 'halo';
    g.add(core, halo);
  } else if (ev.type === 'jump') {
    // Low amber-striped airport caution jump bar
    const bar = new THREE.Mesh(
      new THREE.BoxGeometry(2.15, 0.52, 0.34),
      new THREE.MeshStandardMaterial({
        color: 0xf59e0b, emissive: 0xd97706, emissiveIntensity: 0.9, roughness: 0.3
      })
    );
    bar.position.y = 0.28;
    const topGlow = new THREE.Mesh(
      new THREE.BoxGeometry(2.15, 0.1, 0.38),
      new THREE.MeshBasicMaterial({ color: 0xfef08a })
    );
    topGlow.position.y = 0.56;
    g.add(bar, topGlow);
  } else if (ev.type === 'cart') {
    // Tall Hyper3D Rodin luggage trolley obstacle!
    const model = models.cart ? models.cart.clone() : makeFallbackCart();
    g.add(model);
    const warn = new THREE.Mesh(
      new THREE.RingGeometry(0.82, 1.02, 24),
      new THREE.MeshBasicMaterial({ color: 0xfb7185, side: THREE.DoubleSide, transparent: true, opacity: 0.65 })
    );
    warn.rotation.x = -Math.PI / 2;
    warn.position.y = 0.05;
    g.add(warn);
  }
  g.position.set(LANE_X[ev.lane], 0, -SPAWN_AHEAD_SEC * SCROLL_SPEED);
  scene.add(g);
  return g;
}

let comboBumpTimer = null;
function updateHUD() {
  // Mechanical Solari split-flap score tiles (tick-animate only changed digits!)
  const s = String(score).padStart(6, '0').slice(-6);
  for (let i = 0; i < 6; i++) {
    const tile = scoreFlaps[i];
    if (!tile) continue;
    if (tile.textContent !== s[i]) {
      tile.textContent = s[i];
      tile.classList.remove('pop');
      void tile.offsetWidth;
      tile.classList.add('pop');
    }
    tile.classList.toggle('amber', feverActive);
  }
  prevScoreStr = s;

  // Priority Baggage Tag Combo Counter
  comboNumEl.textContent = String(combo);
  comboTag.classList.toggle('visible', combo >= 2);
  if (combo >= 2) {
    comboTag.classList.add('bump');
    clearTimeout(comboBumpTimer);
    comboBumpTimer = setTimeout(() => comboTag.classList.remove('bump'), 95);
  }

  // Accuracy + 4-Segment Multiplier Gauge
  const total = perfects + greats + misses;
  const acc = total === 0 ? 100 : Math.round(((perfects + greats * 0.75) / total) * 100);
  accEl.textContent = `ACC ${acc}%`;
  const mult = feverActive ? 4 : combo >= 25 ? 2 : 1;
  multBadge.textContent = feverActive ? '4X FEVER' : `${mult}X SPEED`;
  multBadge.classList.toggle('fever', feverActive);
  const litSegs = feverActive ? 4 : Math.min(4, Math.floor(combo / 7));
  gaugeSegs.forEach((seg, idx) => {
    seg.classList.toggle('on', idx < litSegs && !feverActive);
    seg.classList.toggle('fever', idx < litSegs && feverActive);
  });
}

function setLane(laneIdx) {
  const clamped = Math.max(0, Math.min(2, laneIdx));
  if (clamped !== currentLane) {
    currentLane = clamped;
    playArcadeTone('lane');
  }
  // Flash button highlight
  for (let i = 0; i < 3; i++) {
    document.getElementById(`btn-l${i}`)?.classList.toggle('lit', i === currentLane);
  }
}

function triggerJump() {
  if (jumpTimer <= 0.02) {
    jumpTimer = JUMP_DURATION;
    jumpBuffer = 0;
    playArcadeTone('jump');
    const jb = document.getElementById('btn-jump');
    jb?.classList.add('lit');
    setTimeout(() => jb?.classList.remove('lit'), 160);
  } else {
    jumpBuffer = 0.14;
  }
}

function setAutoPilot(on) {
  autoPilot = on;
  btnAutoToggle.textContent = on ? 'AUTO: ON' : 'AUTO: OFF';
  btnAutoToggle.classList.toggle('auto-on', on);
}

// ----------------------------------------------------------------------------
// 6. START / END FLIGHT FLOW
// ----------------------------------------------------------------------------
async function initAudio() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 64;
    analyser.smoothingTimeConstant = 0.72;
    fftData = new Uint8Array(analyser.frequencyBinCount);
  }
  if (audioCtx.state === 'suspended') {
    await audioCtx.resume();
  }
  if (!buffers.track_carryon) {
    await Promise.all([
      decodeUrl('track_carryon', './audio/track_carryon.mp3'),
      decodeUrl('track_bounce', './audio/track_main.mp3'),
      decodeUrl('pa_start', './audio/pa_start.mp3'),
      decodeUrl('pa_fever', './audio/pa_fever.mp3'),
      decodeUrl('pa_combo', './audio/pa_combo.mp3'),
      decodeUrl('pa_complete', './audio/pa_complete.mp3'),
      decodeUrl('sfx_perfect', './audio/sfx_perfect.mp3'),
      decodeUrl('sfx_lane', './audio/sfx_lane.mp3'),
      decodeUrl('sfx_fever', './audio/sfx_fever.mp3'),
      decodeUrl('sfx_miss', './audio/sfx_miss.mp3'),
    ]);
  }
}

async function startGame(useAuto = false) {
  btnPlay.disabled = true;
  btnAutoplay.disabled = true;
  await initAudio();

  // Clear previous active meshes
  for (const item of activeEvents) scene.remove(item.mesh);
  activeEvents = [];
  nextSpawnIdx = 0;
  score = 0; combo = 0; maxCombo = 0;
  perfects = 0; greats = 0; misses = 0;
  currentLane = 1; playerX = 0; jumpTimer = 0; jumpBuffer = 0;
  feverActive = false;
  paFlags = { fever: false, combo50: false, complete: false };
  setAutoPilot(useAuto);
  setLane(1);
  updateHUD();
  feverBanner.classList.remove('active');
  feverFrame.classList.remove('active');
  startOverlay.classList.add('hidden');
  endOverlay.classList.add('hidden');

  beatmap = beatmaps[selectedTrackKey] || beatmaps.carryon;
  document.getElementById('hud-bpm').textContent = selectedTrackKey === 'carryon'
    ? `FLT 2047 · CARRY-ON · ${Math.round(beatmap.bpm)} BPM`
    : `FLT 2047 · GATE BOUNCE · ${Math.round(beatmap.bpm)} BPM`;

  if (musicSource) { try { musicSource.stop(); } catch {} }
  musicSource = audioCtx.createBufferSource();
  musicSource.buffer = selectedTrackKey === 'carryon' ? buffers.track_carryon : buffers.track_bounce;
  const masterGain = audioCtx.createGain();
  masterGain.gain.value = 0.88;
  musicSource.connect(masterGain).connect(analyser).connect(audioCtx.destination);
  songStartCtxTime = audioCtx.currentTime + 0.08;
  musicSource.start(songStartCtxTime);

  state = 'playing';
  triggerPA('pa_start', "Attention passengers. Carry-On Express is now boarding. Let's fly!");
}

function finishGame() {
  state = 'ended';
  feverBanner.classList.remove('active');
  feverFrame.classList.remove('active');
  comboTag.classList.remove('visible');
  const total = Math.max(1, perfects + greats + misses);
  const acc = Math.round(((perfects + greats * 0.75) / total) * 100);
  const rank = acc >= 95 ? 'S+' : acc >= 88 ? 'S' : acc >= 75 ? 'A' : acc >= 60 ? 'B' : 'C';

  document.getElementById('final-score').textContent = String(score).padStart(6, '0');
  document.getElementById('final-sub').textContent = `Max Combo: ${maxCombo} · Accuracy: ${acc}% · 128 BPM`;
  document.getElementById('final-rank').textContent = rank;
  document.getElementById('res-perf').textContent = perfects;
  document.getElementById('res-great').textContent = greats;
  document.getElementById('res-miss').textContent = misses;
  document.getElementById('res-combo').textContent = maxCombo;
  endOverlay.classList.remove('hidden');

  if (!paFlags.complete) {
    paFlags.complete = true;
    triggerPA('pa_complete', 'Flight complete! Welcome aboard Carry-On Express!');
  }
}

// ----------------------------------------------------------------------------
// 7. INPUT HANDLERS (Keyboard + Mouse/Touch)
// ----------------------------------------------------------------------------
window.addEventListener('keydown', (e) => {
  if (state !== 'playing') {
    if (state === 'menu' && (e.code === 'Space' || e.code === 'Enter')) startGame(false);
    return;
  }
  if (e.code === 'KeyA' || e.code === 'Digit1') setLane(0);
  else if (e.code === 'KeyS' || e.code === 'Digit2' || e.code === 'ArrowDown') setLane(1);
  else if (e.code === 'KeyD' || e.code === 'Digit3') setLane(2);
  else if (e.code === 'ArrowLeft') setLane(currentLane - 1);
  else if (e.code === 'ArrowRight') setLane(currentLane + 1);
  else if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
    e.preventDefault();
    triggerJump();
  } else if (e.code === 'KeyP') {
    setAutoPilot(!autoPilot);
  }
});

for (let i = 0; i < 3; i++) {
  const b = document.getElementById(`btn-l${i}`);
  b?.addEventListener('pointerdown', (e) => { e.preventDefault(); if (state === 'playing') setLane(i); });
}
document.getElementById('btn-jump')?.addEventListener('pointerdown', (e) => {
  e.preventDefault(); if (state === 'playing') triggerJump();
});
btnAutoToggle.addEventListener('click', () => setAutoPilot(!autoPilot));
btnPlay.addEventListener('click', () => startGame(false));
btnAutoplay.addEventListener('click', () => startGame(true));
document.getElementById('btn-replay').addEventListener('click', () => startGame(false));
document.getElementById('btn-replay-auto').addEventListener('click', () => startGame(true));

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ----------------------------------------------------------------------------
// 8. MAIN 60FPS RENDER & RHYTHM JUDGMENT LOOP
// ----------------------------------------------------------------------------
let lastTime = performance.now();

function animate(now) {
  if (!CAPTURE_MODE) requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  // Idle showcase animation in menu/end screens
  const idleT = now * 0.001;
  if (state !== 'playing') {
    beltTex.offset.y -= dt * 0.9;
    if (playerAvatar) {
      playerGroup.position.set(0, 0.08 * Math.sin(idleT * 3.5), 0);
      playerAvatar.rotation.y = Math.sin(idleT * 0.9) * 0.35;
    }
    renderer.render(scene, camera);
    return;
  }

  const songT = audioCtx.currentTime - songStartCtxTime;
  stepPlaying(songT, dt, idleT);
}

function stepPlaying(songT, dt, idleT) {
  const dur = beatmap.duration;
  const pct = Math.max(0, Math.min(100, (songT / dur) * 100));
  progEl.style.width = `${pct}%`;
  planeMarker.style.left = `${pct}%`;

  if (songT >= dur) {
    finishGame();
    renderer.render(scene, camera);
    return;
  }

  // Beat pulse (0..1 decaying sharply on every 128.31 BPM beat!)
  const beatPhase = ((songT - beatmap.phase) / beatmap.spb) % 1;
  const beatPulse = Math.pow(Math.max(0, 1 - (beatPhase < 0 ? beatPhase + 1 : beatPhase) * 2.4), 2);
  if (beatDot) {
    beatDot.style.transform = `scale(${(1 + beatPulse * 0.55).toFixed(2)})`;
    beatDot.style.background = feverActive ? '#ffb800' : '#00e5ff';
  }
  // Live 7-bar Web Audio FFT Equalizer in Departure Board HUD!
  if (analyser && fftData) {
    analyser.getByteFrequencyData(fftData);
    for (let i = 0; i < eqBars.length; i++) {
      const v = fftData[i * 2 + 1] || 0;
      const h = Math.max(3, Math.round((v / 255) * 15));
      eqBars[i].style.height = `${h}px`;
    }
  }

  // Check BOARDING FEVER windows
  const inFever = beatmap.feverWindows.some((w) => songT >= w.start && songT <= w.end);
  if (inFever && !feverActive) {
    feverActive = true;
    feverBanner.classList.add('active');
    feverFrame.classList.add('active');
    playArcadeTone('fever');
    updateHUD();
    if (!paFlags.fever) {
      paFlags.fever = true;
      triggerPA('pa_fever', 'Boarding Fever! Cleared for takeoff!');
    }
  } else if (!inFever && feverActive) {
    feverActive = false;
    feverBanner.classList.remove('active');
    feverFrame.classList.remove('active');
    updateHUD();
  }

  // Animate conveyor belt & terminal ceiling arches synced to speed
  beltTex.offset.y -= dt * (SCROLL_SPEED / 9.3);
  for (const arch of terminalArches) {
    arch.position.z += SCROLL_SPEED * dt;
    if (arch.position.z > 12) arch.position.z -= ARCH_COUNT * ARCH_SPACING;
  }

  // Beat-reactive LED rails & Fever golden glow
  const railColor = feverActive ? 0xf59e0b : 0x38bdf8;
  ledMat.color.setHex(railColor);
  ledMat.emissive.setHex(railColor);
  ledMat.emissiveIntensity = 1.2 + beatPulse * 1.6;
  archStripMat.emissiveIntensity = 0.8 + beatPulse * 1.5;
  heroSpot.color.setHex(feverActive ? 0xfbbf24 : 0x38bdf8);
  heroSpot.intensity = 5.0 + beatPulse * 4.0;
  feverRing.material.opacity = feverActive ? 0.55 + beatPulse * 0.35 : 0.0;
  feverRing.scale.setScalar(1.0 + beatPulse * 0.16);

  // Overhead Hyper3D Jet Flyover during Fever!
  if (feverActive) {
    jetGroup.visible = true;
    const fw = beatmap.feverWindows.find((w) => songT >= w.start && songT <= w.end);
    const fProg = (songT - fw.start) / Math.max(1, fw.end - fw.start);
    jetGroup.position.x = -38 + fProg * 76;
    jetGroup.position.y = 7.4 + Math.sin(fProg * Math.PI) * 1.8;
    jetGroup.position.z = -24 - Math.sin(fProg * Math.PI) * 8;
    jetGroup.rotation.z = -0.14 + Math.sin(fProg * Math.PI * 2) * 0.06;
  } else {
    jetGroup.visible = false;
  }

  // Smooth cinematic camera (full suitcase + wheels + stickers clearly framed above controls — ZERO shake!)
  const targetCamZ = feverActive ? 9.55 : 8.85;
  camera.position.z += (targetCamZ - camera.position.z) * Math.min(1, dt * 3.5);
  camera.position.x += (playerX * 0.24 - camera.position.x) * Math.min(1, dt * 5.0);
  camera.lookAt(playerX * 0.14, 1.05, -10.5);

  // Spawn upcoming beatmap events
  while (nextSpawnIdx < beatmap.events.length && beatmap.events[nextSpawnIdx].t <= songT + SPAWN_AHEAD_SEC) {
    const ev = beatmap.events[nextSpawnIdx++];
    activeEvents.push({ ev, mesh: buildEventMesh(ev), judged: false });
  }

  // Auto-Pilot AI anticipation (~180ms lead time for crisp human-like lane glides & beat jumps!)
  if (autoPilot) {
    const nextHit = activeEvents.find((a) => !a.judged && a.ev.type !== 'cart' && a.ev.t >= songT - 0.02);
    if (nextHit) {
      if (nextHit.ev.t - songT <= 0.22 && currentLane !== nextHit.ev.lane) {
        setLane(nextHit.ev.lane);
      }
      if (nextHit.ev.type === 'jump' && nextHit.ev.t - songT <= 0.16 && nextHit.ev.t - songT > -0.02 && jumpTimer <= 0.02) {
        triggerJump();
      }
    }
  }

  // Player smooth spring lane glide + parabolic beat jump + squash/stretch
  const targetX = LANE_X[currentLane];
  const vx = (targetX - playerX) * Math.min(1, dt * 16.5);
  playerX += vx;

  if (jumpBuffer > 0) {
    jumpBuffer -= dt;
    if (jumpTimer <= 0.02) triggerJump();
  }
  let playerY = 0;
  let scaleY = 1.0 + beatPulse * 0.055;
  let scaleXZ = 1.0 - beatPulse * 0.025;
  if (jumpTimer > 0) {
    jumpTimer = Math.max(0, jumpTimer - dt);
    const p = 1 - jumpTimer / JUMP_DURATION; // 0..1
    playerY = Math.sin(p * Math.PI) * JUMP_HEIGHT;
    scaleY = 1.0 + Math.sin(p * Math.PI) * 0.14;
    scaleXZ = 1.0 - Math.sin(p * Math.PI) * 0.07;
  }
  playerGroup.position.set(playerX, playerY, 0);
  if (playerAvatar) {
    playerAvatar.rotation.z = THREE.MathUtils.clamp(-vx * 0.45, -0.28, 0.28);
    // Keep colorful travel stickers cleanly visible to the player with lively 3/4 lean!
    playerAvatar.rotation.y = vx * 0.22;
    playerAvatar.scale.set(scaleXZ, scaleY, scaleXZ);
  }

  // Highlight active lane judgment pad
  for (let l = 0; l < 3; l++) {
    const active = l === currentLane;
    judgePads[l].ringMat.emissiveIntensity = active ? 2.4 + beatPulse * 1.4 : 0.65;
    judgePads[l].glow.material.opacity = active ? 0.26 + beatPulse * 0.16 : 0.06;
  }

  // Update active beat objects & evaluate judgments
  for (let i = activeEvents.length - 1; i >= 0; i--) {
    const item = activeEvents[i];
    const dtEv = item.ev.t - songT; // >0 approaching, 0 at judgment line, <0 passed
    item.mesh.position.z = -dtEv * SCROLL_SPEED;

    // Spin collectible notes
    const spin = item.mesh.getObjectByName('spin');
    if (spin) { spin.rotation.y += dt * 3.5; spin.position.y = 1.05 + Math.sin(idleT * 6 + item.ev.t) * 0.14; }
    const halo = item.mesh.getObjectByName('halo');
    if (halo) { halo.rotation.x = idleT * 2.5; halo.rotation.y = idleT * 1.8; }

    // Judgment check near z = 0
    if (!item.judged) {
      const sameLane = Math.abs(playerX - LANE_X[item.ev.lane]) < 1.18;
      if (item.ev.type === 'cart') {
        // Obstacle cart: punish only if player collides directly inside its lane without jumping high
        if (Math.abs(dtEv) < 0.08 && sameLane && playerY < 1.2) {
          item.judged = true;
          misses++; combo = 0;
          playArcadeTone('miss');
          showJudge('BUMPED CART!', '#fb7185');
          spawnBurst(LANE_X[item.ev.lane], 0.9, 0, 0xfb7185, 14);
          updateHUD();
        } else if (dtEv < -0.15) {
          item.judged = true;
        }
      } else if (item.ev.type === 'jump') {
        if (dtEv <= 0.08 && dtEv >= -GREAT_WIN && sameLane && playerY >= 0.42) {
          item.judged = true;
          const isPerf = Math.abs(dtEv) <= PERFECT_WIN;
          const mult = feverActive ? 4 : combo >= 25 ? 2 : 1;
          score += (isPerf ? 1200 : 800) * mult;
          combo++; maxCombo = Math.max(maxCombo, combo);
          if (isPerf) perfects++; else greats++;
          playArcadeTone(isPerf ? 'perfect' : 'great');
          showJudge(isPerf ? 'PERFECT JUMP!' : 'GREAT JUMP', isPerf ? '#fde047' : '#38bdf8');
          spawnBurst(LANE_X[item.ev.lane], 0.7, 0, 0xfde047, 22);
          updateHUD();
        } else if (dtEv < -GREAT_WIN) {
          item.judged = true;
          misses++; combo = 0;
          playArcadeTone('miss');
          showJudge('MISS', '#fb7185');
          updateHUD();
        }
      } else {
        // X-Ray Gate or Sticker Note: snap cleanly right ON the beat (dtEv <= 0.055) for crisp PERFECT hits!
        if (dtEv <= 0.055 && dtEv >= -GREAT_WIN && sameLane) {
          item.judged = true;
          const isPerf = Math.abs(dtEv) <= PERFECT_WIN;
          const mult = feverActive ? 4 : combo >= 25 ? 2 : 1;
          const pts = (item.ev.type === 'gate' ? 1000 : 600) * (isPerf ? 1 : 0.7) * mult;
          score += Math.round(pts);
          combo++; maxCombo = Math.max(maxCombo, combo);
          if (isPerf) perfects++; else greats++;
          playArcadeTone(isPerf ? 'perfect' : 'great');
          showJudge(isPerf ? 'PERFECT' : 'GREAT', isPerf ? '#34d399' : '#38bdf8');
          spawnBurst(LANE_X[item.ev.lane], 1.1, 0, item.ev.type === 'gate' ? 0x38bdf8 : 0xfde047, item.ev.type === 'gate' ? 24 : 16);
          if (item.ev.type === 'note') item.mesh.visible = false;
          const curt = item.mesh.getObjectByName('curtain');
          if (curt) { curt.material.color.setHex(0xfde047); curt.material.opacity = 0.65; }
          if (combo === 45 && !paFlags.combo50) {
            paFlags.combo50 = true;
            triggerPA('pa_combo', 'First class rhythm! Keep rolling!');
          }
          updateHUD();
        } else if (dtEv < -GREAT_WIN) {
          item.judged = true;
          misses++; combo = 0;
          playArcadeTone('miss');
          showJudge('MISS', '#fb7185');
          updateHUD();
        }
      }
    }

    if (dtEv < -DESPAWN_BEHIND_SEC) {
      scene.remove(item.mesh);
      activeEvents.splice(i, 1);
    }
  }

  // Update particles
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life -= dt;
    if (p.life <= 0) {
      scene.remove(p.mesh);
      particles.splice(i, 1);
      continue;
    }
    p.vy -= 12.5 * dt;
    p.mesh.position.x += p.vx * dt;
    p.mesh.position.y += p.vy * dt;
    p.mesh.position.z += p.vz * dt;
    p.mesh.rotation.x += dt * 7;
    p.mesh.rotation.y += dt * 9;
    p.mesh.material.opacity = p.life / p.maxLife;
  }

  renderer.render(scene, camera);
}

// ----------------------------------------------------------------------------
// 9. BOOTSTRAP: LOAD BOTH BEATMAPS (Carry-On Default + Boarding Gate Bounce) + 4 HYPER3D .GLB MODELS
// ----------------------------------------------------------------------------
function selectTrack(key) {
  selectedTrackKey = key;
  beatmap = beatmaps[key] || beatmaps.carryon;
  document.querySelectorAll('#track-selector .track-pill').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.track === key);
  });
  const routeBadge = document.getElementById('bp-route-bpm');
  if (routeBadge && beatmap) {
    routeBadge.textContent = key === 'carryon' ? 'CARRY-ON · 3 LANES' : `${Math.round(beatmap.bpm)} BPM · 3 LANES`;
  }
}

document.querySelectorAll('#track-selector .track-pill').forEach((btn) => {
  btn.addEventListener('click', () => selectTrack(btn.dataset.track));
});

async function boot() {
  const [bmCarry, bmBounce] = await Promise.all([
    fetch('./beatmap_carryon.json').then((r) => r.json()),
    fetch('./beatmap.json').then((r) => r.json()),
  ]);
  beatmaps = { carryon: bmCarry, bounce: bmBounce };
  selectTrack('carryon');
  document.getElementById('hud-bpm').textContent = `FLT 2047 · CARRY-ON · ${Math.round(beatmap.bpm)} BPM`;

  // Load all 4 Blender-prepped Hyper3D Rodin 2K PBR .glb assets in parallel!
  await Promise.all([
    loadGlb('suitcase', './models/hero_suitcase.glb', 0, 1.0),
    loadGlb('gate', './models/xray_gate.glb', 0, 1.0),
    loadGlb('cart', './models/luggage_cart.glb', 0, 1.0),
    loadGlb('jet', './models/jet_plane.glb', Math.PI / 2, 1.0),
  ]);

  playerAvatar = models.suitcase ? models.suitcase.clone() : makeFallbackSuitcase();
  playerGroup.add(playerAvatar);

  const jetMesh = models.jet ? models.jet.clone() : makeFallbackJet();
  jetGroup.add(jetMesh);

  loadStatus.textContent = loadedGlbCount === 4
    ? 'All 4 Hyper3D Rodin 2K PBR 3D models & ElevenLabs audio ready!'
    : `${loadedGlbCount}/4 Hyper3D GLB models loaded · Ready for takeoff!`;
  btnPlay.textContent = 'BOARD FLIGHT ▸';
  btnPlay.disabled = false;
  btnAutoplay.disabled = false;
  state = 'menu';

  // Deterministic 60fps offline trailer capture API (active only when ?capture=1)
  function startCapture(trackKey = 'carryon') {
    selectTrack(trackKey);
    for (const item of activeEvents) scene.remove(item.mesh);
    activeEvents = [];
    for (const p of particles) scene.remove(p.mesh);
    particles.length = 0;
    nextSpawnIdx = 0;
    score = 0; combo = 0; maxCombo = 0;
    perfects = 0; greats = 0; misses = 0;
    currentLane = 1; playerX = 0; jumpTimer = 0; jumpBuffer = 0;
    feverActive = false;
    paFlags = { fever: false, combo50: false, complete: false };
    setAutoPilot(true);
    setLane(1);
    updateHUD();
    startOverlay.classList.add('hidden');
    endOverlay.classList.add('hidden');
    state = 'playing';
  }
  function stepCaptureFrame(songT, dt) {
    stepPlaying(songT, dt, songT);
  }

  // Expose quick hook for automated trailer recording / QA
  window.__CARRYON__ = { startGame, setAutoPilot, setLane, triggerJump, startCapture, stepCaptureFrame, getState: () => ({ state, score, combo, perfects, greats, misses, loadedGlbCount }) };
}

boot();
if (!CAPTURE_MODE) requestAnimationFrame(animate);
