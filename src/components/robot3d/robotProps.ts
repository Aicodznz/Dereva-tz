import * as THREE from 'three';
import type { HeroMood } from '../../lib/heroMascotEvents';

export interface RobotPropsRig {
  group: THREE.Group;
  setActiveMood: (mood: HeroMood, elapsed: number, dt: number) => void;
  dispose: () => void;
}

/**
 * Builds articulated miniature 3D service props held by the Papo Hapo robot's
 * right hand when a corresponding service mood is active.
 */
export function buildRobotServiceProps(): RobotPropsRig {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const group = new THREE.Group();
  const entries = new Map<string, THREE.Group>();

  const makeEntry = (key: string): THREE.Group => {
    const g = new THREE.Group();
    g.visible = false;
    g.scale.setScalar(0.001);
    group.add(g);
    entries.set(key, g);
    return g;
  };

  // Shared materials
  const goldMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfcd116,
      roughness: 0.22,
      metalness: 0.88,
      emissive: 0x553b00,
      emissiveIntensity: 0.2,
    })
  );
  const silverMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.2,
      metalness: 0.9,
    })
  );
  const whiteMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xf8fafc,
      roughness: 0.16,
      clearcoat: 0.85,
      metalness: 0.05,
    })
  );
  const cyanMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x00d8ff,
      emissive: 0x00c8ff,
      emissiveIntensity: 1.9,
      roughness: 0.18,
    })
  );

  // 1. PapoPay: Contactless emerald card with gold chip & glowing NFC arcs
  {
    const g = makeEntry('papo_pay');
    const cardMat = track(
      new THREE.MeshPhysicalMaterial({
        color: 0x10b981,
        roughness: 0.22,
        metalness: 0.25,
        clearcoat: 0.9,
      })
    );
    const card = new THREE.Mesh(track(new THREE.BoxGeometry(0.32, 0.2, 0.024)), cardMat);
    g.add(card);
    const chip = new THREE.Mesh(track(new THREE.BoxGeometry(0.065, 0.05, 0.03)), goldMat);
    chip.position.set(-0.08, 0.015, 0);
    g.add(chip);
    const arc1 = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.065, 0.01, 8, 16, Math.PI * 0.7)),
      cyanMat
    );
    arc1.position.set(0.08, 0.01, 0.015);
    arc1.rotation.z = -Math.PI * 0.35;
    g.add(arc1);
    const arc2 = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.105, 0.009, 8, 16, Math.PI * 0.7)),
      cyanMat
    );
    arc2.position.set(0.08, 0.01, 0.015);
    arc2.rotation.z = -Math.PI * 0.35;
    g.add(arc2);
    g.rotation.set(0.15, -0.35, 0.18);
  }

  // 2. PapoSend: Kraft parcel box with pale packing tape & orange ribbon seal
  {
    const g = makeEntry('papo_send');
    const kraftMat = track(new THREE.MeshStandardMaterial({ color: 0xd98a2b, roughness: 0.85 }));
    const tapeMat = track(new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.6 }));
    const orangeSeal = track(new THREE.MeshStandardMaterial({ color: 0xff6b00, roughness: 0.4 }));
    const box = new THREE.Mesh(track(new THREE.BoxGeometry(0.26, 0.23, 0.24)), kraftMat);
    g.add(box);
    const tape1 = new THREE.Mesh(track(new THREE.BoxGeometry(0.055, 0.238, 0.246)), tapeMat);
    g.add(tape1);
    const tape2 = new THREE.Mesh(track(new THREE.BoxGeometry(0.266, 0.05, 0.246)), tapeMat);
    tape2.position.y = 0.05;
    g.add(tape2);
    const seal = new THREE.Mesh(track(new THREE.SphereGeometry(0.036, 10, 10)), orangeSeal);
    seal.scale.set(1.2, 0.6, 1.2);
    seal.position.set(0, 0.12, 0);
    g.add(seal);
  }

  // 3. PapoFood: Ceramic plate with domed orange cloche
  {
    const g = makeEntry('papo_food');
    const orangeMat = track(
      new THREE.MeshPhysicalMaterial({
        color: 0xff7a00,
        roughness: 0.24,
        clearcoat: 0.85,
      })
    );
    const plate = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.19, 0.15, 0.034, 24)),
      whiteMat
    );
    g.add(plate);
    const dome = new THREE.Mesh(
      track(new THREE.SphereGeometry(0.145, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.52)),
      orangeMat
    );
    dome.position.y = 0.015;
    g.add(dome);
    const knob = new THREE.Mesh(track(new THREE.SphereGeometry(0.028, 12, 10)), goldMat);
    knob.position.y = 0.165;
    g.add(knob);
    g.rotation.x = 0.2;
  }

  // 4. PapoFix: Brushed silver steel wrench
  {
    const g = makeEntry('papo_fix');
    const handle = new THREE.Mesh(track(new THREE.BoxGeometry(0.06, 0.34, 0.03)), silverMat);
    handle.position.y = 0.08;
    g.add(handle);
    const jaw = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.065, 0.022, 8, 18, Math.PI * 1.45)),
      silverMat
    );
    jaw.position.set(0, 0.28, 0);
    jaw.rotation.z = Math.PI * 0.78;
    g.add(jaw);
    const grip = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.072, 0.1, 0.038)),
      track(new THREE.MeshStandardMaterial({ color: 0xff6b00, roughness: 0.6 }))
    );
    grip.position.y = -0.04;
    g.add(grip);
    g.rotation.z = -0.4;
  }

  // 5. PapoMed: White first-aid kit with glowing red cross
  {
    const g = makeEntry('papo_med');
    const redMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xef4444,
        roughness: 0.32,
        emissive: 0x5c0a0a,
        emissiveIntensity: 0.25,
      })
    );
    const kit = new THREE.Mesh(track(new THREE.BoxGeometry(0.28, 0.22, 0.12)), whiteMat);
    g.add(kit);
    const c1 = new THREE.Mesh(track(new THREE.BoxGeometry(0.045, 0.13, 0.13)), redMat);
    const c2 = new THREE.Mesh(track(new THREE.BoxGeometry(0.13, 0.045, 0.13)), redMat);
    g.add(c1, c2);
    const handle = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.055, 0.012, 8, 14, Math.PI)),
      silverMat
    );
    handle.position.y = 0.11;
    g.add(handle);
  }

  // 6. PapoStay / PapoRent: Golden concierge key
  {
    const g = makeEntry('papo_stay');
    const head = new THREE.Mesh(track(new THREE.TorusGeometry(0.08, 0.022, 10, 20)), goldMat);
    head.position.y = 0.18;
    g.add(head);
    const shaft = new THREE.Mesh(track(new THREE.CylinderGeometry(0.018, 0.018, 0.26, 12)), goldMat);
    shaft.position.y = -0.01;
    g.add(shaft);
    const tooth1 = new THREE.Mesh(track(new THREE.BoxGeometry(0.055, 0.024, 0.022)), goldMat);
    tooth1.position.set(0.032, -0.08, 0);
    const tooth2 = new THREE.Mesh(track(new THREE.BoxGeometry(0.04, 0.022, 0.022)), goldMat);
    tooth2.position.set(0.026, -0.125, 0);
    g.add(tooth1, tooth2);
    g.rotation.z = -0.35;
  }

  // 7. PapoTicket: Golden VIP event ticket
  {
    const g = makeEntry('papo_ticket');
    const ticket = new THREE.Mesh(track(new THREE.BoxGeometry(0.32, 0.17, 0.025)), goldMat);
    g.add(ticket);
    const stripe = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.04, 0.175, 0.03)),
      track(new THREE.MeshStandardMaterial({ color: 0xff6b00, roughness: 0.35 }))
    );
    stripe.position.x = -0.08;
    g.add(stripe);
    g.rotation.set(0.1, -0.25, 0.24);
  }

  // 8. PapoMall / PapoMart: Shopping bag with curved handle
  {
    const g = makeEntry('papo_mall');
    const bagMat = track(
      new THREE.MeshStandardMaterial({ color: 0xec4899, roughness: 0.55, metalness: 0.05 })
    );
    const bag = new THREE.Mesh(track(new THREE.BoxGeometry(0.24, 0.26, 0.14)), bagMat);
    bag.position.y = -0.04;
    g.add(bag);
    const handle = new THREE.Mesh(
      track(new THREE.TorusGeometry(0.068, 0.012, 8, 18, Math.PI)),
      goldMat
    );
    handle.position.y = 0.09;
    g.add(handle);
  }

  // 9. Papo3D: Floating holographic crystal cube
  {
    const g = makeEntry('papo_3d');
    const cubeMat = track(
      new THREE.MeshPhysicalMaterial({
        color: 0xc084fc,
        emissive: 0x7e22ce,
        emissiveIntensity: 0.65,
        roughness: 0.1,
        metalness: 0.2,
        transparent: true,
        opacity: 0.85,
      })
    );
    const cube = new THREE.Mesh(track(new THREE.BoxGeometry(0.2, 0.2, 0.2)), cubeMat);
    cube.rotation.set(0.55, 0.78, 0);
    g.add(cube);
  }

  // 10. PapoMap: Glossy red GPS pin
  {
    const g = makeEntry('papo_map');
    const redMat = track(
      new THREE.MeshPhysicalMaterial({
        color: 0xef4444,
        roughness: 0.2,
        clearcoat: 0.9,
      })
    );
    const top = new THREE.Mesh(track(new THREE.SphereGeometry(0.11, 18, 14)), redMat);
    top.position.y = 0.12;
    g.add(top);
    const tip = new THREE.Mesh(track(new THREE.ConeGeometry(0.1, 0.18, 18)), redMat);
    tip.rotation.x = Math.PI;
    tip.position.y = -0.02;
    g.add(tip);
    const dot = new THREE.Mesh(track(new THREE.SphereGeometry(0.048, 12, 10)), whiteMat);
    dot.position.set(0, 0.12, 0.088);
    g.add(dot);
  }

  // 11. PapoRide: Glossy golden mini taxi with cabin, glowing windshield & 4 wheels
  {
    const g = makeEntry('papo_ride');
    const tireMat = track(new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.85 }));
    const glassMat = track(
      new THREE.MeshPhysicalMaterial({
        color: 0x0ea5e9,
        emissive: 0x0369a1,
        emissiveIntensity: 0.45,
        roughness: 0.08,
        clearcoat: 1.0,
      })
    );
    const hullShape = new THREE.Shape();
    hullShape.moveTo(-0.18, -0.05);
    hullShape.lineTo(0.18, -0.05);
    hullShape.quadraticCurveTo(0.21, -0.05, 0.21, 0.01);
    hullShape.lineTo(0.17, 0.07);
    hullShape.lineTo(-0.17, 0.07);
    hullShape.quadraticCurveTo(-0.21, 0.06, -0.21, 0.01);
    hullShape.closePath();
    const hullGeo = track(
      new THREE.ExtrudeGeometry(hullShape, {
        depth: 0.19,
        bevelEnabled: true,
        bevelThickness: 0.018,
        bevelSize: 0.014,
        bevelSegments: 2,
      })
    );
    hullGeo.center();
    const hull = new THREE.Mesh(hullGeo, goldMat);
    hull.position.y = 0.01;
    g.add(hull);

    const cabin = new THREE.Mesh(track(new THREE.BoxGeometry(0.22, 0.1, 0.17)), goldMat);
    cabin.position.set(-0.01, 0.1, 0);
    g.add(cabin);

    const windshield = new THREE.Mesh(track(new THREE.BoxGeometry(0.23, 0.065, 0.15)), glassMat);
    windshield.position.set(-0.01, 0.1, 0);
    g.add(windshield);

    const taxiSign = new THREE.Mesh(track(new THREE.BoxGeometry(0.08, 0.036, 0.06)), cyanMat);
    taxiSign.position.set(-0.01, 0.165, 0);
    g.add(taxiSign);

    const headLamp = new THREE.Mesh(track(new THREE.BoxGeometry(0.02, 0.035, 0.14)), whiteMat);
    headLamp.position.set(0.21, 0.01, 0);
    g.add(headLamp);

    const wheelGeo = track(new THREE.CylinderGeometry(0.048, 0.048, 0.042, 14));
    wheelGeo.rotateX(Math.PI / 2);
    [
      [-0.12, -0.055, 0.1],
      [0.12, -0.055, 0.1],
      [-0.12, -0.055, -0.1],
      [0.12, -0.055, -0.1],
    ].forEach(([wx, wy, wz]) => {
      const wheel = new THREE.Mesh(wheelGeo, tireMat);
      wheel.position.set(wx, wy, wz);
      g.add(wheel);
    });
    g.rotation.set(0.15, -0.55, 0.1);
  }

  // 12. PapoBus / PapoDaladala: Sleek sky-blue commuter bus with window strip
  {
    const g = makeEntry('papo_bus');
    const busBlue = track(
      new THREE.MeshPhysicalMaterial({ color: 0x0284c7, roughness: 0.28, clearcoat: 0.8 })
    );
    const tireMat = track(new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.85 }));
    const body = new THREE.Mesh(track(new THREE.BoxGeometry(0.42, 0.22, 0.18)), busBlue);
    body.position.y = 0.06;
    g.add(body);
    const roof = new THREE.Mesh(track(new THREE.BoxGeometry(0.4, 0.04, 0.165)), whiteMat);
    roof.position.y = 0.178;
    g.add(roof);
    const windows = new THREE.Mesh(track(new THREE.BoxGeometry(0.36, 0.075, 0.188)), cyanMat);
    windows.position.set(0.01, 0.095, 0);
    g.add(windows);
    const stripe = new THREE.Mesh(track(new THREE.BoxGeometry(0.426, 0.028, 0.188)), goldMat);
    stripe.position.y = 0.018;
    g.add(stripe);
    const wheelGeo = track(new THREE.CylinderGeometry(0.046, 0.046, 0.04, 14));
    wheelGeo.rotateX(Math.PI / 2);
    [
      [-0.125, -0.055, 0.095],
      [0.125, -0.055, 0.095],
      [-0.125, -0.055, -0.095],
      [0.125, -0.055, -0.095],
    ].forEach(([wx, wy, wz]) => {
      const wheel = new THREE.Mesh(wheelGeo, tireMat);
      wheel.position.set(wx, wy, wz);
      g.add(wheel);
    });
    g.rotation.set(0.12, -0.5, 0.08);
  }

  // 13. PapoStyle: Brushed silver salon scissors with gold handles
  let scissorBladeA: THREE.Group | null = null;
  let scissorBladeB: THREE.Group | null = null;
  {
    const g = makeEntry('papo_style');
    const makeHalf = (sign: 1 | -1) => {
      const h = new THREE.Group();
      const blade = new THREE.Mesh(track(new THREE.BoxGeometry(0.024, 0.25, 0.012)), silverMat);
      blade.position.y = 0.12;
      blade.rotation.z = sign * 0.06;
      h.add(blade);
      const ring = new THREE.Mesh(track(new THREE.TorusGeometry(0.048, 0.012, 8, 16)), goldMat);
      ring.position.set(sign * 0.058, -0.07, 0);
      h.add(ring);
      return h;
    };
    scissorBladeA = makeHalf(1);
    scissorBladeB = makeHalf(-1);
    const screw = new THREE.Mesh(track(new THREE.SphereGeometry(0.02, 10, 10)), goldMat);
    g.add(scissorBladeA, scissorBladeB, screw);
    g.rotation.set(0.12, -0.2, -0.35);
  }

  // 14. PapoPrint: Compact printer with glowing cyan status bar & moving printed page
  let printedSheet: THREE.Mesh | null = null;
  {
    const g = makeEntry('papo_print');
    const slateMat = track(
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.25 })
    );
    const base = new THREE.Mesh(track(new THREE.BoxGeometry(0.32, 0.14, 0.24)), whiteMat);
    base.position.y = 0;
    g.add(base);
    const lid = new THREE.Mesh(track(new THREE.BoxGeometry(0.3, 0.06, 0.2)), slateMat);
    lid.position.set(0, 0.08, -0.01);
    g.add(lid);
    const status = new THREE.Mesh(track(new THREE.BoxGeometry(0.12, 0.018, 0.02)), cyanMat);
    status.position.set(0.07, 0.025, 0.122);
    g.add(status);
    const inputPage = new THREE.Mesh(track(new THREE.BoxGeometry(0.19, 0.12, 0.012)), whiteMat);
    inputPage.position.set(0, 0.14, -0.07);
    inputPage.rotation.x = -0.24;
    g.add(inputPage);
    printedSheet = new THREE.Mesh(track(new THREE.BoxGeometry(0.19, 0.01, 0.14)), whiteMat);
    printedSheet.position.set(0, -0.035, 0.14);
    g.add(printedSheet);
    g.rotation.set(0.28, -0.38, 0.08);
  }

  return {
    group,
    setActiveMood(mood: HeroMood, elapsed: number, dt: number) {
      const activeKey = resolvePropKey(mood);
      entries.forEach((prop, key) => {
        const isTarget = key === activeKey;
        const targetScale = isTarget ? 1 : 0.001;
        const nextScale = THREE.MathUtils.damp(prop.scale.x, targetScale, 12, dt);
        prop.scale.setScalar(nextScale);
        prop.visible = nextScale > 0.03;
        if (isTarget) {
          prop.position.y = Math.sin(elapsed * 4.2) * 0.028;
          if (key === 'papo_3d') {
            prop.rotation.y = elapsed * 2.1;
          } else if (key === 'papo_style' && scissorBladeA && scissorBladeB) {
            const snip = 0.22 + Math.abs(Math.sin(elapsed * 5.2)) * 0.28;
            scissorBladeA.rotation.z = -snip;
            scissorBladeB.rotation.z = snip;
          } else if (key === 'papo_print' && printedSheet) {
            printedSheet.position.z = 0.11 + ((Math.sin(elapsed * 2.4) + 1) * 0.5) * 0.085;
          } else if (key === 'papo_ride' || key === 'papo_bus') {
            prop.position.z = Math.sin(elapsed * 6.5) * 0.025;
          }
        }
      });
    },
    dispose() {
      disposables.forEach((d) => d.dispose());
    },
  };
}

/** Single source of truth for mapping a HeroMood to a miniature 3D prop key. */
export function resolvePropKey(mood: HeroMood): string | null {
  switch (mood) {
    case 'papo_pay':
      return 'papo_pay';
    case 'papo_send':
      return 'papo_send';
    case 'papo_food':
      return 'papo_food';
    case 'papo_fix':
      return 'papo_fix';
    case 'papo_med':
      return 'papo_med';
    case 'papo_stay':
    case 'papo_rent':
      return 'papo_stay';
    case 'papo_ticket':
      return 'papo_ticket';
    case 'papo_mall':
    case 'papo_mart':
      return 'papo_mall';
    case 'papo_3d':
      return 'papo_3d';
    case 'papo_map':
      return 'papo_map';
    case 'papo_ride':
      return 'papo_ride';
    case 'papo_daladala':
    case 'papo_bus':
      return 'papo_bus';
    case 'papo_style':
      return 'papo_style';
    case 'papo_print':
      return 'papo_print';
    default:
      return null;
  }
}

export function hasServiceProp(mood: HeroMood): boolean {
  return resolvePropKey(mood) !== null;
}
