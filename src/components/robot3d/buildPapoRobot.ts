import * as THREE from 'three';
import type { HeroMood } from '../../lib/heroMascotEvents';
import { createPapoRobotTextures, type PapoRobotTextureSet } from './robotTextures';
import { buildRobotServiceProps, hasServiceProp, type RobotPropsRig } from './robotProps';

export type RobotRole = 'mteja' | 'dereva' | 'vendor' | 'wakala';
export type HeroPoseMode =
  | 'wave'
  | 'peace_sit'
  | 'crossed'
  | 'think'
  | 'sit_ledge'
  | 'tablet'
  | 'thumbs_up'
  | 'hug_heart';

export interface RobotAnimState {
  role: RobotRole;
  mood: HeroMood;
  isSpeaking: boolean;
  isDragging: boolean;
  isHeld: boolean;
  isWalking: boolean;
  isSitting: boolean;
  isNightMode: boolean;
  justLanded: boolean;
  isJumping: boolean;
  isWaving?: boolean;
  heroPose?: HeroPoseMode | null;
  facing: 'left' | 'right';
  eyeX: number; // -1..1
  eyeY: number; // -1..1
  spinOffsetY: number; // extra user-triggered 360° spin radians
  reducedMotion: boolean;
}

export interface PapoRobotRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  headPivot: THREE.Group;
  leftEye: THREE.Group;
  rightEye: THREE.Group;
  leftPupil: THREE.Group;
  rightPupil: THREE.Group;
  leftHappyArc: THREE.Mesh;
  rightHappyArc: THREE.Mesh;
  leftSleepArc: THREE.Mesh;
  rightSleepArc: THREE.Mesh;
  leftAlertArc: THREE.Mesh;
  rightAlertArc: THREE.Mesh;
  leftBrow: THREE.Mesh;
  rightBrow: THREE.Mesh;
  mouthPivot: THREE.Group;
  tongueMesh: THREE.Mesh;
  ideaOrb: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
  leftForearmPivot: THREE.Group;
  rightForearmPivot: THREE.Group;
  leftHand: HandRig;
  rightHand: HandRig;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  leftKneePivot: THREE.Group;
  rightKneePivot: THREE.Group;
  capeBackGeo: THREE.BufferGeometry;
  capeFrontGeo: THREE.BufferGeometry;
  capeBasePositions: Float32Array;
  glowRingMesh: THREE.Mesh;
  glowRingMat: THREE.MeshBasicMaterial;
  haloSprites: THREE.Sprite[];
  earHalos: THREE.Sprite[];
  neonMat: THREE.MeshStandardMaterial;
  neonRingMat: THREE.MeshStandardMaterial;
  accentTrimMat: THREE.MeshStandardMaterial;
  sparklePoints: THREE.Points;
  sparkleMat: THREE.PointsMaterial;
  sparkleBase: Float32Array;
  speedLinesGroup: THREE.Group;
  speedLineMat: THREE.MeshBasicMaterial;
  tabletGroup: THREE.Group;
  heartGroup: THREE.Group;
  serviceProps: RobotPropsRig;
  textures: PapoRobotTextureSet;
  dispose: () => void;
}

type HandGesture = 'open' | 'fist' | 'peace' | 'like';

interface HandRig {
  openGroup: THREE.Group;
  fistGroup: THREE.Group;
  peaceGroup: THREE.Group;
  likeGroup: THREE.Group;
}

const ROLE_COLORS: Record<RobotRole, { neon: number; trim: number }> = {
  mteja: { neon: 0x00d8ff, trim: 0xff7a00 },
  dereva: { neon: 0x10b981, trim: 0xf59e0b },
  vendor: { neon: 0xa855f7, trim: 0xf472b6 },
  wakala: { neon: 0x14b8a6, trim: 0xfcd116 },
};

function makeCurvedBannerGeo(
  radius: number,
  arcAngle: number,
  height: number,
  segX = 24,
  segY = 4
): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(
    radius,
    radius * 0.96,
    height,
    segX,
    segY,
    true,
    -arcAngle / 2,
    arcAngle
  );
}

function buildCapeGeometry(isBackFace: boolean): THREE.PlaneGeometry {
  const segX = 16;
  const segY = 18;
  const geo = new THREE.PlaneGeometry(1.2, 1.08, segX, segY);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const t = THREE.MathUtils.clamp((0.54 - y) / 1.08, 0, 1);
    const flare = 0.56 + t * 0.95;
    const nx = x * flare;
    const ny = y - 0.54;
    // Soft vertical shoulder pleats + heroic trailing sweep
    const pleat = Math.sin(x * 8.5) * 0.025 * (0.3 + t * 0.9);
    const arch = Math.pow(t, 1.12) * 0.44;
    const cup = x * x * (0.14 + t * 0.09);
    const nz = -arch + cup + pleat + (isBackFace ? -0.013 : 0.013);
    pos.setXYZ(i, nx, ny, nz);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Sculpted rounded chunky sneaker using beveled ExtrudeGeometry & curved TubeGeometry laces. */
function createSneaker(
  mats: {
    blackLeather: THREE.Material;
    whiteGloss: THREE.Material;
    orangeMat: THREE.Material;
    neonMat: THREE.Material;
    soleBadgeMat: THREE.Material;
    glowSpriteMat: THREE.SpriteMaterial;
  },
  sideSign: 1 | -1,
  track: <T extends { dispose: () => void }>(item: T) => T,
  haloSprites: THREE.Sprite[]
): THREE.Group {
  const g = new THREE.Group();

  // Smooth rounded sole silhouette (footprint shape in XZ extruded up)
  const soleShape = new THREE.Shape();
  soleShape.moveTo(-0.14, -0.15);
  soleShape.quadraticCurveTo(0, -0.2, 0.14, -0.15);
  soleShape.quadraticCurveTo(0.185, 0.02, 0.165, 0.2);
  soleShape.quadraticCurveTo(0.145, 0.36, 0, 0.37);
  soleShape.quadraticCurveTo(-0.145, 0.36, -0.165, 0.2);
  soleShape.quadraticCurveTo(-0.185, 0.02, -0.14, -0.15);

  const soleGeo = track(
    new THREE.ExtrudeGeometry(soleShape, {
      depth: 0.068,
      bevelEnabled: true,
      bevelThickness: 0.024,
      bevelSize: 0.018,
      bevelSegments: 4,
      curveSegments: 18,
    })
  );
  soleGeo.rotateX(Math.PI / 2);
  const soleMesh = new THREE.Mesh(soleGeo, mats.whiteGloss);
  soleMesh.position.y = 0.095;
  soleMesh.castShadow = true;
  soleMesh.receiveShadow = true;
  g.add(soleMesh);

  // Curved cyan LED neon tube wrapping perimeter of the midsole
  const ledCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-0.145, 0.036, -0.13),
      new THREE.Vector3(-0.175, 0.032, 0.06),
      new THREE.Vector3(-0.145, 0.032, 0.27),
      new THREE.Vector3(0, 0.036, 0.355),
      new THREE.Vector3(0.145, 0.032, 0.27),
      new THREE.Vector3(0.175, 0.032, 0.06),
      new THREE.Vector3(0.145, 0.036, -0.13),
      new THREE.Vector3(0, 0.04, -0.175),
    ],
    true
  );
  const ledTube = new THREE.Mesh(
    track(new THREE.TubeGeometry(ledCurve, 36, 0.016, 8, true)),
    mats.neonMat
  );
  g.add(ledTube);

  // Rounded matte-black upper shoe body
  const upperGeo = track(new THREE.SphereGeometry(0.165, 24, 18));
  const upper = new THREE.Mesh(upperGeo, mats.blackLeather);
  upper.scale.set(0.95, 0.88, 1.32);
  upper.position.set(0, 0.17, 0.065);
  upper.castShadow = true;
  g.add(upper);

  // High-top padded ankle cuff dome
  const ankle = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.132, 0.155, 0.2, 22)),
    mats.blackLeather
  );
  ankle.position.set(0, 0.22, -0.02);
  ankle.castShadow = true;
  g.add(ankle);

  // Glossy white rounded toe bumper cap
  const toeCap = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.142, 20, 14)),
    mats.whiteGloss
  );
  toeCap.scale.set(1.02, 0.56, 0.92);
  toeCap.position.set(0, 0.125, 0.245);
  g.add(toeCap);

  // Padded vibrant orange ankle collar torus
  const collar = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.132, 0.044, 14, 26)),
    mats.orangeMat
  );
  collar.rotation.x = Math.PI / 2;
  collar.position.set(0, 0.31, -0.025);
  g.add(collar);

  // Softly rounded orange sneaker tongue
  const tongue = new THREE.Mesh(
    track(new THREE.CapsuleGeometry(0.068, 0.08, 8, 16)),
    mats.orangeMat
  );
  tongue.scale.set(1.1, 1.0, 0.55);
  tongue.rotation.x = -0.36;
  tongue.position.set(0, 0.295, 0.105);
  g.add(tongue);

  // Curved TubeGeometry criss-cross orange shoelaces
  for (let i = 0; i < 3; i++) {
    const z = 0.205 - i * 0.04;
    const y = 0.195 + i * 0.036;
    const lCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.095, y - 0.008, z + 0.005),
      new THREE.Vector3(0, y + 0.026, z + 0.028),
      new THREE.Vector3(0.095, y - 0.008, z - 0.005),
    ]);
    const lace = new THREE.Mesh(
      track(new THREE.TubeGeometry(lCurve, 12, 0.014, 8, false)),
      mats.orangeMat
    );
    g.add(lace);
  }

  // Rear glowing heel blue bar + soft bloom halo sprite
  const heelLed = new THREE.Mesh(
    track(new THREE.CapsuleGeometry(0.024, 0.16, 6, 12)),
    mats.neonMat
  );
  heelLed.rotation.z = Math.PI / 2;
  heelLed.position.set(0, 0.17, -0.165);
  g.add(heelLed);

  const heelGlow = new THREE.Sprite(mats.glowSpriteMat);
  heelGlow.scale.set(0.28, 0.2, 1);
  heelGlow.position.set(0, 0.16, -0.18);
  g.add(heelGlow);
  haloSprites.push(heelGlow);

  // Signature orange Papo pin badge on the outer ankle
  const badge = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.128, 0.128)),
    mats.soleBadgeMat
  );
  badge.position.set(sideSign * 0.156, 0.195, -0.01);
  badge.rotation.y = sideSign * (Math.PI / 2);
  g.add(badge);

  return g;
}

