import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { useReducedMotion } from 'motion/react';
import {
  CheckCircle2,
  AlertCircle,
  Lightbulb,
  Sparkles,
  Car,
  Bus,
  Package,
  Utensils,
  CreditCard,
  ShoppingBag,
  ShoppingCart,
  HeartPulse,
  Scissors,
  Wrench,
  KeyRound,
  Printer,
  Ticket,
  Box,
  MapPin,
} from 'lucide-react';
import type { HeroMood } from '../lib/heroMascotEvents';
import {
  buildPapoRobot,
  updatePapoRobot,
  type HeroPoseMode,
  type RobotAnimState,
} from './robot3d/buildPapoRobot';

export type HeroMascotRole = 'mteja' | 'dereva' | 'vendor' | 'wakala';

interface PapoHeroMascotProps {
  role?: HeroMascotRole;
  mood?: HeroMood;
  size?: number;
  animate?: boolean;
  isSpeaking?: boolean;
  isDragging?: boolean;
  isHeld?: boolean;
  isWalking?: boolean;
  isSitting?: boolean;
  isNightMode?: boolean;
  justLanded?: boolean;
  isJumping?: boolean;
  isWaving?: boolean;
  heroPose?: HeroPoseMode | null;
  eyeOffset?: { x: number; y: number };
  facing?: 'left' | 'right';
  variant?: 'full' | 'peek';
  /** Allow horizontal drag-to-spin 360° preview when mounted in an inspect view. */
  interactiveSpin?: boolean;
  className?: string;
}

const FALLBACK_FRONT = '/brand/robot/papo-robot-front.png';
const FALLBACK_HEAD = '/brand/robot/papo-robot-head.png';

