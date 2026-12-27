import * as THREE from 'three';

function makeCanvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

function finalizeTexture(canvas: HTMLCanvasElement, anisotropy = 4): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/** Draw the signature orange Papo Hapo pin mark onto a 2D canvas context. */
function drawPapoPin(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number) {
  ctx.save();
  ctx.translate(cx, cy);
  const r = size * 0.44;
  ctx.fillStyle = '#FF7A00';
  ctx.beginPath();
  ctx.moveTo(0, size * 0.56);
  ctx.bezierCurveTo(size * 0.48, size * 0.16, r * 1.12, -r * 0.25, r, -r * 0.45);
  ctx.arc(0, -r * 0.25, r, 0, Math.PI, true);
  ctx.bezierCurveTo(-r * 1.12, -r * 0.25, -size * 0.48, size * 0.16, 0, size * 0.56);
  ctx.closePath();
  ctx.fill();

  // Inner dark stylized "p" cut-out
  ctx.strokeStyle = '#111318';
  ctx.lineWidth = Math.max(2, size * 0.14);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0.03 * size, -r * 0.26, r * 0.42, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-r * 0.36, -r * 0.26);
  ctx.lineTo(-r * 0.36, r * 0.48);
  ctx.stroke();
  ctx.restore();
}

/** Diagonal Tanzania flag pattern (green / yellow / black / yellow / blue). */
function drawTanzaniaFlag(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.save();
  ctx.fillStyle = '#1EB53A';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#00A3DD';
  ctx.beginPath();
  ctx.moveTo(w, 0);
  ctx.lineTo(w, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fill();

  // Yellow diagonal border
  ctx.strokeStyle = '#FCD116';
  ctx.lineWidth = Math.hypot(w, h) * 0.24;
  ctx.beginPath();
  ctx.moveTo(-w * 0.12, h * 1.12);
  ctx.lineTo(w * 1.12, -h * 0.12);
  ctx.stroke();

  // Black center stripe
  ctx.strokeStyle = '#101218';
  ctx.lineWidth = Math.hypot(w, h) * 0.165;
  ctx.beginPath();
  ctx.moveTo(-w * 0.12, h * 1.12);
  ctx.lineTo(w * 1.12, -h * 0.12);
  ctx.stroke();
  ctx.restore();
}

export interface PapoRobotTextureSet {
  capLogo: THREE.CanvasTexture;
  chestLogo: THREE.CanvasTexture;
  tzFlag: THREE.CanvasTexture;
  capeBack: THREE.CanvasTexture;
  capeFront: THREE.CanvasTexture;
  shoePin: THREE.CanvasTexture;
  floorGlow: THREE.CanvasTexture;
  softGlow: THREE.CanvasTexture;
  visorSheen: THREE.CanvasTexture;
  fabricGrain: THREE.CanvasTexture;
  dispose: () => void;
}

export function createPapoRobotTextures(maxAnisotropy = 4): PapoRobotTextureSet {
  const aniso = Math.min(8, Math.max(1, maxAnisotropy));

  // 1. Cap front logo ("Papo Hapo" + orange pin on matte black cotton)
  const [capC, capCtx] = makeCanvas(512, 256);
  capCtx.clearRect(0, 0, 512, 256);
  drawPapoPin(capCtx, 138, 128, 136);
  capCtx.font = '900 84px "Space Grotesk", system-ui, -apple-system, sans-serif';
  capCtx.textBaseline = 'middle';
  capCtx.fillStyle = '#FFFFFF';
  capCtx.fillText('Papo', 222, 92);
  capCtx.fillStyle = '#FF8A00';
  capCtx.fillText('Hapo', 222, 168);
  const capLogo = finalizeTexture(capC, aniso);

  // 2. Chest logo decal (transparent background over matte black hoodie)
  const [chestC, chestCtx] = makeCanvas(512, 256);
  chestCtx.clearRect(0, 0, 512, 256);
  drawPapoPin(chestCtx, 132, 132, 148);
  chestCtx.font = '900 86px "Space Grotesk", system-ui, -apple-system, sans-serif';
  chestCtx.textBaseline = 'middle';
  chestCtx.fillStyle = '#FFFFFF';
  chestCtx.fillText('Papo', 220, 92);
  chestCtx.fillStyle = '#FF8A00';
  chestCtx.fillText('Hapo', 220, 168);
  const chestLogo = finalizeTexture(chestC, aniso);

  // 3. Tanzania Flag sleeve patch with subtle gold stitch border
  const [flagC, flagCtx] = makeCanvas(256, 176);
  drawTanzaniaFlag(flagCtx, 256, 176);
  flagCtx.strokeStyle = 'rgba(255,255,255,0.45)';
  flagCtx.lineWidth = 10;
  flagCtx.strokeRect(5, 5, 246, 166);
  const tzFlag = finalizeTexture(flagC, aniso);

  // 4. Cape BACK face: Tanzanian flag wings flanking matte black center panel with slogan
  const [capeBackC, cbCtx] = makeCanvas(512, 512);
  // Left & Right TZ flag wings
  drawTanzaniaFlag(cbCtx, 512, 512);
  // Center black cape panel matching turnaround back view
  cbCtx.fillStyle = '#111319';
  cbCtx.beginPath();
  cbCtx.moveTo(106, 0);
  cbCtx.lineTo(406, 0);
  cbCtx.lineTo(458, 512);
  cbCtx.lineTo(54, 512);
  cbCtx.closePath();
  cbCtx.fill();
  // Subtle fabric center shading
  const panelGrad = cbCtx.createLinearGradient(100, 0, 420, 0);
  panelGrad.addColorStop(0, 'rgba(255,255,255,0.06)');
  panelGrad.addColorStop(0.5, 'rgba(255,255,255,0.01)');
  panelGrad.addColorStop(1, 'rgba(0,0,0,0.22)');
  cbCtx.fillStyle = panelGrad;
  cbCtx.fillRect(54, 0, 404, 512);
  // Big orange Papo pin logo
  drawPapoPin(cbCtx, 256, 146, 146);
  // White "Papo" / Orange "Hapo"
  cbCtx.textAlign = 'center';
  cbCtx.textBaseline = 'middle';
  cbCtx.font = '900 72px "Space Grotesk", system-ui, -apple-system, sans-serif';
  cbCtx.fillStyle = '#FFFFFF';
  cbCtx.fillText('Papo', 256, 268);
  cbCtx.fillStyle = '#FF8A00';
  cbCtx.fillText('Hapo', 256, 330);
  // Slogan text
  cbCtx.font = '700 31px system-ui, -apple-system, sans-serif';
  cbCtx.fillStyle = '#F8FAFC';
  cbCtx.fillText('Huduma Zote,', 256, 402);
  cbCtx.fillText('Sehemu Moja', 256, 438);
  // Signature orange swoosh underline
  cbCtx.strokeStyle = '#FF7A00';
  cbCtx.lineWidth = 10;
  cbCtx.lineCap = 'round';
  cbCtx.beginPath();
  cbCtx.moveTo(156, 472);
  cbCtx.quadraticCurveTo(256, 456, 356, 468);
  cbCtx.stroke();
  const capeBack = finalizeTexture(capeBackC, aniso);

  // 5. Cape INNER/FRONT face: clean vibrant Tanzania flag
  const [capeFrontC, cfCtx] = makeCanvas(512, 512);
  drawTanzaniaFlag(cfCtx, 512, 512);
  // Subtle dark inner fold shadow at top
  const foldGrad = cfCtx.createLinearGradient(0, 0, 0, 260);
  foldGrad.addColorStop(0, 'rgba(0,0,0,0.42)');
  foldGrad.addColorStop(1, 'rgba(0,0,0,0)');
  cfCtx.fillStyle = foldGrad;
  cfCtx.fillRect(0, 0, 512, 260);
  const capeFront = finalizeTexture(capeFrontC, aniso);

  // 6. Sneaker side orange pin badge
  const [shoeC, shoeCtx] = makeCanvas(128, 128);
  shoeCtx.clearRect(0, 0, 128, 128);
  drawPapoPin(shoeCtx, 64, 62, 92);
  const shoePin = finalizeTexture(shoeC, aniso);

  // 7. Ground radial cyan glow ring
  const [glowC, glowCtx] = makeCanvas(256, 256);
  const rg = glowCtx.createRadialGradient(128, 128, 36, 128, 128, 126);
  rg.addColorStop(0, 'rgba(0, 200, 255, 0.28)');
  rg.addColorStop(0.58, 'rgba(0, 180, 255, 0.08)');
  rg.addColorStop(0.76, 'rgba(0, 224, 255, 0.92)');
  rg.addColorStop(0.84, 'rgba(0, 170, 255, 0.42)');
  rg.addColorStop(1, 'rgba(0, 140, 255, 0)');
  glowCtx.fillStyle = rg;
  glowCtx.fillRect(0, 0, 256, 256);
  const floorGlow = finalizeTexture(glowC, aniso);

  // 8. Soft radial neon bloom glow sprite (additive halo for eyes, headphones, belt, soles)
  const [sgC, sgCtx] = makeCanvas(128, 128);
  const sg = sgCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
  sg.addColorStop(0, 'rgba(200, 250, 255, 0.95)');
  sg.addColorStop(0.24, 'rgba(0, 210, 255, 0.65)');
  sg.addColorStop(0.55, 'rgba(0, 140, 255, 0.22)');
  sg.addColorStop(1, 'rgba(0, 100, 255, 0)');
  sgCtx.fillStyle = sg;
  sgCtx.fillRect(0, 0, 128, 128);
  const softGlow = finalizeTexture(sgC, aniso);

  // 9. Diagonal glossy studio softbox sheen overlay for black visor glass
  const [vsC, vsCtx] = makeCanvas(256, 128);
  vsCtx.clearRect(0, 0, 256, 128);
  vsCtx.save();
  vsCtx.translate(128, 64);
  vsCtx.rotate(-0.42);
  const lg1 = vsCtx.createLinearGradient(-120, -24, 120, 24);
  lg1.addColorStop(0, 'rgba(255,255,255,0)');
  lg1.addColorStop(0.45, 'rgba(220,245,255,0.22)');
  lg1.addColorStop(0.52, 'rgba(255,255,255,0.34)');
  lg1.addColorStop(0.62, 'rgba(200,240,255,0)');
  vsCtx.fillStyle = lg1;
  vsCtx.fillRect(-160, -80, 320, 160);
  vsCtx.restore();
  const visorSheen = finalizeTexture(vsC, aniso);

  // 10. Subtle cotton/fleece fabric micro-roughness texture (linear data map!)
  const [grainC, gCtx] = makeCanvas(128, 128);
  gCtx.fillStyle = '#c8c8c8';
  gCtx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 2) {
    for (let x = 0; x < 128; x += 2) {
      const v = 180 + Math.floor(((Math.sin(x * 12.7 + y * 31.3) * 43758.5453) % 1) * 48);
      gCtx.fillStyle = `rgb(${v},${v},${v})`;
      gCtx.fillRect(x, y, 2, 2);
    }
  }
  const fabricGrain = new THREE.CanvasTexture(grainC);
  fabricGrain.wrapS = THREE.RepeatWrapping;
  fabricGrain.wrapT = THREE.RepeatWrapping;
  fabricGrain.repeat.set(3, 3);
  fabricGrain.needsUpdate = true;

  return {
    capLogo,
    chestLogo,
    tzFlag,
    capeBack,
    capeFront,
    shoePin,
    floorGlow,
    softGlow,
    visorSheen,
    fabricGrain,
    dispose() {
      capLogo.dispose();
      chestLogo.dispose();
      tzFlag.dispose();
      capeBack.dispose();
      capeFront.dispose();
      shoePin.dispose();
      floorGlow.dispose();
      softGlow.dispose();
      visorSheen.dispose();
      fabricGrain.dispose();
    },
  };
}