/**
 * Builds an articulated glossy white-gloved 3D hand with 3 clean pose groups:
 * - 'open': 5 splayed fingers for waving
 * - 'fist': curled fist with thumb across for sprinting / hip rest
 * - 'peace': V-shaped index & middle fingers for joyful cross-legged sit
 */
function createArticulatedHand(
  side: 1 | -1,
  whiteMat: THREE.Material,
  darkMat: THREE.Material,
  track: <T extends { dispose: () => void }>(item: T) => T
): { root: THREE.Group; rig: HandRig } {
  const root = new THREE.Group();
  const fingerGeo = track(new THREE.CapsuleGeometry(0.025, 0.082, 6, 10));
  const thumbGeo = track(new THREE.CapsuleGeometry(0.026, 0.056, 6, 10));
  const palmGeo = track(new THREE.SphereGeometry(0.092, 16, 12));

  // Shared subtle wrist-palm connector pad
  const pad = new THREE.Mesh(palmGeo, whiteMat);
  pad.scale.set(0.95, 0.92, 0.62);
  pad.castShadow = true;
  root.add(pad);

  // 1. OPEN 5-FINGER HAND (friendly wave)
  const openGroup = new THREE.Group();
  const spreadAngles = [-0.52, -0.18, 0.16, 0.48];
  const fingerLengths = [0.82, 1.0, 1.08, 0.92];
  spreadAngles.forEach((ang, i) => {
    const f = new THREE.Mesh(fingerGeo, whiteMat);
    const len = fingerLengths[i];
    f.scale.set(1, len, 1);
    const ox = (i - 1.5) * 0.044 * side;
    f.position.set(ox, -0.105 - len * 0.015, 0);
    f.rotation.z = ang * side;
    openGroup.add(f);
  });
  const openThumb = new THREE.Mesh(thumbGeo, whiteMat);
  openThumb.position.set(-side * 0.098, -0.02, 0.022);
  openThumb.rotation.z = -side * 0.92;
  openGroup.add(openThumb);
  openGroup.visible = false;
  root.add(openGroup);

  // 2. CLOSED FIST (heroic dash / hip rest / crossed arms)
  const fistGroup = new THREE.Group();
  const fistCore = new THREE.Mesh(track(new THREE.SphereGeometry(0.098, 16, 12)), whiteMat);
  fistCore.scale.set(1.06, 0.95, 0.94);
  fistCore.position.set(0, -0.032, 0.012);
  fistCore.castShadow = true;
  fistGroup.add(fistCore);
  for (let i = 0; i < 4; i++) {
    const knuckle = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.022, 0.038, 5, 8)), whiteMat);
    knuckle.rotation.x = Math.PI / 2;
    knuckle.position.set((i - 1.5) * 0.038, -0.075, 0.055);
    fistGroup.add(knuckle);
  }
  const fistThumb = new THREE.Mesh(thumbGeo, darkMat);
  fistThumb.scale.set(0.95, 0.88, 0.8);
  fistThumb.position.set(-side * 0.045, -0.042, 0.088);
  fistThumb.rotation.z = side * 1.15;
  fistGroup.add(fistThumb);
  root.add(fistGroup);

  // 3. PEACE SIGN (✌️ joyful cross-legged sit)
  const peaceGroup = new THREE.Group();
  const pIndex = new THREE.Mesh(fingerGeo, whiteMat);
  pIndex.scale.set(1.02, 1.24, 1.02);
  pIndex.position.set(side * 0.046, -0.135, 0.01);
  pIndex.rotation.z = side * 0.28;
  peaceGroup.add(pIndex);

  const pMiddle = new THREE.Mesh(fingerGeo, whiteMat);
  pMiddle.scale.set(1.02, 1.22, 1.02);
  pMiddle.position.set(-side * 0.042, -0.132, 0.01);
  pMiddle.rotation.z = -side * 0.24;
  peaceGroup.add(pMiddle);

  const curled1 = new THREE.Mesh(track(new THREE.SphereGeometry(0.034, 10, 8)), whiteMat);
  curled1.position.set(side * 0.068, -0.06, 0.046);
  const curled2 = new THREE.Mesh(track(new THREE.SphereGeometry(0.032, 10, 8)), whiteMat);
  curled2.position.set(-side * 0.068, -0.055, 0.046);
  peaceGroup.add(curled1, curled2);
  peaceGroup.visible = false;
  root.add(peaceGroup);

  // 4. THUMBS-UP / LIKE (👍)
  const likeGroup = new THREE.Group();
  const likeFist = new THREE.Mesh(track(new THREE.SphereGeometry(0.094, 14, 10)), whiteMat);
  likeFist.scale.set(1.02, 0.92, 0.92);
  likeFist.position.set(0, -0.028, 0.014);
  likeGroup.add(likeFist);
  for (let i = 0; i < 4; i++) {
    const k = new THREE.Mesh(track(new THREE.CapsuleGeometry(0.02, 0.036, 5, 8)), whiteMat);
    k.rotation.x = Math.PI / 2;
    k.position.set((i - 1.5) * 0.034, -0.068, 0.058);
    likeGroup.add(k);
  }
  const likeThumb = new THREE.Mesh(thumbGeo, whiteMat);
  likeThumb.scale.set(1.18, 1.48, 1.18);
  // Point upward relative to the raised forearm orientation
  likeThumb.position.set(-side * 0.065, -0.145, 0.018);
  likeThumb.rotation.z = -side * 0.14;
  likeGroup.add(likeThumb);
  likeGroup.visible = false;
  root.add(likeGroup);

  return { root, rig: { openGroup, fistGroup, peaceGroup, likeGroup } };
}

function setHandGesture(rig: HandRig, gesture: HandGesture): void {
  rig.openGroup.visible = gesture === 'open';
  rig.fistGroup.visible = gesture === 'fist';
  rig.peaceGroup.visible = gesture === 'peace';
  rig.likeGroup.visible = gesture === 'like';
}

function createTabletScreenTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 176;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#091124';
  ctx.fillRect(0, 0, c.width, c.height);

  // Subtle glow header
  const grad = ctx.createLinearGradient(0, 0, c.width, 0);
  grad.addColorStop(0, '#0ea5e9');
  grad.addColorStop(1, '#f97316');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, c.width, 28);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 14px system-ui, sans-serif';
  ctx.fillText('PAPO HAPO', 16, 19);

  // Mini dashboard cards
  ctx.fillStyle = '#13203d';
  ctx.fillRect(14, 42, 108, 56);
  ctx.fillRect(134, 42, 108, 56);
  ctx.fillStyle = '#22d3ee';
  ctx.fillRect(24, 54, 62, 10);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(24, 72, 86, 12);

  ctx.fillStyle = '#fb923c';
  ctx.fillRect(144, 54, 54, 10);
  ctx.fillStyle = '#34d399';
  ctx.fillRect(144, 72, 74, 12);

  // Bar chart row
  ctx.fillStyle = '#13203d';
  ctx.fillRect(14, 110, 228, 52);
  const bars = [20, 32, 24, 38, 28, 42, 34];
  bars.forEach((h, i) => {
    ctx.fillStyle = i % 2 === 0 ? '#06b6d4' : '#f97316';
    ctx.fillRect(28 + i * 30, 152 - h, 18, h);
  });

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildPapoRobot(maxAnisotropy = 4): PapoRobotRig {
  const textures = createPapoRobotTextures(maxAnisotropy);
  const disposables: Array<{ dispose: () => void }> = [];
  const haloSprites: THREE.Sprite[] = [];
  const earHalos: THREE.Sprite[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // --- Studio PBR Materials ---
  const whitePorcelain = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xf8fafc,
      roughness: 0.15,
      metalness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
    })
  );

  const matteFleece = track(
    new THREE.MeshStandardMaterial({
      color: 0x161922,
      roughness: 0.85,
      roughnessMap: textures.fabricGrain,
      metalness: 0.04,
    })
  );

  const capCotton = track(
    new THREE.MeshStandardMaterial({
      color: 0x141720,
      roughness: 0.89,
      roughnessMap: textures.fabricGrain,
      metalness: 0.03,
    })
  );

  const blackLeather = track(
    new THREE.MeshStandardMaterial({
      color: 0x181b24,
      roughness: 0.42,
      metalness: 0.15,
    })
  );

  const glossyVisor = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x050912,
      roughness: 0.04,
      metalness: 0.42,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
    })
  );

  const accentTrimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xff7a00,
      roughness: 0.36,
      metalness: 0.06,
      emissive: 0x4f1a00,
      emissiveIntensity: 0.2,
    })
  );

  const darkJointMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x202636,
      roughness: 0.3,
      metalness: 0.65,
    })
  );

  const neonMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x00d8ff,
      emissive: 0x00bfff,
      emissiveIntensity: 2.35,
      roughness: 0.14,
      metalness: 0.1,
    })
  );

  const neonRingMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x42e8ff,
      emissive: 0x00aeff,
      emissiveIntensity: 2.75,
      roughness: 0.1,
      metalness: 0.2,
    })
  );

  const glowSpriteMat = track(
    new THREE.SpriteMaterial({
      map: textures.softGlow,
      color: 0x00d8ff,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );

  const mouthCavityMat = track(
    new THREE.MeshStandardMaterial({ color: 0x1a0608, roughness: 0.75 })
  );

  const tongueMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xef233c,
      roughness: 0.24,
      emissive: 0x52060e,
      emissiveIntensity: 0.28,
    })
  );

  const capLogoMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.capLogo,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );

  const chestLogoMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.chestLogo,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );

  const tzPatchMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.tzFlag,
      roughness: 0.65,
      metalness: 0.04,
    })
  );

  const capeBackMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.capeBack,
      roughness: 0.76,
      metalness: 0.04,
      side: THREE.BackSide,
    })
  );

  const capeFrontMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.capeFront,
      roughness: 0.74,
      metalness: 0.04,
      side: THREE.FrontSide,
    })
  );

  const soleBadgeMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.shoePin,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );

  const glowRingMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.floorGlow,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );

  // --- Root hierarchy grounded cleanly at y = 0 ---
  const root = new THREE.Group();

  // Glowing electric-blue ground ring directly beneath sneakers
  const glowRingMesh = new THREE.Mesh(
    track(new THREE.PlaneGeometry(2.2, 2.2)),
    glowRingMat
  );
  glowRingMesh.rotation.x = -Math.PI / 2;
  glowRingMesh.position.y = 0.008;
  root.add(glowRingMesh);

  // Subtle floating sparkle particles (active on drag, jump, celebration, payment_success)
  const spCount = 16;
  const sparkleBase = new Float32Array(spCount * 3);
  const sparklePos = new Float32Array(spCount * 3);
  for (let i = 0; i < spCount; i++) {
    const a = (i / spCount) * Math.PI * 2;
    const r = 0.48 + (i % 3) * 0.22;
    sparkleBase[i * 3] = Math.cos(a) * r;
    sparkleBase[i * 3 + 1] = 0.1 + (i % 4) * 0.42;
    sparkleBase[i * 3 + 2] = Math.sin(a) * r;
    sparklePos[i * 3] = sparkleBase[i * 3];
    sparklePos[i * 3 + 1] = sparkleBase[i * 3 + 1];
    sparklePos[i * 3 + 2] = sparkleBase[i * 3 + 2];
  }
  const sparkleGeo = track(new THREE.BufferGeometry());
  sparkleGeo.setAttribute('position', new THREE.BufferAttribute(sparklePos, 3));
  const sparkleMat = track(
    new THREE.PointsMaterial({
      map: textures.softGlow,
      color: 0x38e8ff,
      size: 0.24,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  const sparklePoints = new THREE.Points(sparkleGeo, sparkleMat);
  sparklePoints.frustumCulled = false;
  root.add(sparklePoints);

  // Cyan horizontal speed-streak ribbons trailing behind during sprint/transit
  const speedLinesGroup = new THREE.Group();
  const speedLineMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })
  );
  const streakDefs = [
    { x: -0.65, y: 1.72, z: -0.45, w: 1.15, h: 0.042 },
    { x: -0.78, y: 1.38, z: -0.58, w: 1.45, h: 0.06 },
    { x: -0.55, y: 1.05, z: -0.42, w: 1.25, h: 0.048 },
    { x: -0.82, y: 0.68, z: -0.55, w: 1.55, h: 0.055 },
    { x: -0.6, y: 0.36, z: -0.35, w: 1.05, h: 0.038 },
    { x: -0.72, y: 1.56, z: 0.25, w: 0.95, h: 0.032 },
  ];
  streakDefs.forEach((s) => {
    const streak = new THREE.Mesh(track(new THREE.PlaneGeometry(s.w, s.h)), speedLineMat);
    streak.position.set(s.x, s.y, s.z);
    speedLinesGroup.add(streak);
  });
  speedLinesGroup.visible = false;
  root.add(speedLinesGroup);

  // Body pivot
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  // --- LEGS WITH ARTICULATED KNEE PIVOTS & SMOOTH SCULPTED SNEAKERS ---
  const createLeg = (side: 1 | -1) => {
    const legPivot = new THREE.Group();
    legPivot.position.set(side * 0.255, 0.72, 0);

    const thigh = new THREE.Mesh(
      track(new THREE.CapsuleGeometry(0.145, 0.16, 12, 20)),
      whitePorcelain
    );
    thigh.position.set(0, -0.17, 0.02);
    thigh.rotation.z = side * -0.05;
    thigh.castShadow = true;
    legPivot.add(thigh);

    // Articulated knee pivot so running kicks shin back & sitting crosses legs cleanly
    const kneePivot = new THREE.Group();
    kneePivot.position.set(0, -0.34, 0.02);
    legPivot.add(kneePivot);

    const knee = new THREE.Mesh(
      track(new THREE.SphereGeometry(0.132, 18, 14)),
      blackLeather
    );
    knee.scale.set(1.02, 0.84, 1.06);
    knee.position.set(0, 0, 0.02);
    kneePivot.add(knee);

    const shin = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.116, 0.126, 0.2, 18)),
      darkJointMat
    );
    shin.position.set(0, -0.11, -0.01);
    kneePivot.add(shin);

    // Smooth capsule cyan shin light bar
    const shinGlow = new THREE.Mesh(
      track(new THREE.CapsuleGeometry(0.018, 0.14, 6, 10)),
      neonMat
    );
    shinGlow.position.set(side * 0.12, -0.1, 0);
    kneePivot.add(shinGlow);

    const sneaker = createSneaker(
      {
        blackLeather,
        whiteGloss: whitePorcelain,
        orangeMat: accentTrimMat,
        neonMat,
        soleBadgeMat,
        glowSpriteMat,
      },
      side,
      track,
      haloSprites
    );
    sneaker.position.set(side * 0.025, -0.38, -0.02);
    sneaker.rotation.y = side * 0.16;
    kneePivot.add(sneaker);

    bodyPivot.add(legPivot);
    return { legPivot, kneePivot };
  };

  const leftLeg = createLeg(-1);
  const rightLeg = createLeg(1);
  const leftLegPivot = leftLeg.legPivot;
  const rightLegPivot = rightLeg.legPivot;
  const leftKneePivot = leftLeg.kneePivot;
  const rightKneePivot = rightLeg.kneePivot;

  // --- PELVIS & SCULPTED HOODIE TORSO ---
  const pelvis = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.355, 24, 18)),
    blackLeather
  );
  pelvis.scale.set(1.06, 0.72, 0.88);
  pelvis.position.set(0, 0.78, 0);
  pelvis.castShadow = true;
  bodyPivot.add(pelvis);

  const torsoPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.34, 0.02),
    new THREE.Vector2(0.385, 0.18),
    new THREE.Vector2(0.425, 0.42),
    new THREE.Vector2(0.415, 0.62),
    new THREE.Vector2(0.315, 0.72),
    new THREE.Vector2(0.18, 0.75),
    new THREE.Vector2(0.0, 0.75),
  ];
  const torso = new THREE.Mesh(track(new THREE.LatheGeometry(torsoPts, 32)), matteFleece);
  torso.scale.set(1.04, 1.0, 0.84);
  torso.position.set(0, 0.78, 0);
  torso.castShadow = true;
  torso.receiveShadow = true;
  bodyPivot.add(torso);

  // Curved "Papo Hapo" chest logo decal
  const chestDecal = new THREE.Mesh(
    track(makeCurvedBannerGeo(0.398, 1.38, 0.34, 22, 2)),
    chestLogoMat
  );
  chestDecal.scale.set(1.0, 1.0, 0.94);
  chestDecal.position.set(0, 1.18, 0.01);
  bodyPivot.add(chestDecal);

  // Hoodie kangaroo pocket piping & rounded drawstring cords with orange tips!
  [-1, 1].forEach((s) => {
    const pCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.18, 1.08, 0.32),
      new THREE.Vector3(s * 0.24, 0.98, 0.315),
      new THREE.Vector3(s * 0.25, 0.89, 0.3),
    ]);
    const pocketPipe = new THREE.Mesh(
      track(new THREE.TubeGeometry(pCurve, 12, 0.016, 8, false)),
      accentTrimMat
    );
    bodyPivot.add(pocketPipe);

    // Hoodie drawstring hanging softly near collar
    const cordCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.095, 1.46, 0.21),
      new THREE.Vector3(s * 0.11, 1.38, 0.325),
      new THREE.Vector3(s * 0.1, 1.3, 0.35),
    ]);
    const cord = new THREE.Mesh(
      track(new THREE.TubeGeometry(cordCurve, 10, 0.012, 6, false)),
      accentTrimMat
    );
    bodyPivot.add(cord);

    const aglet = new THREE.Mesh(
      track(new THREE.CapsuleGeometry(0.015, 0.028, 6, 8)),
      whitePorcelain
    );
    aglet.position.set(s * 0.1, 1.285, 0.352);
    bodyPivot.add(aglet);
  });

  // Orange collar rim + plush hoodie cowl behind neck
  const collarRing = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.242, 0.044, 14, 28)),
    accentTrimMat
  );
  collarRing.rotation.x = Math.PI / 2 - 0.12;
  collarRing.position.set(0, 1.48, 0.015);
  bodyPivot.add(collarRing);

  const hoodBack = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.275, 0.082, 16, 26, Math.PI * 1.18)),
    matteFleece
  );
  hoodBack.position.set(0, 1.48, -0.09);
  hoodBack.rotation.x = Math.PI * 0.62;
  hoodBack.rotation.z = Math.PI * 0.91;
  bodyPivot.add(hoodBack);

  // Utility belt + glowing cyan circular buckle ring + soft bloom sprite
  const belt = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.355, 0.048, 14, 30)),
    blackLeather
  );
  belt.rotation.x = Math.PI / 2;
  belt.scale.set(1.06, 0.86, 1.0);
  belt.position.set(0, 0.85, 0);
  bodyPivot.add(belt);

  const beltOrangeTrim = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.362, 0.015, 10, 30)),
    accentTrimMat
  );
  beltOrangeTrim.rotation.x = Math.PI / 2;
  beltOrangeTrim.scale.set(1.06, 0.86, 1.0);
  beltOrangeTrim.position.set(0, 0.896, 0);
  bodyPivot.add(beltOrangeTrim);

  const buckleOuter = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.115, 0.028, 14, 28)),
    neonRingMat
  );
  buckleOuter.position.set(0, 0.85, 0.34);
  bodyPivot.add(buckleOuter);

  const buckleCore = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.088, 0.088, 0.045, 22)),
    darkJointMat
  );
  buckleCore.rotation.x = Math.PI / 2;
  buckleCore.position.set(0, 0.85, 0.325);
  bodyPivot.add(buckleCore);

  const buckleDot = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.048, 14, 12)),
    neonMat
  );
  buckleDot.scale.set(1, 1, 0.45);
  buckleDot.position.set(0, 0.85, 0.352);
  bodyPivot.add(buckleDot);

  const beltGlow = new THREE.Sprite(glowSpriteMat);
  beltGlow.scale.set(0.42, 0.42, 1);
  beltGlow.position.set(0, 0.85, 0.38);
  bodyPivot.add(beltGlow);
  haloSprites.push(beltGlow);

  // --- ANIMATED FLOWING TANZANIA FLAG CAPE (higher-res cloth pleats!) ---
  const capePivot = new THREE.Group();
  capePivot.position.set(0, 1.44, -0.22);
  bodyPivot.add(capePivot);

  const capeBackGeo = track(buildCapeGeometry(true));
  const capeFrontGeo = track(buildCapeGeometry(false));
  const capeBasePositions = new Float32Array(
    (capeBackGeo.attributes.position as THREE.BufferAttribute).array
  );

  const capeBackMesh = new THREE.Mesh(capeBackGeo, capeBackMat);
  capeBackMesh.castShadow = true;
  capeBackMesh.receiveShadow = true;
  capePivot.add(capeBackMesh);

  const capeFrontMesh = new THREE.Mesh(capeFrontGeo, capeFrontMat);
  capeFrontMesh.receiveShadow = true;
  capePivot.add(capeFrontMesh);

  // --- ARTICULATED ARMS + 3D SERVICE PROP ANCHOR ON RIGHT HAND ---
  const serviceProps = buildRobotServiceProps();

  const createArm = (side: 1 | -1) => {
    const armPivot = new THREE.Group();
    armPivot.position.set(side * 0.41, 1.33, 0);

    const shoulder = new THREE.Mesh(
      track(new THREE.SphereGeometry(0.148, 18, 14)),
      matteFleece
    );
    shoulder.castShadow = true;
    armPivot.add(shoulder);

    const shoulderPiping = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.138, 0.016, 10, 22)),
      accentTrimMat
    );
    shoulderPiping.rotation.y = Math.PI / 2;
    shoulderPiping.position.set(side * -0.02, 0, 0);
    armPivot.add(shoulderPiping);

    const upperArm = new THREE.Mesh(
      track(new THREE.CapsuleGeometry(0.12, 0.19, 10, 18)),
      matteFleece
    );
    upperArm.position.set(side * 0.06, -0.15, 0);
    upperArm.rotation.z = side * 0.25;
    upperArm.castShadow = true;
    armPivot.add(upperArm);

    const patch = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.018, 0.125, 0.175)),
      tzPatchMat
    );
    patch.position.set(side * 0.168, -0.12, 0.02);
    patch.rotation.z = side * 0.22;
    armPivot.add(patch);

    const cuff = new THREE.Mesh(
      track(new THREE.CapsuleGeometry(0.106, 0.075, 8, 18)),
      accentTrimMat
    );
    cuff.position.set(side * 0.11, -0.29, 0.01);
    cuff.rotation.z = side * 0.22;
    armPivot.add(cuff);

    const forearmPivot = new THREE.Group();
    forearmPivot.position.set(side * 0.12, -0.34, 0.02);
    armPivot.add(forearmPivot);

    const wrist = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.098, 0.092, 0.16, 18)),
      blackLeather
    );
    wrist.position.set(0, -0.08, 0);
    forearmPivot.add(wrist);

    const wristGlow = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.096, 0.021, 10, 22)),
      neonMat
    );
    wristGlow.rotation.x = Math.PI / 2;
    wristGlow.position.set(0, -0.11, 0);
    forearmPivot.add(wristGlow);

    const gloveRim = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.096, 0.028, 10, 20)),
      whitePorcelain
    );
    gloveRim.rotation.x = Math.PI / 2;
    gloveRim.position.set(0, -0.165, 0);
    forearmPivot.add(gloveRim);

    const { root: handRoot, rig: handRig } = createArticulatedHand(
      side,
      whitePorcelain,
      darkJointMat,
      track
    );
    handRoot.position.set(0, -0.22, 0.02);
    forearmPivot.add(handRoot);

    const knuckleGlow = new THREE.Mesh(
      track(new THREE.SphereGeometry(0.042, 12, 10)),
      neonMat
    );
    knuckleGlow.scale.set(1.15, 0.72, 0.55);
    knuckleGlow.position.set(0, -0.2, 0.072);
    forearmPivot.add(knuckleGlow);

    // Attach 3D service props cleanly to the right hand!
    if (side === 1) {
      serviceProps.group.position.set(0.12, -0.26, 0.18);
      forearmPivot.add(serviceProps.group);
    }

    bodyPivot.add(armPivot);
    return { armPivot, forearmPivot, handRig };
  };

  const leftArm = createArm(-1);
  const rightArm = createArm(1);

  // --- HEAD PIVOT ---
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 1.54, 0);
  bodyPivot.add(headPivot);

  const neck = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.135, 0.155, 0.16, 20)),
    darkJointMat
  );
  neck.position.set(0, 0.04, 0);
  headPivot.add(neck);

  // Glossy porcelain white chibi head
  const headMesh = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.56, 40, 30)),
    whitePorcelain
  );
  headMesh.scale.set(1.08, 0.94, 0.96);
  headMesh.position.set(0, 0.5, 0);
  headMesh.castShadow = true;
  headMesh.receiveShadow = true;
  headPivot.add(headMesh);

  // Smooth curved obsidian visor glass mask
  const visorShape = new THREE.Shape();
  const vw = 0.44;
  const vh = 0.19;
  visorShape.moveTo(-vw + 0.13, vh);
  visorShape.quadraticCurveTo(0, vh - 0.07, vw - 0.13, vh);
  visorShape.quadraticCurveTo(vw + 0.03, vh, vw + 0.03, 0);
  visorShape.quadraticCurveTo(vw + 0.03, -vh, vw - 0.13, -vh);
  visorShape.quadraticCurveTo(0, -vh + 0.055, -vw + 0.13, -vh);
  visorShape.quadraticCurveTo(-vw - 0.03, -vh, -vw - 0.03, 0);
  visorShape.quadraticCurveTo(-vw - 0.03, vh, -vw + 0.13, vh);

  const visorGeo = track(
    new THREE.ExtrudeGeometry(visorShape, {
      depth: 0.14,
      bevelEnabled: true,
      bevelThickness: 0.042,
      bevelSize: 0.032,
      bevelSegments: 6,
      curveSegments: 24,
    })
  );
  const vPos = visorGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < vPos.count; i++) {
    const x = vPos.getX(i);
    const y = vPos.getY(i);
    const z = vPos.getZ(i);
    vPos.setZ(i, z - x * x * 0.44 - y * y * 0.12);
  }
  visorGeo.computeVertexNormals();
  const visor = new THREE.Mesh(visorGeo, glossyVisor);
  visor.position.set(0, 0.525, 0.39);
  headPivot.add(visor);

  // Subtle diagonal glossy softbox glass sheen floating on visor front
  const sheenMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.visorSheen,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  const sheenPlane = new THREE.Mesh(track(new THREE.PlaneGeometry(0.84, 0.36)), sheenMat);
  sheenPlane.position.set(0, 0.54, 0.556);
  headPivot.add(sheenPlane);

  // --- REAL 3D EXPRESSIVE GLOWING CYAN EYES + HAPPY ARCS + SLEEPING LIDS ---
  const createEye = (side: 1 | -1) => {
    const eyeGroup = new THREE.Group();
    eyeGroup.position.set(side * 0.205, 0.535, 0.528);
    eyeGroup.rotation.y = side * 0.2;

    // Soft additive bloom halo sprite right behind the eye
    const eyeHalo = new THREE.Sprite(glowSpriteMat);
    eyeHalo.scale.set(0.36, 0.36, 1);
    eyeHalo.position.z = -0.01;
    eyeGroup.add(eyeHalo);
    haloSprites.push(eyeHalo);

    const irisRing = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.112, 0.022, 12, 28)),
      neonRingMat
    );
    eyeGroup.add(irisRing);

    const irisDisc = new THREE.Mesh(
      track(new THREE.CircleGeometry(0.108, 24)),
      track(new THREE.MeshBasicMaterial({ color: 0x0080ff }))
    );
    irisDisc.position.z = -0.004;
    eyeGroup.add(irisDisc);

    const pupilGroup = new THREE.Group();
    pupilGroup.position.z = 0.012;

    const pupil = new THREE.Mesh(
      track(new THREE.CircleGeometry(0.058, 20)),
      track(new THREE.MeshBasicMaterial({ color: 0x030816 }))
    );
    pupilGroup.add(pupil);

    const catchBig = new THREE.Mesh(
      track(new THREE.CircleGeometry(0.027, 14)),
      track(new THREE.MeshBasicMaterial({ color: 0xffffff }))
    );
    catchBig.position.set(-0.026, 0.032, 0.006);
    pupilGroup.add(catchBig);

    const catchSmall = new THREE.Mesh(
      track(new THREE.CircleGeometry(0.012, 12)),
      track(new THREE.MeshBasicMaterial({ color: 0xb8f0ff }))
    );
    catchSmall.position.set(0.028, -0.024, 0.006);
    pupilGroup.add(catchSmall);

    eyeGroup.add(pupilGroup);
    headPivot.add(eyeGroup);

    // Happy crescent arc (^ ^) shown during payment_success / celebration / held
    const happyArc = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.095, 0.026, 10, 22, Math.PI)),
      neonRingMat
    );
    happyArc.position.set(side * 0.205, 0.515, 0.535);
    happyArc.rotation.y = side * 0.2;
    happyArc.visible = false;
    headPivot.add(happyArc);

    // Sleeping crescent arc (u u) shown during sleeping
    const sleepArc = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.092, 0.02, 10, 22, Math.PI)),
      neonMat
    );
    sleepArc.position.set(side * 0.205, 0.555, 0.535);
    sleepArc.rotation.set(0, side * 0.2, Math.PI);
    sleepArc.visible = false;
    headPivot.add(sleepArc);

    // Worried/alert angled arc (> < / / \) shown during payment_failed
    const alertArc = new THREE.Mesh(
      track(new THREE.CapsuleGeometry(0.022, 0.13, 6, 12)),
      neonRingMat
    );
    alertArc.position.set(side * 0.205, 0.535, 0.54);
    alertArc.rotation.set(0, side * 0.2, side * 0.45);
    alertArc.visible = false;
    headPivot.add(alertArc);

    return { eyeGroup, pupilGroup, happyArc, sleepArc, alertArc };
  };

  const leftEyeObj = createEye(-1);
  const rightEyeObj = createEye(1);

  // Cute glossy black eyebrows
  const browGeo = track(new THREE.CapsuleGeometry(0.022, 0.11, 8, 12));
  const leftBrow = new THREE.Mesh(browGeo, blackLeather);
  leftBrow.rotation.z = Math.PI / 2 - 0.12;
  leftBrow.rotation.y = -0.2;
  leftBrow.position.set(-0.21, 0.77, 0.48);
  headPivot.add(leftBrow);

  const rightBrow = new THREE.Mesh(browGeo, blackLeather);
  rightBrow.rotation.z = Math.PI / 2 + 0.12;
  rightBrow.rotation.y = 0.2;
  rightBrow.position.set(0.21, 0.77, 0.48);
  headPivot.add(rightBrow);

  // Friendly smiling 3D mouth with bright glossy red tongue
  const mouthPivot = new THREE.Group();
  mouthPivot.position.set(0, 0.225, 0.515);
  mouthPivot.rotation.x = 0.22;
  headPivot.add(mouthPivot);

  const smileShape = new THREE.Shape();
  smileShape.moveTo(-0.145, 0.035);
  smileShape.quadraticCurveTo(0, -0.015, 0.145, 0.035);
  smileShape.quadraticCurveTo(0.11, -0.115, 0, -0.115);
  smileShape.quadraticCurveTo(-0.11, -0.115, -0.145, 0.035);
  const mouthGeo = track(
    new THREE.ExtrudeGeometry(smileShape, {
      depth: 0.04,
      bevelEnabled: true,
      bevelSize: 0.008,
      bevelThickness: 0.008,
      bevelSegments: 3,
    })
  );
  const mouthMesh = new THREE.Mesh(mouthGeo, mouthCavityMat);
  mouthMesh.position.z = -0.02;
  mouthPivot.add(mouthMesh);

  const tongueMesh = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.068, 16, 12)),
    tongueMat
  );
  tongueMesh.scale.set(1.25, 0.55, 0.5);
  tongueMesh.position.set(0, -0.072, 0.026);
  mouthPivot.add(tongueMesh);

  // --- ICONIC MATTE BLACK SNAPBACK CAP ---
  const capGroup = new THREE.Group();
  capGroup.position.set(0, 0.73, -0.01);
  capGroup.rotation.x = -0.1;
  headPivot.add(capGroup);

  const capDome = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.585, 38, 22, 0, Math.PI * 2, 0, Math.PI * 0.56)),
    capCotton
  );
  capDome.scale.set(1.03, 0.88, 1.0);
  capDome.castShadow = true;
  capGroup.add(capDome);

  const capBtn = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.05, 14, 10)),
    accentTrimMat
  );
  capBtn.scale.set(1.2, 0.55, 1.2);
  capBtn.position.set(0, 0.515, -0.02);
  capGroup.add(capBtn);

  const capLogoMesh = new THREE.Mesh(
    track(makeCurvedBannerGeo(0.604, 1.18, 0.28, 24, 3)),
    capLogoMat
  );
  capLogoMesh.scale.set(1.0, 1.0, 0.99);
  capLogoMesh.position.set(0, 0.24, 0.012);
  capLogoMesh.rotation.x = -0.34;
  capGroup.add(capLogoMesh);

  const brimShape = new THREE.Shape();
  brimShape.moveTo(-0.46, 0);
  brimShape.quadraticCurveTo(0, -0.12, 0.46, 0);
  brimShape.quadraticCurveTo(0.42, 0.45, 0, 0.53);
  brimShape.quadraticCurveTo(-0.42, 0.45, -0.46, 0);
  const brimGeo = track(
    new THREE.ExtrudeGeometry(brimShape, {
      depth: 0.036,
      bevelEnabled: true,
      bevelThickness: 0.017,
      bevelSize: 0.015,
      bevelSegments: 4,
      curveSegments: 24,
    })
  );
  brimGeo.rotateX(Math.PI / 2);
  const bPos = brimGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < bPos.count; i++) {
    const x = bPos.getX(i);
    const z = bPos.getZ(i);
    bPos.setY(i, bPos.getY(i) - x * x * 0.58 - z * 0.08);
  }
  brimGeo.computeVertexNormals();
  const brimTop = new THREE.Mesh(brimGeo, capCotton);
  brimTop.position.set(0, 0.09, 0.43);
  brimTop.rotation.x = 0.06;
  brimTop.castShadow = true;
  capGroup.add(brimTop);

  const brimUnder = new THREE.Mesh(brimGeo, accentTrimMat);
  brimUnder.scale.set(1.016, 0.85, 1.016);
  brimUnder.position.set(0, 0.067, 0.432);
  brimUnder.rotation.x = 0.06;
  capGroup.add(brimUnder);

  // Orange snapback strap with raised adjustment dots on back
  const snapStrap = new THREE.Mesh(
    track(new THREE.CapsuleGeometry(0.032, 0.25, 8, 12)),
    accentTrimMat
  );
  snapStrap.rotation.z = Math.PI / 2;
  snapStrap.scale.set(1, 1, 0.6);
  snapStrap.position.set(0, 0.02, -0.578);
  capGroup.add(snapStrap);

  for (let i = -2; i <= 2; i++) {
    const dot = new THREE.Mesh(
      track(new THREE.SphereGeometry(0.011, 8, 8)),
      blackLeather
    );
    dot.position.set(i * 0.048, 0.02, -0.598);
    capGroup.add(dot);
  }

  // Floating amber idea orb above cap (shown during 'thinking' mood)
  const ideaOrb = new THREE.Group();
  ideaOrb.position.set(0.46, 1.32, 0.1);
  ideaOrb.visible = false;
  const ideaCore = new THREE.Mesh(
    track(new THREE.SphereGeometry(0.095, 16, 12)),
    track(
      new THREE.MeshStandardMaterial({
        color: 0xfde047,
        emissive: 0xf59e0b,
        emissiveIntensity: 2.2,
        roughness: 0.15,
      })
    )
  );
  ideaOrb.add(ideaCore);
  const ideaRing = new THREE.Mesh(
    track(new THREE.TorusGeometry(0.145, 0.014, 8, 20)),
    track(
      new THREE.MeshStandardMaterial({
        color: 0xfcd34d,
        emissive: 0xf59e0b,
        emissiveIntensity: 1.6,
        roughness: 0.2,
      })
    )
  );
  ideaOrb.add(ideaRing);
  const ideaGlowMat = track(
    new THREE.SpriteMaterial({
      map: textures.softGlow,
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  const ideaGlow = new THREE.Sprite(ideaGlowMat);
  ideaGlow.scale.set(0.46, 0.46, 1);
  ideaOrb.add(ideaGlow);
  headPivot.add(ideaOrb);

  // --- CIRCULAR HEADPHONES WITH DOUBLE NEON RINGS & SOFT BLOOM HALOS ---
  const createEarPod = (side: 1 | -1) => {
    const pod = new THREE.Group();
    pod.position.set(side * 0.575, 0.5, 0);
    pod.rotation.z = (side * -Math.PI) / 2;

    const cushion = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.195, 0.062, 16, 30)),
      blackLeather
    );
    cushion.rotation.x = Math.PI / 2;
    pod.add(cushion);

    const shell = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.22, 0.255, 0.145, 30)),
      whitePorcelain
    );
    shell.position.y = 0.068;
    shell.castShadow = true;
    pod.add(shell);

    const orangeRing = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.238, 0.019, 12, 30)),
      accentTrimMat
    );
    orangeRing.rotation.x = Math.PI / 2;
    orangeRing.position.y = 0.05;
    pod.add(orangeRing);

    const centerCap = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.16, 0.16, 0.02, 24)),
      darkJointMat
    );
    centerCap.position.y = 0.14;
    pod.add(centerCap);

    const outerNeon = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.168, 0.024, 14, 32)),
      neonRingMat
    );
    outerNeon.rotation.x = Math.PI / 2;
    outerNeon.position.y = 0.15;
    pod.add(outerNeon);

    const innerNeon = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.088, 0.019, 12, 24)),
      neonMat
    );
    innerNeon.rotation.x = Math.PI / 2;
    innerNeon.position.y = 0.154;
    pod.add(innerNeon);

    // Soft additive bloom halo floating outside earcup
    const earHalo = new THREE.Sprite(glowSpriteMat);
    earHalo.scale.set(0.62, 0.62, 1);
    earHalo.position.y = 0.18;
    pod.add(earHalo);
    haloSprites.push(earHalo);
    earHalos.push(earHalo);

    headPivot.add(pod);
  };
  createEarPod(-1);
  createEarPod(1);

  // --- Chest Prop 1: Sleek 3D Illuminated Papo Tablet ('tablet' pose) ---
  const tabletGroup = new THREE.Group();
  tabletGroup.position.set(0, 1.12, 0.5);
  tabletGroup.rotation.x = -0.22;
  const tabletScreenTex = track(createTabletScreenTexture());
  const tabletFrameMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x0f172a,
      roughness: 0.25,
      metalness: 0.72,
      clearcoat: 0.9,
    })
  );
  const tabletBody = new THREE.Mesh(
    track(new THREE.BoxGeometry(0.56, 0.39, 0.036)),
    tabletFrameMat
  );
  tabletGroup.add(tabletBody);
  const tabletScreen = new THREE.Mesh(
    track(new THREE.PlaneGeometry(0.49, 0.33)),
    track(
      new THREE.MeshBasicMaterial({
        map: tabletScreenTex,
      })
    )
  );
  tabletScreen.position.z = 0.02;
  tabletGroup.add(tabletScreen);
  // Rear glowing edge for 360° polish
  const tabletBackGlow = new THREE.Mesh(
    track(new THREE.CircleGeometry(0.06, 18)),
    accentTrimMat
  );
  tabletBackGlow.rotation.y = Math.PI;
  tabletBackGlow.position.z = -0.02;
  tabletGroup.add(tabletBackGlow);
  tabletGroup.visible = false;
  tabletGroup.scale.setScalar(0.001);
  bodyPivot.add(tabletGroup);

  // --- Chest Prop 2: Glossy Beveled Coral-Red Heart ('hug_heart' pose) ---
  const heartGroup = new THREE.Group();
  heartGroup.position.set(0, 1.12, 0.44);
  const hShape = new THREE.Shape();
  hShape.moveTo(0, -0.17);
  hShape.bezierCurveTo(-0.08, -0.1, -0.26, 0.02, -0.24, 0.14);
  hShape.bezierCurveTo(-0.22, 0.25, -0.07, 0.27, 0, 0.16);
  hShape.bezierCurveTo(0.07, 0.27, 0.22, 0.25, 0.24, 0.14);
  hShape.bezierCurveTo(0.26, 0.02, 0.08, -0.1, 0, -0.17);
  const heartGeo = track(
    new THREE.ExtrudeGeometry(hShape, {
      depth: 0.11,
      bevelEnabled: true,
      bevelThickness: 0.048,
      bevelSize: 0.036,
      bevelSegments: 5,
      curveSegments: 22,
    })
  );
  heartGeo.center();
  const heartMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xf43f5e,
      emissive: 0xbe123c,
      emissiveIntensity: 0.48,
      roughness: 0.14,
      metalness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    })
  );
  const heartMesh = new THREE.Mesh(heartGeo, heartMat);
  heartGroup.add(heartMesh);
  const heartHalo = new THREE.Sprite(
    track(
      new THREE.SpriteMaterial({
        map: textures.softGlow,
        color: 0xfb7185,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    )
  );
  heartHalo.scale.set(0.82, 0.82, 1);
  heartHalo.position.z = 0.05;
  heartGroup.add(heartHalo);
  heartGroup.visible = false;
  heartGroup.scale.setScalar(0.001);
  bodyPivot.add(heartGroup);

  return {
    root,
    bodyPivot,
    headPivot,
    leftEye: leftEyeObj.eyeGroup,
    rightEye: rightEyeObj.eyeGroup,
    leftPupil: leftEyeObj.pupilGroup,
    rightPupil: rightEyeObj.pupilGroup,
    leftHappyArc: leftEyeObj.happyArc,
    rightHappyArc: rightEyeObj.happyArc,
    leftSleepArc: leftEyeObj.sleepArc,
    rightSleepArc: rightEyeObj.sleepArc,
    leftAlertArc: leftEyeObj.alertArc,
    rightAlertArc: rightEyeObj.alertArc,
    leftBrow,
    rightBrow,
    mouthPivot,
    tongueMesh,
    ideaOrb,
    leftArmPivot: leftArm.armPivot,
    rightArmPivot: rightArm.armPivot,
    leftForearmPivot: leftArm.forearmPivot,
    rightForearmPivot: rightArm.forearmPivot,
    leftHand: leftArm.handRig,
    rightHand: rightArm.handRig,
    leftLegPivot,
    rightLegPivot,
    leftKneePivot,
    rightKneePivot,
    capeBackGeo,
    capeFrontGeo,
    capeBasePositions,
    glowRingMesh,
    glowRingMat,
    haloSprites,
    earHalos,
    neonMat,
    neonRingMat,
    accentTrimMat,
    sparklePoints,
    sparkleMat,
    sparkleBase,
    speedLinesGroup,
    speedLineMat,
    tabletGroup,
    heartGroup,
    serviceProps,
    textures,
    dispose() {
      serviceProps.dispose();
      disposables.forEach((d) => d.dispose());
      textures.dispose();
    },
  };
}

const _targetColor = new THREE.Color();
const _targetTrimColor = new THREE.Color();

export function updatePapoRobot(
  rig: PapoRobotRig,
  state: RobotAnimState,
  elapsed: number,
  dt: number
): void {
  const safeDt = Math.min(0.05, Math.max(0.001, dt));
  const damp = THREE.MathUtils.damp;
  const rm = state.reducedMotion;
  const activeMood: HeroMood = state.isSpeaking ? 'talking' : state.mood;
  const colors = ROLE_COLORS[state.role] || ROLE_COLORS.mteja;

  // Mood-aware neon glow color (green=success, red=failed, amber=thinking, indigo=sleep, else role)
  let moodHex = colors.neon;
  if (activeMood === 'payment_success' || activeMood === 'celebration' || state.heroPose === 'thumbs_up') {
    moodHex = 0x10b981;
  } else if (activeMood === 'payment_failed') {
    moodHex = 0xef4444;
  } else if (activeMood === 'thinking' || state.heroPose === 'think') {
    moodHex = 0xf59e0b;
  } else if (state.heroPose === 'hug_heart') {
    moodHex = 0xf43f5e;
  } else if (activeMood === 'sleeping') {
    moodHex = 0x6366f1;
  }

  _targetColor.setHex(moodHex);
  _targetTrimColor.setHex(colors.trim);
  rig.neonMat.color.lerp(_targetColor, safeDt * 6);
  rig.neonMat.emissive.lerp(_targetColor, safeDt * 6);
  rig.neonRingMat.emissive.lerp(_targetColor, safeDt * 6);
  rig.glowRingMat.color.lerp(_targetColor, safeDt * 6);
  rig.sparkleMat.color.lerp(_targetColor, safeDt * 6);
  rig.accentTrimMat.color.lerp(_targetTrimColor, safeDt * 4);
  if (rig.haloSprites[0]) {
    rig.haloSprites[0].material.color.lerp(_targetColor, safeDt * 6);
  }

  const hasRightProp = hasServiceProp(activeMood);

  // Calm poses (no running/sprint!)
  const isThinkMode =
    !state.isDragging &&
    !state.isHeld &&
    activeMood !== 'sleeping' &&
    activeMood !== 'payment_failed' &&
    (state.heroPose === 'think' || activeMood === 'thinking');

  const isTabletMode =
    !state.isDragging &&
    !state.isHeld &&
    activeMood !== 'sleeping' &&
    activeMood !== 'payment_failed' &&
    state.heroPose === 'tablet';

  const isThumbsUpMode =
    !state.isDragging &&
    !state.isHeld &&
    activeMood !== 'sleeping' &&
    activeMood !== 'payment_failed' &&
    state.heroPose === 'thumbs_up';

  const isHugHeartMode =
    !state.isDragging &&
    !state.isHeld &&
    activeMood !== 'sleeping' &&
    activeMood !== 'payment_failed' &&
    state.heroPose === 'hug_heart';

  const isSitLedgeMode =
    !state.isDragging &&
    !state.isHeld &&
    !state.isJumping &&
    activeMood !== 'sleeping' &&
    activeMood !== 'payment_failed' &&
    state.heroPose === 'sit_ledge';

  const isPeaceSitMode =
    !isThinkMode &&
    !isTabletMode &&
    !isThumbsUpMode &&
    !isHugHeartMode &&
    !isSitLedgeMode &&
    !state.isDragging &&
    !state.isHeld &&
    !state.isJumping &&
    activeMood !== 'sleeping' &&
    activeMood !== 'payment_failed' &&
    (state.heroPose === 'peace_sit' || (state.isSitting && !state.heroPose));

  const isWaveMode =
    !isThinkMode &&
    !isTabletMode &&
    !isThumbsUpMode &&
    !isHugHeartMode &&
    !state.isDragging &&
    activeMood !== 'sleeping' &&
    activeMood !== 'payment_failed' &&
    (state.isWaving || state.heroPose === 'wave' || activeMood === 'welcome');

  const isArmsCrossedMode =
    !isThinkMode &&
    !isTabletMode &&
    !isThumbsUpMode &&
    !isHugHeartMode &&
    !isSitLedgeMode &&
    !isPeaceSitMode &&
    !isWaveMode &&
    !state.isDragging &&
    !hasRightProp &&
    (state.heroPose === 'crossed' || (activeMood === 'idle' && !state.isSitting));

  const isAnySeated = isPeaceSitMode || isSitLedgeMode || (state.isSitting && activeMood === 'sleeping');

  // --- Root / Body position, bounce, squash & turn ---
  let targetY = 0;
  let targetRotX = 0;
  let targetRotY = state.spinOffsetY;
  let targetRotZ = 0;
  let targetScaleX = 1;
  let targetScaleY = 1;

  if (state.isDragging) {
    targetY = rm ? 0.08 : 0.12 + Math.sin(elapsed * 8) * 0.04;
    targetRotZ = 0.14;
    targetRotX = -0.18;
    targetScaleX = 0.96;
    targetScaleY = 1.05;
  } else if (state.isHeld) {
    targetY = 0.09;
    targetScaleX = 1.05;
    targetScaleY = 1.05;
    targetRotY += Math.sin(elapsed * 3.5) * 0.25;
  } else if (state.isJumping && !rm) {
    const j = Math.sin(elapsed * 9);
    targetY = 0.28 + Math.abs(j) * 0.18;
    targetScaleX = 0.93;
    targetScaleY = 1.09;
    targetRotY += Math.sin(elapsed * 6) * 0.18;
  } else if (state.justLanded && !rm) {
    targetY = -0.02;
    targetScaleX = 1.1;
    targetScaleY = 0.9;
  } else if (isAnySeated) {
    // Cozy sit perched right on top of the bottom menu bar
    targetY = isSitLedgeMode ? -0.32 : activeMood === 'sleeping' ? -0.32 : -0.34;
    targetRotX = activeMood === 'sleeping' ? 0.12 : 0.02;
    targetRotY += Math.sin(elapsed * 1.4) * 0.06;
  } else if (!rm) {
    switch (activeMood) {
      case 'celebration':
      case 'payment_success':
        targetY = Math.abs(Math.sin(elapsed * 6.5)) * 0.18;
        targetRotY += Math.sin(elapsed * 3.2) * 0.35;
        targetRotZ = Math.sin(elapsed * 6.5) * 0.08;
        break;
      case 'welcome':
        targetY = Math.sin(elapsed * 3.2) * 0.045;
        targetRotY += Math.sin(elapsed * 2.2) * 0.14;
        break;
      case 'goodbye':
        targetRotY += Math.PI + Math.sin(elapsed * 2.4) * 0.18;
        targetY = Math.sin(elapsed * 2.6) * 0.035;
        break;
      case 'thinking':
        targetRotY += -0.18;
        targetRotZ = -0.05;
        targetY = Math.sin(elapsed * 2.0) * 0.025;
        break;
      case 'talking':
        targetY = Math.abs(Math.sin(elapsed * 5.2)) * 0.045;
        targetRotY += Math.sin(elapsed * 2.6) * 0.12;
        break;
      case 'sleeping':
        targetY = Math.sin(elapsed * 1.4) * 0.015;
        targetRotZ = -0.06;
        targetScaleY = 0.98 + Math.sin(elapsed * 1.4) * 0.015;
        break;
      default:
        targetY = Math.sin(elapsed * 2.3) * 0.038;
        targetRotY += Math.sin(elapsed * 0.85) * 0.08;
        targetScaleY = 1 + Math.sin(elapsed * 2.3) * 0.014;
        break;
    }
  }

  rig.bodyPivot.position.y = damp(rig.bodyPivot.position.y, targetY, 9, safeDt);
  rig.bodyPivot.rotation.x = damp(rig.bodyPivot.rotation.x, targetRotX, 8, safeDt);
  rig.bodyPivot.rotation.y = damp(rig.bodyPivot.rotation.y, targetRotY, 6.5, safeDt);
  rig.bodyPivot.rotation.z = damp(rig.bodyPivot.rotation.z, targetRotZ, 8, safeDt);
  rig.bodyPivot.scale.x = damp(rig.bodyPivot.scale.x, targetScaleX, 10, safeDt);
  rig.bodyPivot.scale.y = damp(rig.bodyPivot.scale.y, targetScaleY, 10, safeDt);

  const ringPulse = rm
    ? 1
    : state.justLanded
    ? 1.24
    : activeMood === 'payment_failed'
    ? 0.96 + Math.abs(Math.sin(elapsed * 8)) * 0.14
    : 0.95 + Math.sin(elapsed * 2.4) * 0.06;
  rig.glowRingMesh.scale.setScalar(ringPulse * (state.isDragging ? 0.72 : 1));
  rig.glowRingMat.opacity = damp(
    rig.glowRingMat.opacity,
    state.isDragging ? 0.44 : state.isNightMode ? 1.0 : 0.9,
    6,
    safeDt
  );

  // --- Sparkle burst particles during energetic states, heart hug, thumbs-up & landing ---
  const showSparkles =
    !rm &&
    (state.isDragging ||
      state.isJumping ||
      state.justLanded ||
      isHugHeartMode ||
      isThumbsUpMode ||
      activeMood === 'celebration' ||
      activeMood === 'payment_success');
  rig.sparkleMat.opacity = damp(rig.sparkleMat.opacity, showSparkles ? 0.92 : 0, 8, safeDt);
  if (showSparkles) {
    const sPos = rig.sparklePoints.geometry.attributes.position as THREE.BufferAttribute;
    const base = rig.sparkleBase;
    for (let i = 0; i < sPos.count; i++) {
      const ix = i * 3;
      const phase = (elapsed * 1.45 + i * 0.21) % 1;
      const y = state.justLanded ? 0.08 + phase * 0.42 : base[ix + 1] + phase * 1.45;
      const spread = state.justLanded ? 1.15 + phase * 0.55 : 1 + phase * 0.42;
      sPos.setXYZ(i, base[ix] * spread, y, base[ix + 2] * spread);
    }
    sPos.needsUpdate = true;
  }

  // --- Floating thinking idea orb ---
  rig.ideaOrb.visible = isThinkMode;
  if (rig.ideaOrb.visible) {
    rig.ideaOrb.position.y = 1.32 + (rm ? 0 : Math.sin(elapsed * 4.5) * 0.08);
    rig.ideaOrb.rotation.y = elapsed * 2.4;
  }

  // --- Head 3D pointer-tracking, tilt & pose expression ---
  const headTargetY =
    activeMood === 'payment_failed' && !rm
      ? Math.sin(elapsed * 12) * 0.14
      : THREE.MathUtils.clamp(state.eyeX * 0.42, -0.45, 0.45);
  const headTargetX =
    activeMood === 'sleeping'
      ? 0.24
      : isTabletMode
      ? 0.18
      : isThinkMode
      ? -0.1
      : activeMood === 'payment_failed'
      ? 0.12
      : THREE.MathUtils.clamp(-state.eyeY * 0.26, -0.25, 0.25);
  const headTargetZ =
    isThinkMode
      ? -0.16
      : isHugHeartMode && !rm
      ? Math.sin(elapsed * 2.6) * 0.09
      : activeMood === 'talking' && !rm
      ? Math.sin(elapsed * 4.5) * 0.065
      : !rm
      ? Math.sin(elapsed * 1.3) * 0.03
      : 0;
  rig.headPivot.rotation.y = damp(rig.headPivot.rotation.y, headTargetY, 9, safeDt);
  rig.headPivot.rotation.x = damp(rig.headPivot.rotation.x, headTargetX, 9, safeDt);
  rig.headPivot.rotation.z = damp(rig.headPivot.rotation.z, headTargetZ, 8, safeDt);

  // Speed streaks disabled per user request ("toa asikimbie")
  rig.speedLineMat.opacity = 0;
  rig.speedLinesGroup.visible = false;

  // Smoothly scale chest props (tablet & heart) in/out
  const tabletScale = damp(rig.tabletGroup.scale.x, isTabletMode ? 1 : 0.001, 12, safeDt);
  rig.tabletGroup.scale.setScalar(tabletScale);
  rig.tabletGroup.visible = tabletScale > 0.03;

  const heartBeat = rm ? 1 : 1 + Math.abs(Math.sin(elapsed * 4.2)) * 0.1;
  const heartTarget = isHugHeartMode ? heartBeat : 0.001;
  const heartScale = damp(rig.heartGroup.scale.x, heartTarget, 12, safeDt);
  rig.heartGroup.scale.setScalar(heartScale);
  rig.heartGroup.visible = heartScale > 0.03;

  // --- Expression swap: open glowing eyes / happy arcs / sleepy lids / alert warning ---
  const isHappyEyes =
    state.isHeld ||
    isPeaceSitMode ||
    isHugHeartMode ||
    isThumbsUpMode ||
    activeMood === 'payment_success' ||
    activeMood === 'celebration' ||
    activeMood === 'papo_ticket';
  const isSleepingEyes = activeMood === 'sleeping';
  const isAlertEyes = activeMood === 'payment_failed';

  rig.leftEye.visible = !isHappyEyes && !isSleepingEyes && !isAlertEyes;
  rig.rightEye.visible = !isHappyEyes && !isSleepingEyes && !isAlertEyes;
  rig.leftHappyArc.visible = isHappyEyes;
  rig.rightHappyArc.visible = isHappyEyes;
  rig.leftSleepArc.visible = isSleepingEyes;
  rig.rightSleepArc.visible = isSleepingEyes;
  rig.leftAlertArc.visible = isAlertEyes;
  rig.rightAlertArc.visible = isAlertEyes;

  if (rig.leftEye.visible) {
    const blinkCycle = elapsed % 4.1;
    const isBlinking = !rm && blinkCycle > 3.92 && blinkCycle < 4.06;
    const eyeScaleY = isBlinking
      ? 0.08
      : activeMood === 'thinking'
      ? 0.86
      : state.isDragging
      ? 1.14
      : 1.0;
    rig.leftEye.scale.y = damp(rig.leftEye.scale.y, eyeScaleY, 22, safeDt);
    rig.rightEye.scale.y = damp(rig.rightEye.scale.y, eyeScaleY, 22, safeDt);

    const px =
      activeMood === 'thinking'
        ? -0.025
        : THREE.MathUtils.clamp(state.eyeX * 0.038, -0.04, 0.04);
    const py =
      activeMood === 'thinking'
        ? 0.026
        : THREE.MathUtils.clamp(-state.eyeY * 0.028, -0.032, 0.032);
    rig.leftPupil.position.x = damp(rig.leftPupil.position.x, px, 14, safeDt);
    rig.leftPupil.position.y = damp(rig.leftPupil.position.y, py, 14, safeDt);
    rig.rightPupil.position.x = damp(rig.rightPupil.position.x, px, 14, safeDt);
    rig.rightPupil.position.y = damp(rig.rightPupil.position.y, py, 14, safeDt);
  }

  const browTilt =
    activeMood === 'payment_failed' ? 0.36 : activeMood === 'thinking' ? 0.22 : -0.14;
  rig.leftBrow.rotation.z = damp(rig.leftBrow.rotation.z, Math.PI / 2 + browTilt, 10, safeDt);
  rig.rightBrow.rotation.z = damp(rig.rightBrow.rotation.z, Math.PI / 2 - browTilt, 10, safeDt);

  // --- Dual-harmonic lip-sync mouth & headphone audio pulse ---
  const speechSyllable =
    activeMood === 'talking' && !rm
      ? Math.abs(Math.sin(elapsed * 14.2) * 0.62 + Math.sin(elapsed * 23.1) * 0.38)
      : 0;
  const talkOpenY =
    activeMood === 'talking' && !rm
      ? 0.42 + speechSyllable * 1.05
      : activeMood === 'celebration' || activeMood === 'payment_success' || state.isDragging
      ? 1.18
      : activeMood === 'sleeping'
      ? 0.24
      : activeMood === 'thinking'
      ? 0.42
      : activeMood === 'payment_failed'
      ? 0.4
      : 0.94;
  const talkOpenX =
    activeMood === 'talking' && !rm
      ? 0.9 + (1 - speechSyllable) * 0.22
      : activeMood === 'thinking'
      ? 0.72
      : 1.0;
  rig.mouthPivot.scale.y = damp(rig.mouthPivot.scale.y, talkOpenY, 20, safeDt);
  rig.mouthPivot.scale.x = damp(rig.mouthPivot.scale.x, talkOpenX, 16, safeDt);
  rig.mouthPivot.rotation.z = activeMood === 'payment_failed' ? Math.PI : 0;
  rig.tongueMesh.visible =
    activeMood !== 'payment_failed' && activeMood !== 'sleeping' && activeMood !== 'thinking';

  // --- Neon pulse + headphone earcup audio-reactive halos ---
  const nightBoost = state.isNightMode ? 0.35 : 0;
  const neonPulse = rm
    ? 2.25 + nightBoost
    : activeMood === 'talking'
    ? 2.2 + speechSyllable * 1.4 + nightBoost
    : activeMood === 'payment_failed'
    ? 1.9 + Math.abs(Math.sin(elapsed * 8)) * 1.2 + nightBoost
    : 2.15 + Math.sin(elapsed * 2.6) * 0.38 + nightBoost;
  rig.neonMat.emissiveIntensity = neonPulse;
  rig.neonRingMat.emissiveIntensity = neonPulse * 1.16;

  const earHaloScale =
    activeMood === 'talking' && !rm
      ? 0.56 + speechSyllable * 0.34
      : state.isNightMode
      ? 0.68
      : 0.62;
  rig.earHalos.forEach((halo) => {
    const next = damp(halo.scale.x, earHaloScale, 16, safeDt);
    halo.scale.set(next, next, 1);
  });

  // --- Articulated Arms, Crossed-Arms Hero Stance & Hand Gestures ---
  let lArmZ = -0.52;
  let lArmX = 0.08;
  let lArmY = 0;
  let lForeZ = 0.86;
  let lForeX = 0;
  let lForeY = 0;
  let rArmZ = 0.52;
  let rArmX = 0.08;
  let rArmY = 0;
  let rForeZ = -0.86;
  let rForeX = 0;
  let rForeY = 0;

  let leftGesture: HandGesture = 'fist';
  let rightGesture: HandGesture = 'fist';

  if (state.isDragging) {
    lArmZ = -1.25;
    lForeZ = 0.25;
    rArmZ = 1.25;
    rForeZ = -0.25;
    leftGesture = 'open';
    rightGesture = 'open';
  } else if (isHugHeartMode) {
    // Loving two-arm hug wrapped around the glowing beveled 3D heart!
    const squeeze = rm ? 0 : Math.sin(elapsed * 4.2) * 0.06;
    lArmZ = -0.28;
    lArmX = -0.82;
    lForeZ = 1.15 - squeeze;
    lForeX = -0.22;
    rArmZ = 0.28;
    rArmX = -0.82;
    rForeZ = -1.15 + squeeze;
    rForeX = -0.22;
    leftGesture = 'open';
    rightGesture = 'open';
  } else if (isTabletMode) {
    // Holding illuminated 3D Papo Hapo tablet with both hands in front of chest!
    lArmZ = -0.35;
    lArmX = -0.68;
    lForeZ = 0.72;
    lForeX = -0.28;
    rArmZ = 0.35;
    rArmX = -0.68;
    rForeZ = -0.72;
    rForeX = -0.28;
    leftGesture = 'fist';
    rightGesture = 'fist';
  } else if (isThumbsUpMode) {
    // Crisp white-gloved 👍 Thumbs-Up / Like pose!
    rArmZ = 0.62;
    rArmX = -0.58;
    rForeZ = -2.05;
    rForeX = -0.22;
    lArmZ = -0.46;
    lArmX = 0.08;
    lForeZ = 1.15;
    lForeX = -0.18;
    rightGesture = 'like';
    leftGesture = 'fist';
  } else if (isThinkMode) {
    // Thoughtful chin-rest pose with supporting left arm + glowing idea orb!
    rArmZ = 0.32;
    rArmX = -0.86;
    rForeZ = -1.52;
    rForeX = -0.54;
    lArmZ = -0.22;
    lArmX = -0.58;
    lForeZ = 1.38;
    lForeX = -0.18;
    leftGesture = 'fist';
    rightGesture = 'open';
  } else if (isWaveMode) {
    // Open-palm high friendly wave + left hand resting casually on hip
    rArmZ = 2.24 + (rm ? 0 : Math.sin(elapsed * 10.5) * 0.26);
    rArmX = -0.24;
    rForeZ = -0.24 + (rm ? 0 : Math.sin(elapsed * 10.5) * 0.24);
    lArmZ = -0.48;
    lArmX = 0.08;
    lForeZ = 1.18;
    lForeX = -0.18;
    rightGesture = 'open';
    leftGesture = 'fist';
  } else if (isPeaceSitMode) {
    // Cross-legged happy sit with double peace signs pointing up beside cheeks
    const bob = rm ? 0 : Math.sin(elapsed * 3.4) * 0.08;
    lArmZ = -0.78 + bob;
    lArmX = -0.52;
    lForeZ = -2.28;
    lForeX = -0.18;
    rArmZ = 0.78 - bob;
    rArmX = -0.52;
    rForeZ = 2.28;
    rForeX = -0.18;
    leftGesture = 'peace';
    rightGesture = 'peace';
  } else if (isSitLedgeMode) {
    // Cozy relaxed sit resting hands calmly beside thighs
    lArmZ = -0.36;
    lArmX = 0.08;
    lForeZ = 0.42;
    rArmZ = 0.36;
    rArmX = 0.08;
    rForeZ = -0.42;
    leftGesture = 'open';
    rightGesture = 'open';
  } else if (activeMood === 'celebration' || activeMood === 'payment_success') {
    const cheer = rm ? 0 : Math.sin(elapsed * 7) * 0.18;
    lArmZ = -2.28 - cheer;
    lForeZ = 0.22;
    rArmZ = 2.28 + cheer;
    rForeZ = -0.22;
    leftGesture = 'peace';
    rightGesture = 'peace';
  } else if (hasRightProp) {
    // Raise right hand proudly forward to present the 3D service prop
    rArmZ = 0.92;
    rArmX = -0.68;
    rForeZ = -0.35;
    lArmZ = -0.45;
    lForeZ = 1.05;
    leftGesture = 'fist';
    rightGesture = 'open';
  } else if (isArmsCrossedMode) {
    // Crisp confident arms folded horizontally right across the chest
    lArmZ = -0.18;
    lArmX = -0.78;
    lArmY = -0.18;
    lForeZ = 1.48;
    lForeX = -0.18;
    lForeY = 0.34;
    rArmZ = 0.18;
    rArmX = -0.88;
    rArmY = 0.18;
    rForeZ = -1.48;
    rForeX = -0.06;
    rForeY = -0.34;
    leftGesture = 'fist';
    rightGesture = 'fist';
  } else if (activeMood === 'talking' && !rm) {
    lArmZ = -0.66 + Math.sin(elapsed * 4.4) * 0.16;
    rArmZ = 0.8 + Math.cos(elapsed * 5.2) * 0.28;
    rArmX = -0.26;
    rForeZ = -0.52 + Math.sin(elapsed * 5.2) * 0.26;
    leftGesture = 'open';
    rightGesture = 'open';
  }

  setHandGesture(rig.leftHand, leftGesture);
  setHandGesture(rig.rightHand, rightGesture);

  rig.leftArmPivot.rotation.z = damp(rig.leftArmPivot.rotation.z, lArmZ, 9, safeDt);
  rig.leftArmPivot.rotation.x = damp(rig.leftArmPivot.rotation.x, lArmX, 9, safeDt);
  rig.leftArmPivot.rotation.y = damp(rig.leftArmPivot.rotation.y, lArmY, 9, safeDt);
  rig.leftForearmPivot.rotation.z = damp(rig.leftForearmPivot.rotation.z, lForeZ, 9, safeDt);
  rig.leftForearmPivot.rotation.x = damp(rig.leftForearmPivot.rotation.x, lForeX, 9, safeDt);
  rig.leftForearmPivot.rotation.y = damp(rig.leftForearmPivot.rotation.y, lForeY, 9, safeDt);

  rig.rightArmPivot.rotation.z = damp(rig.rightArmPivot.rotation.z, rArmZ, 9, safeDt);
  rig.rightArmPivot.rotation.x = damp(rig.rightArmPivot.rotation.x, rArmX, 9, safeDt);
  rig.rightArmPivot.rotation.y = damp(rig.rightArmPivot.rotation.y, rArmY, 9, safeDt);
  rig.rightForearmPivot.rotation.z = damp(rig.rightForearmPivot.rotation.z, rForeZ, 9, safeDt);
  rig.rightForearmPivot.rotation.x = damp(rig.rightForearmPivot.rotation.x, rForeX, 9, safeDt);
  rig.rightForearmPivot.rotation.y = damp(rig.rightForearmPivot.rotation.y, rForeY, 9, safeDt);

  // Update active 3D service prop in right hand
  rig.serviceProps.setActiveMood(activeMood, elapsed, safeDt);

  // --- Articulated Legs & Knees (Relaxed Ledge Sit + Cross-Legged Sit!) ---
  let lLegX = 0;
  let rLegX = 0;
  let lLegZ = -0.05;
  let rLegZ = 0.05;
  let lKneeX = 0;
  let rKneeX = 0;
  let lKneeZ = 0;
  let rKneeZ = 0;

  if (isSitLedgeMode) {
    // True relaxed sitting on the menu bar edge with legs gently swinging forward!
    const swing = rm ? 0 : Math.sin(elapsed * 2.4) * 0.14;
    lLegX = -1.48;
    rLegX = -1.48;
    lLegZ = -0.14;
    rLegZ = 0.14;
    lKneeX = 1.38 + swing;
    rKneeX = 1.38 - swing;
  } else if (isPeaceSitMode || (state.isSitting && activeMood === 'sleeping')) {
    // Cross-legged criss-cross sit
    lLegX = -1.42;
    rLegX = -1.42;
    lLegZ = -0.52;
    rLegZ = 0.52;
    lKneeX = 0.22;
    rKneeX = 0.08;
    lKneeZ = 1.15;
    rKneeZ = -1.15;
  } else if (state.isDragging) {
    lLegX = rm ? 0.15 : 0.2 + Math.sin(elapsed * 10) * 0.14;
    rLegX = rm ? -0.1 : -0.15 - Math.sin(elapsed * 10) * 0.14;
    lKneeX = 0.25;
    rKneeX = 0.25;
  }

  rig.leftLegPivot.rotation.x = damp(rig.leftLegPivot.rotation.x, lLegX, 10, safeDt);
  rig.rightLegPivot.rotation.x = damp(rig.rightLegPivot.rotation.x, rLegX, 10, safeDt);
  rig.leftLegPivot.rotation.z = damp(rig.leftLegPivot.rotation.z, lLegZ, 10, safeDt);
  rig.rightLegPivot.rotation.z = damp(rig.rightLegPivot.rotation.z, rLegZ, 10, safeDt);

  rig.leftKneePivot.rotation.x = damp(rig.leftKneePivot.rotation.x, lKneeX, 10, safeDt);
  rig.rightKneePivot.rotation.x = damp(rig.rightKneePivot.rotation.x, rKneeX, 10, safeDt);
  rig.leftKneePivot.rotation.z = damp(rig.leftKneePivot.rotation.z, lKneeZ, 10, safeDt);
  rig.rightKneePivot.rotation.z = damp(rig.rightKneePivot.rotation.z, rKneeZ, 10, safeDt);

  // --- Enhanced Cape Fabric Wave Physics with Normal Recomputation ---
  if (!rm) {
    const bPos = rig.capeBackGeo.attributes.position as THREE.BufferAttribute;
    const fPos = rig.capeFrontGeo.attributes.position as THREE.BufferAttribute;
    const base = rig.capeBasePositions;
    const windSpeed = state.isDragging ? 8.5 : 2.8;
    const windAmp = state.isDragging ? 0.18 : 0.068;
    const billow = state.isDragging ? 0.36 : isAnySeated ? -0.05 : 0.0;

    for (let i = 0; i < bPos.count; i++) {
      const ix = i * 3;
      const bx = base[ix];
      const by = base[ix + 1];
      const bz = base[ix + 2];
      const t = THREE.MathUtils.clamp(-by / 1.08, 0, 1);
      const wave1 = Math.sin(elapsed * windSpeed - t * 4.2 + bx * 1.5) * windAmp * t * t;
      const wave2 = Math.cos(elapsed * windSpeed * 0.65 + bx * 3.4 - t * 2.1) * windAmp * 0.35 * t;
      const nz = bz - billow * t * t + wave1 + wave2;
      bPos.setXYZ(i, bx, by, nz);
      fPos.setXYZ(i, bx, by, nz + 0.024);
    }
    bPos.needsUpdate = true;
    fPos.needsUpdate = true;
    rig.capeBackGeo.computeVertexNormals();
    rig.capeFrontGeo.computeVertexNormals();
  }
}