/** Detect software WebGL rasterizer from renderer string (never user agent). */
function detectSoftwareWebGL(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function getServiceBadge(mood: HeroMood) {
  switch (mood) {
    case 'payment_success':
      return { bg: 'bg-emerald-500 text-white border-white/80', node: <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={2.6} /> };
    case 'payment_failed':
      return { bg: 'bg-rose-500 text-white border-white/80', node: <AlertCircle className="w-3.5 h-3.5" strokeWidth={2.6} /> };
    case 'thinking':
      return { bg: 'bg-amber-400 text-slate-950 border-white/80', node: <Lightbulb className="w-3.5 h-3.5" strokeWidth={2.6} /> };
    case 'celebration':
      return { bg: 'bg-orange-500 text-white border-white/80', node: <Sparkles className="w-3.5 h-3.5" strokeWidth={2.5} /> };
    case 'papo_ride':
      return { bg: 'bg-amber-400 text-slate-950 border-white/80', node: <Car className="w-3.5 h-3.5" strokeWidth={2.5} /> };
    case 'papo_daladala':
    case 'papo_bus':
      return { bg: 'bg-sky-500 text-white border-white/80', node: <Bus className="w-3.5 h-3.5" strokeWidth={2.5} /> };
    case 'papo_send':
      return { bg: 'bg-orange-500 text-white border-white/80', node: <Package className="w-3.5 h-3.5" strokeWidth={2.5} /> };
    case 'papo_food':
      return { bg: 'bg-orange-500 text-white border-white/80', node: <Utensils className="w-3.5 h-3.5" strokeWidth={2.5} /> };
    case 'papo_pay':
      return { bg: 'bg-emerald-500 text-white border-white/80', node: <CreditCard className="w-3.5 h-3.5" strokeWidth={2.5} /> };
    case 'papo_mall':
      return { bg: 'bg-fuchsia-500 text-white border-white/80', node: <ShoppingBag className="w-3.5 h-3.5" strokeWidth={2.5} /> };
    case 'papo_mart':
      return { bg: 'bg-emerald-600 text-white border-white/80', node: <ShoppingCart className="w-3.5 h-3.5" strokeWidth={2.5} /> };
    case 'papo_med':
      return { bg: 'bg-rose-500 text-white border-white/80', node: <HeartPulse className="w-3.5 h-3.5" strokeWidth={2.5} /> };
    case 'papo_style':
      return { bg: 'bg-pink-500 text-white border-white/80', node: <Scissors className="w-3.5 h-3.5" strokeWidth={2.5} /> };
    case 'papo_fix':
      return { bg: 'bg-amber-400 text-slate-950 border-white/80', node: <Wrench className="w-3.5 h-3.5" strokeWidth={2.5} /> };
    case 'papo_stay':
    case 'papo_rent':
      return { bg: 'bg-indigo-500 text-white border-white/80', node: <KeyRound className="w-3.5 h-3.5" strokeWidth={2.5} /> };
    case 'papo_print':
      return { bg: 'bg-blue-500 text-white border-white/80', node: <Printer className="w-3.5 h-3.5" strokeWidth={2.5} /> };
    case 'papo_ticket':
      return { bg: 'bg-amber-400 text-slate-950 border-white/80', node: <Ticket className="w-3.5 h-3.5" strokeWidth={2.5} /> };
    case 'papo_3d':
      return { bg: 'bg-violet-500 text-white border-white/80', node: <Box className="w-3.5 h-3.5" strokeWidth={2.5} /> };
    case 'papo_map':
      return { bg: 'bg-rose-500 text-white border-white/80', node: <MapPin className="w-3.5 h-3.5" strokeWidth={2.5} /> };
    default:
      return null;
  }
}

export default function PapoHeroMascot({
  role = 'mteja',
  mood = 'idle',
  size = 76,
  animate = true,
  isSpeaking = false,
  isDragging = false,
  isHeld = false,
  isWalking = false,
  isSitting = false,
  isNightMode = false,
  justLanded = false,
  isJumping = false,
  isWaving = false,
  heroPose = null,
  eyeOffset,
  facing = 'right',
  variant = 'full',
  interactiveSpin = false,
  className = '',
}: PapoHeroMascotProps) {
  const prefersReducedMotion = useReducedMotion();
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  // Small repeated chat avatars (<38px peek) stay crisp 2D cutouts so WebGL context count never saturates.
  const useLive3D = variant === 'full' || size >= 38;
  const isHeadCloseUp = variant === 'peek';
  const height = isHeadCloseUp ? size : Math.round(size * 1.3);

  // Mutable animation state read inside Three.js render loop without tearing down canvas
  const stateRef = useRef<RobotAnimState>({
    role,
    mood,
    isSpeaking,
    isDragging,
    isHeld,
    isWalking,
    isSitting,
    isNightMode,
    justLanded,
    isJumping,
    isWaving,
    heroPose,
    facing,
    eyeX: 0,
    eyeY: 0,
    spinOffsetY: 0,
    reducedMotion: Boolean(prefersReducedMotion) || !animate,
  });

  const spinRef = useRef({
    extraY: 0,
    dragging: false,
    lastX: 0,
    lastJumpState: false,
  });

  // Sync latest React props into mutable ref
  useEffect(() => {
    const prevJump = spinRef.current.lastJumpState;
    if (isJumping && !prevJump && !prefersReducedMotion && animate) {
      // Fun energetic 360° flip-spin on jump so user catches the back "Huduma Zote, Sehemu Moja" cape!
      spinRef.current.extraY += Math.PI * 2;
    }
    spinRef.current.lastJumpState = isJumping;

    const ex = eyeOffset ? THREE.MathUtils.clamp(eyeOffset.x / 2.2, -1, 1) : 0;
    const ey = eyeOffset ? THREE.MathUtils.clamp(eyeOffset.y / 1.6, -1, 1) : 0;

    stateRef.current = {
      role,
      mood,
      isSpeaking,
      isDragging,
      isHeld,
      isWalking,
      isSitting,
      isNightMode,
      justLanded,
      isJumping,
      isWaving,
      heroPose,
      facing,
      eyeX: ex,
      eyeY: ey,
      spinOffsetY: spinRef.current.extraY,
      reducedMotion: Boolean(prefersReducedMotion) || !animate,
    };
  }, [
    role,
    mood,
    isSpeaking,
    isDragging,
    isHeld,
    isWalking,
    isSitting,
    isNightMode,
    justLanded,
    isJumping,
    isWaving,
    heroPose,
    facing,
    eyeOffset,
    prefersReducedMotion,
    animate,
  ]);

  // Initialize Three.js WebGL scene ONCE per mounted canvas container
  useEffect(() => {
    if (!useLive3D) return;
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    const isSoftwareGl = detectSoftwareWebGL();
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    // Slight generous canvas padding so jumping, cape waving & glowing ring never clip at edges
    const padFactor = isHeadCloseUp ? 1.0 : 1.32;
    const cw = Math.max(40, Math.round(size * padFactor));
    const ch = Math.max(40, Math.round(height * padFactor));
    renderer.setSize(cw, ch, false);
    renderer.domElement.style.width = `${cw}px`;
    renderer.domElement.style.height = `${ch}px`;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.pointerEvents = interactiveSpin ? 'auto' : 'none';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();

    // Studio PBR environment reflections via RoomEnvironment + PMREMGenerator
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmrem.dispose();

    // Framing camera: full body or crisp head close-up portrait
    const aspect = cw / ch;
    const camera = new THREE.PerspectiveCamera(isHeadCloseUp ? 34 : 33, aspect, 0.1, 30);
    if (isHeadCloseUp) {
      camera.position.set(0, 2.08, 3.35);
      camera.lookAt(0, 2.08, 0);
    } else {
      camera.position.set(0, 1.52, 6.25);
      camera.lookAt(0, 1.38, 0);
    }

    // 3-point warm/cool studio lighting rig (matches porcelain head + cyan glow aesthetic)
    const hemiLight = new THREE.HemisphereLight(0xbbe8ff, 0x1e2438, 0.95);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff4e0, 2.15);
    keyLight.position.set(3.2, 5.2, 4.6);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.width = 512;
      keyLight.shadow.mapSize.height = 512;
      keyLight.shadow.camera.near = 0.5;
      keyLight.shadow.camera.far = 16;
      const d = 2.4;
      keyLight.shadow.camera.left = -d;
      keyLight.shadow.camera.right = d;
      keyLight.shadow.camera.top = d;
      keyLight.shadow.camera.bottom = -d;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xffb56b, 0.72);
    fillLight.position.set(-3.4, 2.0, 2.8);
    scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0x00d8ff, 2.1);
    rimLight.position.set(-1.8, 3.6, -4.4);
    scene.add(rimLight);

    // Subtle cool cyan back-right rim for crisp matte-black cap & hoodie separation
    const rimRight = new THREE.DirectionalLight(0x7be0ff, 1.25);
    rimRight.position.set(3.0, 2.4, -3.6);
    scene.add(rimRight);

    // Build articulated real 3D robot character rig
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const rig = buildPapoRobot(maxAniso);
    scene.add(rig.root);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Handle context loss gracefully
    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFailed(true);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    // Interactive horizontal pointer-drag spin when enabled
    const onPointerDown = (e: PointerEvent) => {
      if (!interactiveSpin) return;
      spinRef.current.dragging = true;
      spinRef.current.lastX = e.clientX;
      renderer.domElement.setPointerCapture?.(e.pointerId);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!spinRef.current.dragging) return;
      const dx = e.clientX - spinRef.current.lastX;
      spinRef.current.lastX = e.clientX;
      spinRef.current.extraY += dx * 0.025;
      stateRef.current.spinOffsetY = spinRef.current.extraY;
    };
    const onPointerUp = () => {
      spinRef.current.dragging = false;
    };
    if (interactiveSpin) {
      renderer.domElement.addEventListener('pointerdown', onPointerDown);
      renderer.domElement.addEventListener('pointermove', onPointerMove);
      renderer.domElement.addEventListener('pointerup', onPointerUp);
      renderer.domElement.addEventListener('pointercancel', onPointerUp);
    }

    // Render loop with proper software-WebGL afterDraw pacing (never unthrottled setTimeout)
    let disposed = false;
    let frameId = 0;
    let timerId = 0;
    let lastTime = performance.now();
    const startTime = lastTime;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        timerId = window.setTimeout(cb, 85);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          timerId = window.setTimeout(poll, 6);
        } else {
          if (sync) gl.deleteSync(sync);
          timerId = window.setTimeout(cb, 80);
        }
      };
      timerId = window.setTimeout(poll, 6);
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const elapsed = (now - startTime) / 1000;

      // Sync latest spin offset if triggered by user drag or jump
      stateRef.current.spinOffsetY = spinRef.current.extraY;
      updatePapoRobot(rig, stateRef.current, elapsed, dt);

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = window.requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(timerId);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      if (interactiveSpin) {
        renderer.domElement.removeEventListener('pointerdown', onPointerDown);
        renderer.domElement.removeEventListener('pointermove', onPointerMove);
        renderer.domElement.removeEventListener('pointerup', onPointerUp);
        renderer.domElement.removeEventListener('pointercancel', onPointerUp);
      }
      rig.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [useLive3D, isHeadCloseUp, size, height, interactiveSpin]);

  const badge = variant === 'full' && size >= 46 ? getServiceBadge(isSpeaking ? 'talking' : mood) : null;

  // Lightweight cutout fallback for repeated tiny avatars (<38px) or if WebGL is unavailable
  if (!useLive3D || webglFailed) {
    return (
      <div
        className={`relative inline-flex items-center justify-center select-none ${className}`}
        style={{ width: size, height: isHeadCloseUp ? Math.round(size * 0.92) : height }}
      >
        <img
          src={isHeadCloseUp ? FALLBACK_HEAD : FALLBACK_FRONT}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="w-full h-full object-contain drop-shadow-[0_4px_10px_rgba(0,180,255,0.4)] select-none pointer-events-none"
        />
      </div>
    );
  }

  return (
    <div
      className={`relative inline-flex items-center justify-center select-none overflow-visible ${className}`}
      style={{ width: size, height }}
    >
      {/* Isolated empty mount container for WebGL <canvas> */}
      <div
        ref={mountRef}
        className={`flex items-center justify-center ${
          interactiveSpin ? 'cursor-grab active:cursor-grabbing' : 'pointer-events-none'
        }`}
        style={{
          width: isHeadCloseUp ? size : Math.round(size * 1.32),
          height: isHeadCloseUp ? height : Math.round(height * 1.32),
          flexShrink: 0,
        }}
      />

      {/* Sleeping Zzz */}
      {variant === 'full' && mood === 'sleeping' && size >= 46 && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-1 -right-1 flex items-end gap-0.5 font-black text-cyan-300 drop-shadow-[0_2px_4px_rgba(15,23,42,0.85)]"
        >
          <span className="text-[9px]">Z</span>
          <span className="text-[11px] text-amber-300 -translate-y-1">z</span>
          <span className="text-[8px] text-white -translate-y-2">z</span>
        </div>
      )}

      {/* Static crisp mood / service badge (no distracting pulsing dots) */}
      {badge && (
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute -top-1 -right-1 inline-flex items-center justify-center w-6 h-6 rounded-full border shadow-lg ${badge.bg}`}
        >
          {badge.node}
        </span>
      )}
    </div>
  );
}
