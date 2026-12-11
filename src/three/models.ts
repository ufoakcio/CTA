import * as THREE from 'three';
import {
  CURB_HEIGHT,
  ROAD_CENTERS,
  ROAD_WIDTH,
  WORLD_HALF_EXTENT,
  getWorldRamps,
  isOnRoadSurface,
} from '../shared/gameTypes.ts';
import type {
  CharacterStyle,
  MapThemeId,
  PickupKind,
  VehicleModel,
  WeaponId,
  WorldDefinition,
} from '../shared/gameTypes.ts';
import {
  createAsphaltPbr,
  createBarkPbr,
  createBuildingFacadePbr,
  createContainerPbr,
  createCurbStonePbr,
  createGroundSurfacePbr,
  createGunmetalPbr,
  createHelipadTexture,
  createRampSurfacePbr,
  createRoofPbr,
  createStoneWallPbr,
  createWaterPbr,
} from './proceduralTextures.ts';
import type { PbrTextureSet } from './proceduralTextures.ts';

export interface CharacterRig {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  leftArm: THREE.Mesh;
  rightArm: THREE.Mesh;
  torsoMat: THREE.MeshStandardMaterial;
  shieldRing: THREE.Mesh;
  weaponMount: THREE.Group;
  weaponMeshes: Partial<Record<WeaponId, THREE.Group>>;
  activeWeapon: WeaponId;
}

export interface VehicleRig {
  group: THREE.Group;
  wheels: THREE.Mesh[];
  frontLeftPivot: THREE.Group;
  frontRightPivot: THREE.Group;
  cabin: THREE.Group;
  glass: THREE.Mesh;
  roofSign: THREE.Object3D | null;
  cockpitGroup: THREE.Group;
  steeringWheelPivot: THREE.Group;
}

export interface CityEnvironmentHandle {
  update: (elapsed: number) => void;
  dispose: () => void;
}

let sharedGunmetalPbr: PbrTextureSet | null = null;
function getSharedGunmetalPbr(): PbrTextureSet {
  if (!sharedGunmetalPbr) {
    sharedGunmetalPbr = createGunmetalPbr(4);
  }
  return sharedGunmetalPbr;
}

export function createWeaponMesh(weapon: WeaponId): THREE.Group {
  const root = new THREE.Group();
  if (weapon === 'fists') return root;

  const gunPbr = getSharedGunmetalPbr();
  const steelMat = new THREE.MeshStandardMaterial({
    map: gunPbr.map,
    normalMap: gunPbr.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: gunPbr.roughnessMap,
    roughness: 0.72,
    metalness: 0.86,
  });
  const darkMetalMat = new THREE.MeshStandardMaterial({
    color: 0x161b24,
    roughness: 0.34,
    metalness: 0.82,
  });
  const polymerMat = new THREE.MeshStandardMaterial({
    color: 0x1e2530,
    roughness: 0.78,
    metalness: 0.08,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x6b3e26,
    roughness: 0.68,
    metalness: 0.05,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    roughness: 0.28,
    metalness: 0.75,
  });
  const lensMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.9,
    roughness: 0.08,
    metalness: 0.9,
  });

  // Weapon faces +Z from grip origin (0, 0, 0)
  let muzzleZ = 0.34;
  let muzzleY = 0.09;

  if (weapon === 'pistol') {
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.14, 0.075), polymerMat);
    grip.position.set(0, -0.02, -0.01);
    grip.rotation.x = 0.18;
    root.add(grip);

    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.058, 0.055, 0.25), polymerMat);
    frame.position.set(0, 0.06, 0.085);
    root.add(frame);

    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.065, 0.28), steelMat);
    slide.position.set(0, 0.105, 0.095);
    root.add(slide);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.08, 10), darkMetalMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.105, 0.25);
    root.add(barrel);

    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.045, 0.065), polymerMat);
    guard.position.set(0, 0.02, 0.065);
    root.add(guard);

    const frontSight = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.018, 0.016), accentMat);
    frontSight.position.set(0, 0.145, 0.215);
    root.add(frontSight);

    muzzleZ = 0.31;
    muzzleY = 0.105;
  } else if (weapon === 'smg') {
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.14, 0.075), polymerMat);
    grip.position.set(0, -0.02, 0);
    grip.rotation.x = 0.16;
    root.add(grip);

    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.105, 0.38), steelMat);
    receiver.position.set(0, 0.095, 0.12);
    root.add(receiver);

    const shroud = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.08, 0.18), darkMetalMat);
    shroud.position.set(0, 0.095, 0.38);
    root.add(shroud);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.14, 10), darkMetalMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.095, 0.51);
    root.add(barrel);

    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.24, 0.055), darkMetalMat);
    mag.position.set(0, -0.045, 0.22);
    mag.rotation.x = -0.08;
    root.add(mag);

    const foregrip = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.11, 0.048), polymerMat);
    foregrip.position.set(0, 0.0, 0.36);
    root.add(foregrip);

    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.085, 0.24), polymerMat);
    stock.position.set(0, 0.075, -0.17);
    root.add(stock);

    const optic = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.045, 0.075), darkMetalMat);
    optic.position.set(0, 0.17, 0.12);
    root.add(optic);

    const lens = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.028, 0.01), lensMat);
    lens.position.set(0, 0.17, 0.16);
    root.add(lens);

    muzzleZ = 0.59;
    muzzleY = 0.095;
  } else if (weapon === 'shotgun') {
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.12, 0.34), woodMat);
    stock.position.set(0, 0.045, -0.17);
    stock.rotation.x = 0.14;
    root.add(stock);

    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.076, 0.105, 0.28), steelMat);
    receiver.position.set(0, 0.095, 0.11);
    root.add(receiver);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.025, 0.56, 12), darkMetalMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.125, 0.51);
    root.add(barrel);

    const magTube = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.46, 10), steelMat);
    magTube.rotation.x = Math.PI / 2;
    magTube.position.set(0, 0.075, 0.46);
    root.add(magTube);

    const pump = new THREE.Mesh(new THREE.BoxGeometry(0.078, 0.075, 0.22), woodMat);
    pump.position.set(0, 0.068, 0.44);
    root.add(pump);

    const bead = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 8), accentMat);
    bead.position.set(0, 0.155, 0.76);
    root.add(bead);

    muzzleZ = 0.81;
    muzzleY = 0.125;
  } else if (weapon === 'rifle') {
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.14, 0.075), polymerMat);
    grip.position.set(0, -0.02, -0.01);
    grip.rotation.x = 0.2;
    root.add(grip);

    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.064, 0.12, 0.3), polymerMat);
    stock.position.set(0, 0.078, -0.2);
    root.add(stock);

    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.076, 0.11, 0.34), steelMat);
    receiver.position.set(0, 0.098, 0.11);
    root.add(receiver);

    const handguard = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.088, 0.34), polymerMat);
    handguard.position.set(0, 0.102, 0.44);
    root.add(handguard);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.021, 0.26, 10), darkMetalMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.105, 0.7);
    root.add(barrel);

    const muzzleBrake = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.024, 0.07, 10), steelMat);
    muzzleBrake.rotation.x = Math.PI / 2;
    muzzleBrake.position.set(0, 0.105, 0.83);
    root.add(muzzleBrake);

    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.22, 0.075), darkMetalMat);
    mag.position.set(0, -0.05, 0.2);
    mag.rotation.x = 0.18;
    root.add(mag);

    const opticBody = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.055, 0.12), darkMetalMat);
    opticBody.position.set(0, 0.18, 0.12);
    root.add(opticBody);

    const opticLens = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.036, 0.01), lensMat);
    opticLens.position.set(0, 0.18, 0.182);
    root.add(opticLens);

    muzzleZ = 0.88;
    muzzleY = 0.105;
  } else if (weapon === 'sniper') {
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.13, 0.38), polymerMat);
    stock.position.set(0, 0.068, -0.24);
    root.add(stock);

    const cheek = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.045, 0.15), darkMetalMat);
    cheek.position.set(0, 0.145, -0.22);
    root.add(cheek);

    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.14, 0.072), polymerMat);
    grip.position.set(0, -0.02, -0.02);
    grip.rotation.x = 0.18;
    root.add(grip);

    const receiver = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.11, 0.38), steelMat);
    receiver.position.set(0, 0.1, 0.14);
    root.add(receiver);

    const chassis = new THREE.Mesh(new THREE.BoxGeometry(0.074, 0.082, 0.36), polymerMat);
    chassis.position.set(0, 0.095, 0.5);
    root.add(chassis);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.024, 0.52, 12), darkMetalMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.112, 0.88);
    root.add(barrel);

    const brake = new THREE.Mesh(new THREE.BoxGeometry(0.052, 0.048, 0.1), steelMat);
    brake.position.set(0, 0.112, 1.15);
    root.add(brake);

    const mag = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.088), darkMetalMat);
    mag.position.set(0, -0.015, 0.22);
    root.add(mag);

    // High-power telescopic scope + lens rings
    const scopeTube = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.022, 0.38, 12), darkMetalMat);
    scopeTube.rotation.x = Math.PI / 2;
    scopeTube.position.set(0, 0.195, 0.18);
    root.add(scopeTube);

    const scopeBell = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.026, 0.09, 12), steelMat);
    scopeBell.rotation.x = Math.PI / 2;
    scopeBell.position.set(0, 0.195, 0.39);
    root.add(scopeBell);

    const scopeLens = new THREE.Mesh(new THREE.CircleGeometry(0.032, 12), lensMat);
    scopeLens.position.set(0, 0.195, 0.436);
    root.add(scopeLens);

    // Folded bipod legs
    [-0.045, 0.045].forEach((bx) => {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.22, 8), darkMetalMat);
      leg.rotation.x = Math.PI / 2;
      leg.position.set(bx, 0.045, 0.56);
      root.add(leg);
    });

    muzzleZ = 1.22;
    muzzleY = 0.112;
  }

  // Muzzle flash cone (toggled briefly when firing)
  const flashMat = new THREE.MeshBasicMaterial({
    color: 0xfef08a,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
  });
  const flash = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.24, 7), flashMat);
  flash.rotation.x = Math.PI / 2;
  flash.position.set(0, muzzleY, muzzleZ + 0.09);
  flash.visible = false;
  flash.name = 'muzzleFlash';
  root.add(flash);

  return root;
}

export function createCharacterMesh(colorHex: string, style: CharacterStyle): CharacterRig {
  const group = new THREE.Group();
  const bodyGroup = new THREE.Group();
  group.add(bodyGroup);

  const torsoMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(colorHex),
    roughness: style === 'suit' ? 0.36 : 0.62,
    metalness: 0.1,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: style === 'suit' ? 0x1e293b : 0x111827,
    roughness: 0.82,
    metalness: 0.05,
  });
  const shirtMat = new THREE.MeshStandardMaterial({
    color: style === 'suit' ? 0xf8fafc : 0xe2e8f0,
    roughness: 0.55,
  });
  const skinMat = new THREE.MeshStandardMaterial({
    color: 0xe2b89b,
    roughness: 0.58,
    metalness: 0.0,
  });
  const shoeMat = new THREE.MeshStandardMaterial({
    color: style === 'suit' ? 0x0f172a : 0xf1f5f9,
    roughness: 0.45,
    metalness: 0.12,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: 0x1c1917,
    roughness: 0.85,
  });
  const visorMat = new THREE.MeshStandardMaterial({
    color: 0x090d16,
    roughness: 0.12,
    metalness: 0.88,
  });
  const beltMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.45,
    metalness: 0.3,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0xfbbf24,
    roughness: 0.25,
    metalness: 0.88,
  });

  // Contact shadow disc
  const shadowGeo = new THREE.CircleGeometry(0.56, 20);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.position.y = 0.02;
  bodyGroup.add(shadow);

  // Legs + Sneakers (pivot at hip y = 0.74)
  const legGeo = new THREE.BoxGeometry(0.24, 0.62, 0.26);
  legGeo.translate(0, -0.31, 0);
  const shoeGeo = new THREE.BoxGeometry(0.26, 0.13, 0.34);
  const soleGeo = new THREE.BoxGeometry(0.27, 0.04, 0.35);

  const buildLeg = (xOffset: number): THREE.Mesh => {
    const leg = new THREE.Mesh(legGeo, pantsMat);
    leg.position.set(xOffset, 0.74, 0);
    leg.castShadow = true;

    const shoe = new THREE.Mesh(shoeGeo, shoeMat);
    shoe.position.set(0, -0.66, 0.04);
    shoe.castShadow = true;
    leg.add(shoe);

    const sole = new THREE.Mesh(soleGeo, beltMat);
    sole.position.set(0, -0.72, 0.04);
    leg.add(sole);

    bodyGroup.add(leg);
    return leg;
  };

  const leftLeg = buildLeg(-0.16);
  const rightLeg = buildLeg(0.16);

  // Waist belt & buckle
  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.1, 0.38), beltMat);
  belt.position.set(0, 0.77, 0);
  bodyGroup.add(belt);

  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.04), metalMat);
  buckle.position.set(0, 0.77, 0.2);
  bodyGroup.add(buckle);

  // Layered Torso
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.74, 0.36), torsoMat);
  torso.position.set(0, 1.15, 0);
  torso.castShadow = true;
  bodyGroup.add(torso);

  // Inner shirt front panel
  const innerShirt = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.62, 0.04), shirtMat);
  innerShirt.position.set(0, 1.18, 0.175);
  bodyGroup.add(innerShirt);

  if (style === 'hoodie') {
    const hood = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.24, 0.24), torsoMat);
    hood.position.set(0, 1.56, -0.14);
    bodyGroup.add(hood);
    const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.24, 0.05), torsoMat);
    pocket.position.set(0, 0.96, 0.19);
    bodyGroup.add(pocket);
    const cordMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.5 });
    [-0.07, 0.07].forEach((cx) => {
      const cord = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.24, 0.03), cordMat);
      cord.position.set(cx, 1.38, 0.2);
      bodyGroup.add(cord);
    });
  } else if (style === 'suit') {
    const tie = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.45, 0.05), metalMat);
    tie.position.set(0, 1.16, 0.2);
    bodyGroup.add(tie);
    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.1, 0.38), shirtMat);
    collar.position.set(0, 1.5, 0);
    bodyGroup.add(collar);
  } else if (style === 'vest') {
    const strapMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 });
    const vestBody = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.56, 0.4), strapMat);
    vestBody.position.set(0, 1.12, 0);
    bodyGroup.add(vestBody);
    [-0.18, 0.18].forEach((px) => {
      const pouch = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.2, 0.06), beltMat);
      pouch.position.set(px, 0.98, 0.21);
      bodyGroup.add(pouch);
    });
  } else {
    // Jacket collar & zipper
    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.1, 0.38), beltMat);
    collar.position.set(0, 1.52, 0);
    bodyGroup.add(collar);
    const zip = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.64, 0.04), metalMat);
    zip.position.set(0, 1.16, 0.19);
    bodyGroup.add(zip);
  }

  // Arms + Hands (pivot at shoulder y = 1.46)
  const armGeo = new THREE.BoxGeometry(0.21, 0.54, 0.22);
  armGeo.translate(0, -0.25, 0);
  const handGeo = new THREE.BoxGeometry(0.17, 0.15, 0.18);

  const buildArm = (xOffset: number): THREE.Mesh => {
    const arm = new THREE.Mesh(armGeo, torsoMat);
    arm.position.set(xOffset, 1.46, 0);
    arm.castShadow = true;
    const hand = new THREE.Mesh(handGeo, skinMat);
    hand.position.set(0, -0.57, 0);
    hand.castShadow = true;
    arm.add(hand);
    bodyGroup.add(arm);
    return arm;
  };

  const leftArm = buildArm(-0.44);
  const rightArm = buildArm(0.44);

  // Third-person weapon mount attached to right hand
  const weaponMount = new THREE.Group();
  weaponMount.position.set(0, -0.58, 0.06);
  weaponMount.rotation.x = Math.PI / 2;
  rightArm.add(weaponMount);

  const weaponMeshes: Partial<Record<WeaponId, THREE.Group>> = {};
  const firearmIds: WeaponId[] = ['pistol', 'smg', 'shotgun', 'rifle', 'sniper'];
  for (const wid of firearmIds) {
    const wMesh = createWeaponMesh(wid);
    wMesh.scale.setScalar(1.08);
    wMesh.visible = wid === 'pistol';
    weaponMount.add(wMesh);
    weaponMeshes[wid] = wMesh;
  }

  // Neck + Sculpted Head + Hair/Cap + Sunglasses
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.14, 10), skinMat);
  neck.position.set(0, 1.56, 0);
  bodyGroup.add(neck);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.42), skinMat);
  head.position.set(0, 1.78, 0);
  head.castShadow = true;
  bodyGroup.add(head);

  const hairTop = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.14, 0.45), hairMat);
  hairTop.position.set(0, 1.98, -0.01);
  bodyGroup.add(hairTop);

  const hairBack = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.26, 0.12), hairMat);
  hairBack.position.set(0, 1.82, -0.18);
  bodyGroup.add(hairBack);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.11, 0.1), visorMat);
  visor.position.set(0, 1.81, 0.19);
  bodyGroup.add(visor);

  // Shield ring
  const shieldGeo = new THREE.RingGeometry(0.85, 1.02, 28);
  shieldGeo.rotateX(-Math.PI / 2);
  const shieldMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
  });
  const shieldRing = new THREE.Mesh(shieldGeo, shieldMat);
  shieldRing.position.y = 0.08;
  shieldRing.visible = false;
  bodyGroup.add(shieldRing);

  return {
    group,
    bodyGroup,
    leftLeg,
    rightLeg,
    leftArm,
    rightArm,
    torsoMat,
    shieldRing,
    weaponMount,
    weaponMeshes,
    activeWeapon: 'pistol',
  };
}

export function createVehicleMesh(model: VehicleModel, colorHex: string): VehicleRig {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(colorHex),
    metalness: 0.58,
    roughness: 0.22,
    clearcoat: 1.0,
    clearcoatRoughness: 0.09,
  });
  const accentBodyMat = new THREE.MeshStandardMaterial({
    color: model === 'taxi' ? 0xf8fafc : 0x0f172a,
    roughness: 0.35,
    metalness: 0.4,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b1526,
    metalness: 0.85,
    roughness: 0.06,
    clearcoat: 1.0,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.58,
    metalness: 0.42,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.18,
    metalness: 0.92,
  });
  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x0b0f17,
    roughness: 0.88,
    metalness: 0.06,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    roughness: 0.16,
    metalness: 0.94,
  });
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xfef9c3,
    emissive: 0xfef08a,
    emissiveIntensity: 2.0,
  });
  const taillightMat = new THREE.MeshStandardMaterial({
    color: 0xf43f5e,
    emissive: 0xf43f5e,
    emissiveIntensity: 1.8,
  });

  // Contact shadow
  const shadowGeo = new THREE.PlaneGeometry(2.5, 4.8);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x000000,
    transparent: true,
    opacity: 0.45,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.position.y = 0.03;
  group.add(shadow);

  const length = model === 'cruiser' ? 4.38 : model === 'coupe' ? 4.08 : 4.26;
  const width = model === 'cruiser' ? 2.08 : 1.94;
  const bodyH = model === 'cruiser' ? 0.72 : 0.6;

  // 1. Sculpted Lower Body + Side Skirts + Raised Hood & Deck
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(width, bodyH, length), bodyMat);
  chassis.position.y = 0.56;
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  group.add(chassis);

  const hoodH = 0.12;
  const hood = new THREE.Mesh(
    new THREE.BoxGeometry(width - 0.16, hoodH, length * 0.36),
    bodyMat
  );
  hood.position.set(0, 0.56 + bodyH / 2 + 0.02, length * 0.28);
  hood.rotation.x = 0.05;
  hood.castShadow = true;
  group.add(hood);

  // Side Skirts & Wheel Arch Flares
  [-width / 2 - 0.02, width / 2 + 0.02].forEach((sx) => {
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, length * 0.56), trimMat);
    skirt.position.set(sx, 0.34, 0);
    group.add(skirt);

    // Front & rear fender flares
    [length / 2 - 0.68, -length / 2 + 0.68].forEach((fz) => {
      const flare = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.24, 0.82), bodyMat);
      flare.position.set(sx, 0.56, fz);
      group.add(flare);
    });
  });

  // 2. Front Splitter, Grille, Rear Diffuser & Twin Exhausts
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(width + 0.08, 0.22, 0.26), trimMat);
  frontBumper.position.set(0, 0.33, length / 2 + 0.05);
  group.add(frontBumper);

  const splitter = new THREE.Mesh(new THREE.BoxGeometry(width + 0.1, 0.05, 0.2), chromeMat);
  splitter.position.set(0, 0.22, length / 2 + 0.1);
  group.add(splitter);

  const grille = new THREE.Mesh(new THREE.BoxGeometry(width * 0.48, 0.2, 0.06), trimMat);
  grille.position.set(0, 0.52, length / 2 + 0.02);
  group.add(grille);

  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(width + 0.08, 0.24, 0.26), trimMat);
  rearBumper.position.set(0, 0.34, -length / 2 - 0.05);
  group.add(rearBumper);

  const exhaustGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.22, 10);
  exhaustGeo.rotateX(Math.PI / 2);
  [-0.56, 0.56].forEach((ex) => {
    const pipe = new THREE.Mesh(exhaustGeo, chromeMat);
    pipe.position.set(ex, 0.28, -length / 2 - 0.12);
    group.add(pipe);
  });

  // Side Mirrors
  [-width / 2 - 0.12, width / 2 + 0.12].forEach((mx) => {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.14), bodyMat);
    mirror.position.set(mx, 0.94, 0.42);
    group.add(mirror);
  });

  // 3. Sculpted Cabin Group (hidden in 1st-person driver view!)
  const cabin = new THREE.Group();
  const cabinLen = model === 'cruiser' ? 2.45 : model === 'coupe' ? 1.85 : 2.15;
  const cabinH = model === 'cruiser' ? 0.68 : 0.56;
  const cabinCenterY = 0.56 + bodyH / 2 + cabinH / 2 - 0.04;
  const cabinZ = model === 'coupe' ? -0.24 : -0.1;

  // Roof cap
  const roof = new THREE.Mesh(
    new THREE.BoxGeometry(width - 0.3, 0.1, cabinLen * 0.72),
    bodyMat
  );
  roof.position.set(0, cabinCenterY + cabinH / 2 - 0.03, cabinZ - 0.05);
  roof.castShadow = true;
  cabin.add(roof);

  // Sloped windshield + rear glass + side greenhouse
  const glass = new THREE.Mesh(
    new THREE.BoxGeometry(width - 0.22, cabinH - 0.08, cabinLen),
    glassMat
  );
  glass.position.set(0, cabinCenterY, cabinZ);
  cabin.add(glass);

  // A, B, C Pillars
  const pillarGeo = new THREE.BoxGeometry(0.08, cabinH + 0.02, 0.1);
  [-1, 1].forEach((side) => {
    const px = side * (width / 2 - 0.14);
    const pFront = new THREE.Mesh(pillarGeo, trimMat);
    pFront.position.set(px, cabinCenterY, cabinZ + cabinLen / 2 - 0.12);
    pFront.rotation.x = -0.35;
    cabin.add(pFront);

    const pRear = new THREE.Mesh(pillarGeo, trimMat);
    pRear.position.set(px, cabinCenterY, cabinZ - cabinLen / 2 + 0.12);
    pRear.rotation.x = 0.35;
    cabin.add(pRear);
  });

  group.add(cabin);

  // 4. First-person Cockpit Dashboard & Steering Wheel (visible only when local driver is in FP!)
  const cockpitGroup = new THREE.Group();
  cockpitGroup.visible = false;

  const dash = new THREE.Mesh(new THREE.BoxGeometry(width - 0.28, 0.24, 0.46), trimMat);
  dash.position.set(0, 0.96, 0.56);
  cockpitGroup.add(dash);

  const cowl = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.14, 0.26), tireMat);
  cowl.position.set(0, 1.1, 0.54);
  cockpitGroup.add(cowl);

  // Glowing instrument gauge dials
  const dialMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
  [-0.1, 0.1].forEach((dx) => {
    const dial = new THREE.Mesh(new THREE.CircleGeometry(0.045, 14), dialMat);
    dial.position.set(dx, 1.1, 0.405);
    dial.rotation.y = Math.PI;
    cockpitGroup.add(dial);
  });

  // Slim A-pillars for authentic cockpit framing
  [-0.78, 0.78].forEach((ax) => {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.52, 0.06), trimMat);
    pillar.position.set(ax, 1.32, 0.48);
    pillar.rotation.x = -0.45;
    cockpitGroup.add(pillar);
  });

  const steeringWheelPivot = new THREE.Group();
  steeringWheelPivot.position.set(0, 1.11, 0.36);
  steeringWheelPivot.rotation.x = -0.35;

  const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.022, 10, 24), tireMat);
  steeringWheelPivot.add(wheelRim);

  const spokeH = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.028, 0.02), chromeMat);
  steeringWheelPivot.add(spokeH);

  const spokeV = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.14, 0.02), chromeMat);
  spokeV.position.set(0, -0.07, 0);
  steeringWheelPivot.add(spokeV);

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.03, 12), bodyMat);
  hub.rotation.x = Math.PI / 2;
  steeringWheelPivot.add(hub);

  cockpitGroup.add(steeringWheelPivot);
  group.add(cockpitGroup);

  // 5. Model-specific Hero Details
  let roofSign: THREE.Object3D | null = null;
  if (model === 'coupe') {
    const wing = new THREE.Mesh(new THREE.BoxGeometry(width - 0.08, 0.07, 0.34), trimMat);
    wing.position.set(0, 1.14, -length / 2 + 0.22);
    group.add(wing);
    [-0.56, 0.56].forEach((sx) => {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.24, 0.16), trimMat);
      strut.position.set(sx, 0.99, -length / 2 + 0.22);
      group.add(strut);
    });
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.02, length * 0.36),
      accentBodyMat
    );
    stripe.position.set(0, 0.56 + bodyH / 2 + hoodH / 2 + 0.025, length * 0.28);
    stripe.rotation.x = 0.05;
    group.add(stripe);
  } else if (model === 'muscle') {
    const blower = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.16, 0.56), chromeMat);
    blower.position.set(0, 0.56 + bodyH / 2 + 0.14, length * 0.24);
    group.add(blower);
    const intake = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.09, 0.12), taillightMat);
    intake.position.set(0, 0.56 + bodyH / 2 + 0.18, length * 0.24 + 0.26);
    group.add(intake);
  } else if (model === 'taxi') {
    const signGroup = new THREE.Group();
    const signBase = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.22, 0.32), headlightMat);
    signBase.position.set(0, cabinCenterY + cabinH / 2 + 0.13, cabinZ);
    signGroup.add(signBase);
    cabin.add(signGroup);
    roofSign = signGroup;
  } else if (model === 'cruiser') {
    const pushBar = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.38, 0.14), chromeMat);
    pushBar.position.set(0, 0.52, length / 2 + 0.14);
    group.add(pushBar);

    const barGroup = new THREE.Group();
    const redPod = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.12, 0.22), taillightMat);
    redPod.position.set(-0.24, cabinCenterY + cabinH / 2 + 0.09, cabinZ + 0.1);
    const blueMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 2.0,
    });
    const bluePod = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.12, 0.22), blueMat);
    bluePod.position.set(0.24, cabinCenterY + cabinH / 2 + 0.09, cabinZ + 0.1);
    barGroup.add(redPod, bluePod);
    cabin.add(barGroup);
    roofSign = barGroup;
  }

  // 6. Dual Headlights & Taillights
  const lightGeo = new THREE.BoxGeometry(0.36, 0.14, 0.08);
  [-0.64, 0.64].forEach((lx) => {
    const hl = new THREE.Mesh(lightGeo, headlightMat);
    hl.position.set(lx, 0.58, length / 2 + 0.02);
    group.add(hl);

    const tl = new THREE.Mesh(lightGeo, taillightMat);
    tl.position.set(lx, 0.58, -length / 2 - 0.02);
    group.add(tl);
  });

  // 7. 4 Multi-Spoke Wheels
  const wheelGeo = new THREE.CylinderGeometry(0.37, 0.37, 0.27, 20);
  wheelGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(0.23, 0.23, 0.285, 14);
  rimGeo.rotateZ(Math.PI / 2);
  const hubCapGeo = new THREE.CylinderGeometry(0.09, 0.09, 0.3, 10);
  hubCapGeo.rotateZ(Math.PI / 2);

  const wheels: THREE.Mesh[] = [];
  const frontLeftPivot = new THREE.Group();
  const frontRightPivot = new THREE.Group();

  const wheelOffsets: { x: number; z: number; pivot?: THREE.Group }[] = [
    { x: -width / 2 + 0.02, z: length / 2 - 0.68, pivot: frontLeftPivot },
    { x: width / 2 - 0.02, z: length / 2 - 0.68, pivot: frontRightPivot },
    { x: -width / 2 + 0.02, z: -length / 2 + 0.68 },
    { x: width / 2 - 0.02, z: -length / 2 + 0.68 },
  ];

  for (const wo of wheelOffsets) {
    const wheel = new THREE.Mesh(wheelGeo, tireMat);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    const hubCap = new THREE.Mesh(hubCapGeo, bodyMat);
    wheel.add(rim, hubCap);
    wheel.castShadow = true;
    wheels.push(wheel);

    if (wo.pivot) {
      wo.pivot.position.set(wo.x, 0.37, wo.z);
      wo.pivot.add(wheel);
      group.add(wo.pivot);
    } else {
      wheel.position.set(wo.x, 0.37, wo.z);
      group.add(wheel);
    }
  }

  return {
    group,
    wheels,
    frontLeftPivot,
    frontRightPivot,
    cabin,
    glass,
    roofSign,
    cockpitGroup,
    steeringWheelPivot,
  };
}

export function createPickupMesh(kind: PickupKind): THREE.Group {
  const group = new THREE.Group();

  if (kind === 'crate') {
    const coreMat = new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.1,
      roughness: 0.18,
      metalness: 0.6,
    });
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      roughness: 0.4,
      metalness: 0.85,
    });
    const box = new THREE.Mesh(new THREE.BoxGeometry(1.08, 1.08, 1.08), coreMat);
    box.position.y = 0.92;
    group.add(box);

    const band1 = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.18, 1.18), frameMat);
    band1.position.y = 0.92;
    group.add(band1);

    const ringGeo = new THREE.RingGeometry(0.95, 1.16, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.06;
    group.add(ring);
  } else if (kind === 'briefcase') {
    const caseMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x059669,
      emissiveIntensity: 0.65,
      roughness: 0.28,
      metalness: 0.55,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xfde68a,
      metalness: 0.88,
      roughness: 0.18,
    });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.66, 0.34), caseMat);
    mesh.position.y = 0.86;
    group.add(mesh);

    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.12), goldMat);
    handle.position.y = 1.24;
    group.add(handle);

    [-0.32, 0.32].forEach((cx) => {
      const clasp = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.14, 0.38), goldMat);
      clasp.position.set(cx, 1.05, 0);
      group.add(clasp);
    });
  } else {
    const coinMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xd97706,
      emissiveIntensity: 0.55,
      roughness: 0.2,
      metalness: 0.86,
    });
    const rimMat = new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      roughness: 0.15,
      metalness: 0.9,
    });
    const coinGeo = new THREE.CylinderGeometry(0.52, 0.52, 0.16, 22);
    coinGeo.rotateX(Math.PI / 2);
    const coin = new THREE.Mesh(coinGeo, coinMat);
    coin.position.y = 0.8;
    group.add(coin);

    const innerGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.19, 16);
    innerGeo.rotateX(Math.PI / 2);
    const inner = new THREE.Mesh(innerGeo, rimMat);
    inner.position.y = 0.8;
    group.add(inner);
  }

  return group;
}

const THEME_ATMOSPHERE: Record<
  MapThemeId,
  {
    skyTop: string;
    skyMid: string;
    skyHorizon: string;
    fogColor: number;
    sunColor: number;
    sunPos: [number, number, number];
  }
> = {
  budapest: {
    skyTop: '#0F1D3A',
    skyMid: '#2B426B',
    skyHorizon: '#EC8D52',
    fogColor: 0x2a3954,
    sunColor: 0xfdba74,
    sunPos: [140, 48, -160],
  },
  downtown: {
    skyTop: '#081124',
    skyMid: '#162847',
    skyHorizon: '#2D527C',
    fogColor: 0x162238,
    sunColor: 0xe0f2fe,
    sunPos: [-120, 75, -140],
  },
  coast: {
    skyTop: '#114A78',
    skyMid: '#2D85BF',
    skyHorizon: '#FCD074',
    fogColor: 0x45799e,
    sunColor: 0xfef08a,
    sunPos: [130, 56, -150],
  },
  harbor: {
    skyTop: '#0D1524',
    skyMid: '#1F2F44',
    skyHorizon: '#7F5943',
    fogColor: 0x1c2838,
    sunColor: 0xf59e0b,
    sunPos: [-140, 42, -130],
  },
};

export function buildCityEnvironment(
  scene: THREE.Scene,
  maxAnisotropy: number,
  world: WorldDefinition
): CityEnvironmentHandle {
  const disposables: { dispose: () => void }[] = [];
  const worldGroup = new THREE.Group();
  scene.add(worldGroup);

  const atmo = THEME_ATMOSPHERE[world.theme];
  scene.background = new THREE.Color(atmo.fogColor);
  scene.fog = new THREE.FogExp2(atmo.fogColor, world.theme === 'coast' ? 0.0032 : 0.0042);

  // 1. Gradient Sky Dome + Glowing Sun/Moon Orb
  const skyGeo = new THREE.SphereGeometry(420, 28, 18);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(atmo.skyTop) },
      midColor: { value: new THREE.Color(atmo.skyMid) },
      horizonColor: { value: new THREE.Color(atmo.skyHorizon) },
    },
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      varying vec3 vWorldPos;
      void main() {
        float h = clamp(normalize(vWorldPos).y, 0.0, 1.0);
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.25, h));
        col = mix(col, topColor, smoothstep(0.25, 0.85, h));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  worldGroup.add(skyDome);
  disposables.push(skyGeo, skyMat);

  const sunGeo = new THREE.SphereGeometry(14, 20, 16);
  const sunMat = new THREE.MeshBasicMaterial({ color: atmo.sunColor, fog: false });
  const sunOrb = new THREE.Mesh(sunGeo, sunMat);
  sunOrb.position.set(...atmo.sunPos);
  worldGroup.add(sunOrb);
  disposables.push(sunGeo, sunMat);

  // 2. Animated Ocean & Danube Water Plane (full PBR ripple normal + caustics)
  const waterPbr = createWaterPbr(world.theme, maxAnisotropy);
  const oceanGeo = new THREE.PlaneGeometry(920, 920);
  oceanGeo.rotateX(-Math.PI / 2);
  const oceanMat = new THREE.MeshStandardMaterial({
    map: waterPbr.map,
    normalMap: waterPbr.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: waterPbr.roughnessMap,
    roughness: 0.72,
    metalness: 0.68,
  });
  const ocean = new THREE.Mesh(oceanGeo, oceanMat);
  ocean.position.y = -0.46;
  worldGroup.add(ocean);
  disposables.push(waterPbr, oceanGeo, oceanMat);

  // 3. Island Ground & River Embankments (full PBR cobblestones / travertine / concrete)
  const groundPbr = createGroundSurfacePbr(world.theme, maxAnisotropy);
  const islandMat = new THREE.MeshStandardMaterial({
    map: groundPbr.map,
    normalMap: groundPbr.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: groundPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.08,
  });
  const stoneWallPbr = createStoneWallPbr(
    maxAnisotropy,
    world.theme === 'budapest' ? '#D6CFC2' : '#CBD5E1'
  );
  disposables.push(groundPbr, islandMat, stoneWallPbr);

  const outerPad = WORLD_HALF_EXTENT + 4;
  if (world.river) {
    const r = world.river;
    const westWidth = r.xMin - -outerPad;
    const westCenter = (-outerPad + r.xMin) / 2;
    const eastWidth = outerPad - r.xMax;
    const eastCenter = (r.xMax + outerPad) / 2;

    const westGeo = new THREE.BoxGeometry(westWidth, 0.6, outerPad * 2);
    const westSlab = new THREE.Mesh(westGeo, islandMat);
    westSlab.position.set(westCenter, -0.3, 0);
    westSlab.receiveShadow = true;
    worldGroup.add(westSlab);

    const eastGeo = new THREE.BoxGeometry(eastWidth, 0.6, outerPad * 2);
    const eastSlab = new THREE.Mesh(eastGeo, islandMat);
    eastSlab.position.set(eastCenter, -0.3, 0);
    eastSlab.receiveShadow = true;
    worldGroup.add(eastSlab);
    disposables.push(westGeo, eastGeo);

    // Carved Limestone Danube Embankments (Rakpart walls) + Parapets between bridges
    const stoneMat = new THREE.MeshStandardMaterial({
      map: stoneWallPbr.map,
      normalMap: stoneWallPbr.normalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: stoneWallPbr.roughnessMap,
      roughness: 1.0,
      metalness: 0.06,
    });
    const railMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.42, metalness: 0.72 });
    disposables.push(stoneMat, railMat);

    // Embankment segments avoiding bridge openings
    const sortedBridges = [...r.bridgeCentersZ].sort((a, b) => a - b);
    const segments: [number, number][] = [];
    let cur = -outerPad;
    for (const bz of sortedBridges) {
      const gapMin = bz - r.bridgeHalfWidth;
      const gapMax = bz + r.bridgeHalfWidth;
      if (gapMin > cur) segments.push([cur, gapMin]);
      cur = gapMax;
    }
    if (cur < outerPad) segments.push([cur, outerPad]);

    for (const [zStart, zEnd] of segments) {
      const segLen = zEnd - zStart;
      const zMid = (zStart + zEnd) / 2;
      const wallGeo = new THREE.BoxGeometry(0.65, 1.0, segLen);
      const railGeo = new THREE.BoxGeometry(0.25, 0.25, segLen);

      [r.xMin - 0.3, r.xMax + 0.3].forEach((wx) => {
        const wall = new THREE.Mesh(wallGeo, stoneMat);
        wall.position.set(wx, -0.05, zMid);
        wall.castShadow = true;
        wall.receiveShadow = true;
        worldGroup.add(wall);

        const rail = new THREE.Mesh(railGeo, railMat);
        rail.position.set(wx, 0.55, zMid);
        worldGroup.add(rail);
      });
      disposables.push(wallGeo, railGeo);
    }

    // 3 Bridges across the Danube (Center z=0 is ornate Chain Bridge / Lánchíd!)
    const bridgeSpan = r.xMax - r.xMin + 1.2;
    const bridgeCenter = (r.xMin + r.xMax) / 2;
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.75 });
    const chainMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.78, roughness: 0.32 });
    const lanternMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xf59e0b,
      emissiveIntensity: 1.8,
    });
    disposables.push(deckMat, chainMat, lanternMat);

    for (const bz of r.bridgeCentersZ) {
      const deckGeo = new THREE.BoxGeometry(bridgeSpan, 0.58, r.bridgeHalfWidth * 2);
      const deck = new THREE.Mesh(deckGeo, deckMat);
      deck.position.set(bridgeCenter, -0.29, bz);
      deck.receiveShadow = true;
      worldGroup.add(deck);
      disposables.push(deckGeo);

      // Bridge side stone/iron railings
      const sideRailGeo = new THREE.BoxGeometry(bridgeSpan, 0.65, 0.35);
      [-r.bridgeHalfWidth + 0.22, r.bridgeHalfWidth - 0.22].forEach((rz) => {
        const sr = new THREE.Mesh(sideRailGeo, bz === 0 ? stoneMat : railMat);
        sr.position.set(bridgeCenter, 0.32, bz + rz);
        sr.castShadow = true;
        worldGroup.add(sr);
      });
      disposables.push(sideRailGeo);

      if (bz === 0) {
        // Iconic Lánchíd Triumphal Stone Pylons & Suspension Chains
        const pylonXs = [r.xMin + 4.8, r.xMax - 4.8];
        const pylonGeo = new THREE.BoxGeometry(1.7, 7.6, 1.5);
        const capGeo = new THREE.BoxGeometry(2.1, 0.6, 1.9);
        const archTopGeo = new THREE.BoxGeometry(1.5, 1.4, r.bridgeHalfWidth * 2 - 0.5);

        for (const px of pylonXs) {
          [-r.bridgeHalfWidth + 0.75, r.bridgeHalfWidth - 0.75].forEach((pz) => {
            const pylon = new THREE.Mesh(pylonGeo, stoneMat);
            pylon.position.set(px, 3.8, bz + pz);
            pylon.castShadow = true;
            worldGroup.add(pylon);

            const cap = new THREE.Mesh(capGeo, stoneMat);
            cap.position.set(px, 7.8, bz + pz);
            worldGroup.add(cap);
          });

          // High stone arch beam connecting the pair of pylons over the road
          const archTop = new THREE.Mesh(archTopGeo, stoneMat);
          archTop.position.set(px, 6.7, bz);
          archTop.castShadow = true;
          worldGroup.add(archTop);
        }

        // Suspension chains + warm bridge lanterns
        const chainSpanGeo = new THREE.CylinderGeometry(0.11, 0.11, bridgeSpan * 0.62, 8);
        chainSpanGeo.rotateZ(Math.PI / 2);
        const sideChainGeo = new THREE.CylinderGeometry(0.11, 0.11, 8.2, 8);
        sideChainGeo.rotateZ(Math.PI / 2);

        [-r.bridgeHalfWidth + 0.75, r.bridgeHalfWidth - 0.75].forEach((pz) => {
          const midChain = new THREE.Mesh(chainSpanGeo, chainMat);
          midChain.position.set(bridgeCenter, 5.1, bz + pz);
          worldGroup.add(midChain);

          const westCable = new THREE.Mesh(sideChainGeo, chainMat);
          westCable.position.set(r.xMin + 1.8, 3.9, bz + pz);
          westCable.rotation.z = 0.62;
          worldGroup.add(westCable);

          const eastCable = new THREE.Mesh(sideChainGeo, chainMat);
          eastCable.position.set(r.xMax - 1.8, 3.9, bz + pz);
          eastCable.rotation.z = -0.62;
          worldGroup.add(eastCable);

          // Bridge lamps
          [r.xMin + 1.5, bridgeCenter, r.xMax - 1.5].forEach((lx) => {
            const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 10), lanternMat);
            lamp.position.set(lx, 1.35, bz + pz);
            worldGroup.add(lamp);
          });
        });

        disposables.push(pylonGeo, capGeo, archTopGeo, chainSpanGeo, sideChainGeo);
      }
    }
  } else {
    const islandGeo = new THREE.BoxGeometry(outerPad * 2, 0.6, outerPad * 2);
    const island = new THREE.Mesh(islandGeo, islandMat);
    island.position.y = -0.3;
    island.receiveShadow = true;
    worldGroup.add(island);
    disposables.push(islandGeo);

    // Coastal sandy beach perimeter border for Coast map
    if (world.theme === 'coast') {
      const sandMat = new THREE.MeshStandardMaterial({ color: 0xf6d58e, roughness: 0.92 });
      const sandGeo = new THREE.BoxGeometry(outerPad * 2 + 8, 0.34, outerPad * 2 + 8);
      const sand = new THREE.Mesh(sandGeo, sandMat);
      sand.position.y = -0.38;
      sand.receiveShadow = true;
      worldGroup.add(sand);
      disposables.push(sandMat, sandGeo);
    }
  }

  // 4. Asphalt Road Grid + Crosswalks + Center Dashes (Full PBR asphalt with tar cracks & tire wear)
  const asphaltPbr = createAsphaltPbr(maxAnisotropy);
  const roadMat = new THREE.MeshStandardMaterial({
    map: asphaltPbr.map,
    normalMap: asphaltPbr.normalMap,
    normalScale: new THREE.Vector2(1.05, 1.05),
    roughnessMap: asphaltPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.08,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });
  disposables.push(asphaltPbr, roadMat);

  const roadLen = WORLD_HALF_EXTENT * 2;
  const roadNSGeo = new THREE.PlaneGeometry(ROAD_WIDTH, roadLen);
  roadNSGeo.rotateX(-Math.PI / 2);
  const roadEWGeo = new THREE.PlaneGeometry(roadLen, ROAD_WIDTH);
  roadEWGeo.rotateX(-Math.PI / 2);
  disposables.push(roadNSGeo, roadEWGeo);

  for (const c of ROAD_CENTERS) {
    const rNS = new THREE.Mesh(roadNSGeo, roadMat);
    rNS.position.set(c, 0.02, 0);
    rNS.receiveShadow = true;
    worldGroup.add(rNS);

    const rEW = new THREE.Mesh(roadEWGeo, roadMat);
    rEW.position.set(0, 0.025, c);
    rEW.receiveShadow = true;
    worldGroup.add(rEW);
  }

  // Road Center Dashes + Zebra Crosswalks (Instanced)
  const dashGeo = new THREE.PlaneGeometry(0.34, 3.6);
  dashGeo.rotateX(-Math.PI / 2);
  const dashMat = new THREE.MeshBasicMaterial({
    color: world.theme === 'coast' ? 0xfef3c7 : 0xfde68a,
  });
  const dashPositions: { x: number; z: number; rotY: number }[] = [];
  for (const c of ROAD_CENTERS) {
    for (let pos = -96; pos <= 96; pos += 9) {
      if (Math.abs(pos) < 11 || Math.abs(Math.abs(pos) - 56) < 11) continue;
      dashPositions.push({ x: c, z: pos, rotY: 0 });
      dashPositions.push({ x: pos, z: c, rotY: Math.PI / 2 });
    }
  }
  const dashMesh = new THREE.InstancedMesh(dashGeo, dashMat, dashPositions.length);
  const dummy = new THREE.Object3D();
  dashPositions.forEach((dp, idx) => {
    dummy.position.set(dp.x, 0.04, dp.z);
    dummy.rotation.set(0, dp.rotY, 0);
    dummy.updateMatrix();
    dashMesh.setMatrixAt(idx, dummy.matrix);
  });
  dashMesh.instanceMatrix.needsUpdate = true;
  dashMesh.computeBoundingSphere();
  worldGroup.add(dashMesh);
  disposables.push(dashGeo, dashMat);

  // Zebra Crosswalks at intersections
  const zebraGeo = new THREE.PlaneGeometry(0.7, 2.5);
  zebraGeo.rotateX(-Math.PI / 2);
  const zebraMat = new THREE.MeshBasicMaterial({ color: 0xe2e8f0 });
  const zebraPositions: { x: number; z: number; rotY: number }[] = [];
  for (const rx of ROAD_CENTERS) {
    for (const rz of ROAD_CENTERS) {
      for (const stripe of [-5.2, -2.6, 0, 2.6, 5.2]) {
        zebraPositions.push({ x: rx + stripe, z: rz - 9.8, rotY: 0 });
        zebraPositions.push({ x: rx + stripe, z: rz + 9.8, rotY: 0 });
        zebraPositions.push({ x: rx - 9.8, z: rz + stripe, rotY: Math.PI / 2 });
        zebraPositions.push({ x: rx + 9.8, z: rz + stripe, rotY: Math.PI / 2 });
      }
    }
  }
  const zebraMesh = new THREE.InstancedMesh(zebraGeo, zebraMat, zebraPositions.length);
  zebraPositions.forEach((zp, idx) => {
    dummy.position.set(zp.x, 0.042, zp.z);
    dummy.rotation.set(0, zp.rotY, 0);
    dummy.updateMatrix();
    zebraMesh.setMatrixAt(idx, dummy.matrix);
  });
  zebraMesh.instanceMatrix.needsUpdate = true;
  zebraMesh.computeBoundingSphere();
  worldGroup.add(zebraMesh);
  disposables.push(zebraGeo, zebraMat);

  // 4b. Raised 3D Sidewalk Slabs + Beveled 3D Granite Curbstones (Padka) + Gutter Drains
  const sidewalkTilePbr = createGroundSurfacePbr(world.theme, maxAnisotropy, 1, 1);
  const sidewalkSlabMat = new THREE.MeshStandardMaterial({
    map: sidewalkTilePbr.map,
    normalMap: sidewalkTilePbr.normalMap,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: sidewalkTilePbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.08,
  });
  const curbPbr = createCurbStonePbr(maxAnisotropy, world.theme);
  const curbMat = new THREE.MeshStandardMaterial({
    map: curbPbr.map,
    normalMap: curbPbr.normalMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughnessMap: curbPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.1,
  });
  const curbTopBevelMat = new THREE.MeshStandardMaterial({
    color: world.theme === 'budapest' ? 0xd2cbc0 : world.theme === 'coast' ? 0xe9ddc4 : 0x94a3b8,
    roughness: 0.72,
    metalness: 0.08,
  });
  const gutterDrainMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.55,
    metalness: 0.78,
  });
  disposables.push(
    sidewalkTilePbr,
    sidewalkSlabMat,
    curbPbr,
    curbMat,
    curbTopBevelMat,
    gutterDrainMat
  );

  const scaleBoxUvs = (geo: THREE.BoxGeometry, w: number, h: number, d: number, tileU: number, tileV: number) => {
    const uv = geo.attributes.uv;
    const norm = geo.attributes.normal;
    for (let i = 0; i < uv.count; i++) {
      const nx = Math.abs(norm.getX(i));
      const ny = Math.abs(norm.getY(i));
      const u = uv.getX(i);
      const v = uv.getY(i);
      if (ny > 0.5) {
        uv.setXY(i, (u * w) / tileU, (v * d) / tileV);
      } else if (nx > 0.5) {
        uv.setXY(i, (u * d) / tileU, (v * h) / tileV);
      } else {
        uv.setXY(i, (u * w) / tileU, (v * h) / tileV);
      }
    }
    uv.needsUpdate = true;
  };

  const rawIntervals: [number, number][] = [
    [-outerPad, -64],
    [-48, -8],
    [8, 48],
    [64, outerPad],
  ];
  const xSpans: [number, number][] = [];
  for (const [x0, x1] of rawIntervals) {
    if (world.river) {
      const rMin = world.river.xMin;
      const rMax = world.river.xMax;
      if (x1 <= rMin || x0 >= rMax) {
        xSpans.push([x0, x1]);
      } else {
        if (x0 < rMin - 0.5) xSpans.push([x0, rMin]);
        if (x1 > rMax + 0.5) xSpans.push([rMax, x1]);
      }
    } else {
      xSpans.push([x0, x1]);
    }
  }

  const roadEdgeMin = new Set([-48, 8, 64]);
  const roadEdgeMax = new Set([-64, -8, 48]);
  const drainPositions: { x: number; z: number; rotY: number }[] = [];
  const curbWidth = 0.36;
  const curbHeight = CURB_HEIGHT + 0.02;

  for (const [x0, x1] of xSpans) {
    const bw = x1 - x0;
    const cx = (x0 + x1) / 2;
    for (const [z0, z1] of rawIntervals) {
      const bd = z1 - z0;
      const cz = (z0 + z1) / 2;
      if (bw < 1 || bd < 1) continue;

      // Raised 3D sidewalk paving slab
      const slabGeo = new THREE.BoxGeometry(bw, CURB_HEIGHT, bd);
      scaleBoxUvs(slabGeo, bw, CURB_HEIGHT, bd, 6.2, 6.2);
      const slab = new THREE.Mesh(slabGeo, sidewalkSlabMat);
      slab.position.set(cx, CURB_HEIGHT / 2, cz);
      slab.receiveShadow = true;
      slab.castShadow = true;
      worldGroup.add(slab);
      disposables.push(slabGeo);

      const addCurbRunX = (edgeZ: number, insetSign: number) => {
        const curbZ = edgeZ + insetSign * (curbWidth / 2);
        const kGeo = new THREE.BoxGeometry(bw, curbHeight, curbWidth);
        scaleBoxUvs(kGeo, bw, curbHeight, curbWidth, 2.4, 0.35);
        const kMesh = new THREE.Mesh(kGeo, curbMat);
        kMesh.position.set(cx, curbHeight / 2, curbZ);
        kMesh.castShadow = true;
        kMesh.receiveShadow = true;
        worldGroup.add(kMesh);

        const lipGeo = new THREE.BoxGeometry(bw - 0.04, 0.026, curbWidth * 0.64);
        const lipMesh = new THREE.Mesh(lipGeo, curbTopBevelMat);
        lipMesh.position.set(cx, curbHeight + 0.011, curbZ + insetSign * 0.03);
        lipMesh.receiveShadow = true;
        worldGroup.add(lipMesh);
        disposables.push(kGeo, lipGeo);

        // Gutter storm drains along the road side of the curb
        for (let dx = x0 + 8; dx <= x1 - 8; dx += 18) {
          drainPositions.push({ x: dx, z: edgeZ - insetSign * 0.34, rotY: 0 });
        }
      };

      const addCurbRunZ = (edgeX: number, insetSign: number) => {
        const curbX = edgeX + insetSign * (curbWidth / 2);
        const kGeo = new THREE.BoxGeometry(curbWidth, curbHeight, bd);
        scaleBoxUvs(kGeo, curbWidth, curbHeight, bd, 2.4, 0.35);
        const kMesh = new THREE.Mesh(kGeo, curbMat);
        kMesh.position.set(curbX, curbHeight / 2, cz);
        kMesh.castShadow = true;
        kMesh.receiveShadow = true;
        worldGroup.add(kMesh);

        const lipGeo = new THREE.BoxGeometry(curbWidth * 0.64, 0.026, bd - 0.04);
        const lipMesh = new THREE.Mesh(lipGeo, curbTopBevelMat);
        lipMesh.position.set(curbX + insetSign * 0.03, curbHeight + 0.011, cz);
        lipMesh.receiveShadow = true;
        worldGroup.add(lipMesh);
        disposables.push(kGeo, lipGeo);

        for (let dz = z0 + 8; dz <= z1 - 8; dz += 18) {
          drainPositions.push({ x: edgeX - insetSign * 0.34, z: dz, rotY: Math.PI / 2 });
        }
      };

      if (roadEdgeMin.has(z0)) addCurbRunX(z0, 1);
      if (roadEdgeMax.has(z1)) addCurbRunX(z1, -1);
      if (roadEdgeMin.has(x0)) addCurbRunZ(x0, 1);
      if (roadEdgeMax.has(x1)) addCurbRunZ(x1, -1);
    }
  }

  if (drainPositions.length > 0) {
    const drainGeo = new THREE.BoxGeometry(0.76, 0.035, 0.42);
    const drainMesh = new THREE.InstancedMesh(drainGeo, gutterDrainMat, drainPositions.length);
    drainPositions.forEach((dp, idx) => {
      dummy.position.set(dp.x, 0.032, dp.z);
      dummy.rotation.set(0, dp.rotY, 0);
      dummy.updateMatrix();
      drainMesh.setMatrixAt(idx, dummy.matrix);
    });
    drainMesh.instanceMatrix.needsUpdate = true;
    drainMesh.computeBoundingSphere();
    worldGroup.add(drainMesh);
    disposables.push(drainGeo);
  }

  // 4c. Drivable 3D Steel-and-Concrete Stunt Ramps
  const ramps = getWorldRamps(world);
  if (ramps.length > 0) {
    const rampPbr = createRampSurfacePbr(maxAnisotropy);
    const rampDeckMat = new THREE.MeshStandardMaterial({
      map: rampPbr.map,
      normalMap: rampPbr.normalMap,
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughnessMap: rampPbr.roughnessMap,
      roughness: 1.0,
      metalness: 0.48,
    });
    const rampSteelMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.48,
      metalness: 0.72,
    });
    const rampHazardMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      roughness: 0.35,
      metalness: 0.35,
    });
    disposables.push(rampPbr, rampDeckMat, rampSteelMat, rampHazardMat);

    for (const ramp of ramps) {
      const rGroup = new THREE.Group();
      rGroup.position.set(ramp.x, 0, ramp.z);
      rGroup.rotation.y = ramp.yaw;

      const slopeLen = Math.hypot(ramp.length, ramp.height);
      const slopeAngle = Math.atan2(ramp.height, ramp.length);
      const deckThickness = 0.16;

      // Sloped drive deck (+Z local is uphill from y=0 to y=ramp.height)
      const deckGeo = new THREE.BoxGeometry(ramp.width, deckThickness, slopeLen);
      const deck = new THREE.Mesh(deckGeo, rampDeckMat);
      deck.position.set(0, ramp.height / 2 - deckThickness * 0.46, 0);
      deck.rotation.x = -slopeAngle;
      deck.castShadow = true;
      deck.receiveShadow = true;
      rGroup.add(deck);
      disposables.push(deckGeo);

      // Raised safety side rails along sloped deck
      const railGeo = new THREE.BoxGeometry(0.16, 0.22, slopeLen);
      [-ramp.width / 2 + 0.08, ramp.width / 2 - 0.08].forEach((rx) => {
        const rail = new THREE.Mesh(railGeo, rampHazardMat);
        rail.position.set(rx, ramp.height / 2 + 0.06, 0);
        rail.rotation.x = -slopeAngle;
        rail.castShadow = true;
        rGroup.add(rail);
      });
      disposables.push(railGeo);

      // Solid triangular side cheek plates (exact right-triangle profile)
      const sideShape = new THREE.Shape();
      sideShape.moveTo(-ramp.length / 2, 0);
      sideShape.lineTo(ramp.length / 2, 0);
      sideShape.lineTo(ramp.length / 2, ramp.height);
      sideShape.closePath();
      const sideGeo = new THREE.ExtrudeGeometry(sideShape, { depth: 0.14, bevelEnabled: false });
      sideGeo.rotateY(-Math.PI / 2);
      [-ramp.width / 2 + 0.14, ramp.width / 2].forEach((sx) => {
        const cheek = new THREE.Mesh(sideGeo, rampSteelMat);
        cheek.position.set(sx, 0, 0);
        cheek.castShadow = true;
        cheek.receiveShadow = true;
        rGroup.add(cheek);
      });
      disposables.push(sideGeo);

      // Rear steel bulkhead & center support pillar
      const backGeo = new THREE.BoxGeometry(ramp.width - 0.1, ramp.height, 0.24);
      const backWall = new THREE.Mesh(backGeo, rampSteelMat);
      backWall.position.set(0, ramp.height / 2, ramp.length / 2 - 0.12);
      backWall.castShadow = true;
      backWall.receiveShadow = true;
      rGroup.add(backWall);

      const midPillarGeo = new THREE.BoxGeometry(0.28, ramp.height * 0.5, 0.28);
      [-ramp.width * 0.26, ramp.width * 0.26].forEach((px) => {
        const pillar = new THREE.Mesh(midPillarGeo, rampSteelMat);
        pillar.position.set(px, ramp.height * 0.25, 0);
        rGroup.add(pillar);
      });
      disposables.push(backGeo, midPillarGeo);

      worldGroup.add(rGroup);
    }
  }

  // 5. Central Plaza Landmark
  if (world.plaza) {
    const pl = world.plaza;
    const plazaRingGeo = new THREE.CylinderGeometry(pl.radius - 0.6, pl.radius, 0.45, 28);
    const plazaRingMat = new THREE.MeshStandardMaterial({
      map: stoneWallPbr.map,
      normalMap: stoneWallPbr.normalMap,
      normalScale: new THREE.Vector2(0.9, 0.9),
      roughnessMap: stoneWallPbr.roughnessMap,
      color: world.theme === 'budapest' ? 0xf5efe4 : 0x64748b,
      roughness: 1.0,
    });
    const plazaRing = new THREE.Mesh(plazaRingGeo, plazaRingMat);
    plazaRing.position.set(pl.x, 0.22, pl.z);
    plazaRing.receiveShadow = true;
    worldGroup.add(plazaRing);
    disposables.push(plazaRingGeo, plazaRingMat);

    if (world.theme === 'budapest') {
      // Hősök tere style Millennium Column + Golden Emblems + Colonnade steps
      const daisGeo = new THREE.CylinderGeometry(pl.radius * 0.48, pl.radius * 0.56, 0.7, 8);
      const dais = new THREE.Mesh(daisGeo, plazaRingMat);
      dais.position.set(pl.x, 0.72, pl.z);
      worldGroup.add(dais);

      const colGeo = new THREE.CylinderGeometry(0.42, 0.62, 6.2, 12);
      const colMat = new THREE.MeshStandardMaterial({ color: 0xf1ece1, roughness: 0.48 });
      const col = new THREE.Mesh(colGeo, colMat);
      col.position.set(pl.x, 4.1, pl.z);
      col.castShadow = true;
      worldGroup.add(col);

      const orbGeo = new THREE.OctahedronGeometry(0.75, 1);
      const orbMat = new THREE.MeshStandardMaterial({
        color: 0xfbbf24,
        metalness: 0.88,
        roughness: 0.18,
      });
      const orb = new THREE.Mesh(orbGeo, orbMat);
      orb.position.set(pl.x, 7.55, pl.z);
      orb.castShadow = true;
      worldGroup.add(orb);
      disposables.push(daisGeo, colGeo, colMat, orbGeo, orbMat);
    } else if (world.theme === 'coast') {
      // Resort Turquoise Fountain
      const poolGeo = new THREE.CylinderGeometry(pl.radius - 1.1, pl.radius - 1.1, 0.52, 24);
      const poolMat = new THREE.MeshStandardMaterial({
        color: 0x0ea5e9,
        emissive: 0x0284c7,
        emissiveIntensity: 0.35,
        roughness: 0.1,
        metalness: 0.5,
      });
      const pool = new THREE.Mesh(poolGeo, poolMat);
      pool.position.set(pl.x, 0.25, pl.z);
      worldGroup.add(pool);

      const spireGeo = new THREE.CylinderGeometry(0.35, 0.8, 3.2, 12);
      const spire = new THREE.Mesh(spireGeo, plazaRingMat);
      spire.position.set(pl.x, 1.8, pl.z);
      worldGroup.add(spire);
      disposables.push(poolGeo, poolMat, spireGeo);
    } else {
      const obeliskGeo = new THREE.CylinderGeometry(0.5, 1.3, 4.8, 6);
      const obeliskMat = new THREE.MeshStandardMaterial({
        color: world.theme === 'harbor' ? 0x38bdf8 : 0xf59e0b,
        metalness: 0.78,
        roughness: 0.22,
      });
      const obelisk = new THREE.Mesh(obeliskGeo, obeliskMat);
      obelisk.position.set(pl.x, 2.6, pl.z);
      obelisk.castShadow = true;
      worldGroup.add(obelisk);
      disposables.push(obeliskGeo, obeliskMat);
    }
  }

  // 6. Sculpted Composite Buildings (Modern / Historic / Dome / Hotel / Warehouse) with Full PBR Maps
  const helipadTex = createHelipadTexture(maxAnisotropy);
  const helipadMat = new THREE.MeshStandardMaterial({ map: helipadTex, roughness: 0.72 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.52, metalness: 0.42 });
  const hvacMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.62, metalness: 0.45 });
  const copperPbr = createRoofPbr('copper', maxAnisotropy);
  const copperDomeMat = new THREE.MeshStandardMaterial({
    map: copperPbr.map,
    normalMap: copperPbr.normalMap,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughnessMap: copperPbr.roughnessMap,
    metalness: 0.58,
    roughness: 1.0,
  });
  const terracottaPbr = createRoofPbr('terracotta', maxAnisotropy);
  const historicRoofMat = new THREE.MeshStandardMaterial({
    map: terracottaPbr.map,
    normalMap: terracottaPbr.normalMap,
    normalScale: new THREE.Vector2(1.15, 1.15),
    roughnessMap: terracottaPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.06,
  });
  const gravelPbr = createRoofPbr('gravel', maxAnisotropy);
  const flatRoofMat = new THREE.MeshStandardMaterial({
    map: gravelPbr.map,
    normalMap: gravelPbr.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: gravelPbr.roughnessMap,
    roughness: 1.0,
    metalness: 0.08,
  });
  disposables.push(
    helipadTex,
    helipadMat,
    trimMat,
    hvacMat,
    copperPbr,
    copperDomeMat,
    terracottaPbr,
    historicRoofMat,
    gravelPbr,
    flatRoofMat
  );

  for (const b of world.buildings) {
    const bKind = b.kind || 'modern';
    const facadePbr = createBuildingFacadePbr(b.bodyColor, b.accentColor, maxAnisotropy, bKind);
    const repX = Math.max(1, Math.round(b.width / 10));
    const repY = Math.max(1, Math.round(b.height / 14));
    facadePbr.map.repeat.set(repX, repY);
    facadePbr.normalMap.repeat.set(repX, repY);
    facadePbr.roughnessMap.repeat.set(repX, repY);

    const wallMat = new THREE.MeshStandardMaterial({
      map: facadePbr.map,
      normalMap: facadePbr.normalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughnessMap: facadePbr.roughnessMap,
      roughness: 1.0,
      metalness: bKind === 'modern' ? 0.36 : bKind === 'warehouse' ? 0.42 : 0.1,
    });
    const roofMat = bKind === 'historic' || bKind === 'dome' ? historicRoofMat : flatRoofMat;

    const bGroup = new THREE.Group();
    bGroup.position.set(b.x, 0, b.z);

    // Main Tower
    const towerGeo = new THREE.BoxGeometry(b.width, b.height, b.depth);
    const tower = new THREE.Mesh(towerGeo, [wallMat, wallMat, roofMat, roofMat, wallMat, wallMat]);
    tower.position.y = b.height / 2;
    tower.castShadow = true;
    tower.receiveShadow = true;
    bGroup.add(tower);

    // Architectural Base Plinth
    const plinthGeo = new THREE.BoxGeometry(b.width + 0.6, 1.4, b.depth + 0.6);
    const plinth = new THREE.Mesh(plinthGeo, trimMat);
    plinth.position.y = 0.7;
    bGroup.add(plinth);
    disposables.push(plinthGeo);

    // Parapet Crown
    const crownGeo = new THREE.BoxGeometry(b.width + 0.7, 0.75, b.depth + 0.7);
    const crown = new THREE.Mesh(crownGeo, bKind === 'dome' ? roofMat : trimMat);
    crown.position.y = b.height + 0.35;
    bGroup.add(crown);

    const accentGeo = new THREE.BoxGeometry(b.width + 0.78, 0.32, b.depth + 0.78);
    const accentMat = new THREE.MeshStandardMaterial({
      color: b.accentColor,
      emissive: b.accentColor,
      emissiveIntensity: bKind === 'historic' || bKind === 'dome' ? 0.35 : 0.85,
    });
    const accent = new THREE.Mesh(accentGeo, accentMat);
    accent.position.y = b.height - 0.85;
    bGroup.add(accent);

    if (bKind === 'dome') {
      // Budapest Parliament / Basilica Ribbed Dome + Spire + Corner Turrets
      const drumRadius = Math.min(b.width, b.depth) * 0.32;
      const drumGeo = new THREE.CylinderGeometry(drumRadius, drumRadius * 1.06, 4.2, 16);
      const drum = new THREE.Mesh(drumGeo, wallMat);
      drum.position.y = b.height + 2.4;
      drum.castShadow = true;
      bGroup.add(drum);

      const domeGeo = new THREE.SphereGeometry(drumRadius * 1.02, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2);
      const dome = new THREE.Mesh(domeGeo, copperDomeMat);
      dome.position.y = b.height + 4.4;
      dome.castShadow = true;
      bGroup.add(dome);

      const spireGeo = new THREE.ConeGeometry(0.45, 4.2, 8);
      const spire = new THREE.Mesh(spireGeo, copperDomeMat);
      spire.position.y = b.height + 4.4 + drumRadius + 1.8;
      bGroup.add(spire);
      disposables.push(drumGeo, domeGeo, spireGeo);
    } else if (bKind === 'historic') {
      // Classic Pesti Mansard Roof
      const mansardGeo = new THREE.BoxGeometry(b.width - 1.2, 2.4, b.depth - 1.2);
      const mansard = new THREE.Mesh(mansardGeo, historicRoofMat);
      mansard.position.y = b.height + 1.4;
      mansard.castShadow = true;
      bGroup.add(mansard);
      disposables.push(mansardGeo);
    } else if (bKind === 'warehouse') {
      // Industrial Gable Cap + Exhaust Vents
      const ridgeGeo = new THREE.BoxGeometry(b.width * 0.6, 1.8, b.depth * 0.86);
      const ridge = new THREE.Mesh(ridgeGeo, hvacMat);
      ridge.position.y = b.height + 1.1;
      bGroup.add(ridge);
      disposables.push(ridgeGeo);
    } else if (b.hasHelipad) {
      const padGeo = new THREE.PlaneGeometry(
        Math.min(b.width, b.depth) * 0.72,
        Math.min(b.width, b.depth) * 0.72
      );
      padGeo.rotateX(-Math.PI / 2);
      const pad = new THREE.Mesh(padGeo, helipadMat);
      pad.position.y = b.height + 0.74;
      bGroup.add(pad);
      disposables.push(padGeo);
    } else {
      const hvacGeo = new THREE.BoxGeometry(2.6, 1.2, 2.2);
      const hvac = new THREE.Mesh(hvacGeo, hvacMat);
      hvac.position.set(b.width * 0.15, b.height + 0.9, -b.depth * 0.15);
      bGroup.add(hvac);
      disposables.push(hvacGeo);
    }

    worldGroup.add(bGroup);
    disposables.push(facadePbr, wallMat, towerGeo, crownGeo, accentGeo, accentMat);
  }

  // 7. World Props (Lush Trees with Furrowed Bark PBR, Palms, Corrugated PBR Shipping Containers)
  const barkPbr = createBarkPbr(maxAnisotropy);
  const trunkMat = new THREE.MeshStandardMaterial({
    map: barkPbr.map,
    normalMap: barkPbr.normalMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughnessMap: barkPbr.roughnessMap,
    roughness: 1.0,
  });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.78 });
  const palmLeafMat = new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.64 });
  disposables.push(barkPbr, trunkMat, leafMat, palmLeafMat);

  for (const prop of world.props) {
    if (prop.kind === 'tree') {
      const tree = new THREE.Group();
      tree.position.set(prop.x, 0, prop.z);
      const trunkGeo = new THREE.CylinderGeometry(0.24, 0.36, 2.4, 8);
      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.y = 1.2;
      trunk.castShadow = true;
      tree.add(trunk);

      const crown1Geo = new THREE.DodecahedronGeometry(1.65, 1);
      const crown1 = new THREE.Mesh(crown1Geo, leafMat);
      crown1.position.y = 3.1;
      crown1.castShadow = true;
      tree.add(crown1);

      const crown2Geo = new THREE.DodecahedronGeometry(1.15, 1);
      const crown2 = new THREE.Mesh(crown2Geo, leafMat);
      crown2.position.set(0.45, 4.1, 0.25);
      tree.add(crown2);

      worldGroup.add(tree);
      disposables.push(trunkGeo, crown1Geo, crown2Geo);
    } else if (prop.kind === 'palm') {
      const palm = new THREE.Group();
      palm.position.set(prop.x, 0, prop.z);
      const trunkGeo = new THREE.CylinderGeometry(0.18, 0.3, 4.8, 8);
      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.y = 2.4;
      trunk.rotation.z = 0.08;
      trunk.castShadow = true;
      palm.add(trunk);

      const frondGeo = new THREE.BoxGeometry(0.42, 0.08, 2.4);
      for (let i = 0; i < 6; i++) {
        const frond = new THREE.Mesh(frondGeo, palmLeafMat);
        const angle = (i / 6) * Math.PI * 2;
        frond.position.set(-0.35 + Math.sin(angle) * 1.1, 4.7, Math.cos(angle) * 1.1);
        frond.rotation.y = angle;
        frond.rotation.x = 0.28;
        frond.castShadow = true;
        palm.add(frond);
      }

      worldGroup.add(palm);
      disposables.push(trunkGeo, frondGeo);
    } else if (prop.kind === 'container') {
      const cPbr = createContainerPbr(prop.color || '#DC2626', maxAnisotropy);
      const cMat = new THREE.MeshStandardMaterial({
        map: cPbr.map,
        normalMap: cPbr.normalMap,
        normalScale: new THREE.Vector2(1.2, 1.2),
        roughnessMap: cPbr.roughnessMap,
        roughness: 1.0,
        metalness: 0.52,
      });
      const cGeo = new THREE.BoxGeometry(5.2, 2.6, 2.4);
      const container = new THREE.Mesh(cGeo, cMat);
      const containerBaseY = isOnRoadSurface(prop.x, prop.z) ? 0 : CURB_HEIGHT;
      container.position.set(prop.x, containerBaseY + 1.3, prop.z);
      container.rotation.y = prop.rotation || 0;
      container.castShadow = true;
      container.receiveShadow = true;
      worldGroup.add(container);
      disposables.push(cPbr, cMat, cGeo);
    }
  }

  // Harbor Gantry Cranes (perimeter visual landmarks)
  if (world.theme === 'harbor') {
    const craneMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.42, metalness: 0.65 });
    const legGeo = new THREE.BoxGeometry(1.1, 18, 1.1);
    const boomGeo = new THREE.BoxGeometry(22, 1.4, 1.6);
    [
      { x: -102, z: -28, rot: 0 },
      { x: 102, z: 28, rot: Math.PI },
    ].forEach((cr) => {
      const crane = new THREE.Group();
      crane.position.set(cr.x, 0, cr.z);
      crane.rotation.y = cr.rot;
      [-4, 4].forEach((lz) => {
        const leg = new THREE.Mesh(legGeo, craneMat);
        leg.position.set(0, 9, lz);
        leg.castShadow = true;
        crane.add(leg);
      });
      const boom = new THREE.Mesh(boomGeo, craneMat);
      boom.position.set(-4, 17.5, 0);
      crane.add(boom);
      worldGroup.add(crane);
    });
    disposables.push(craneMat, legGeo, boomGeo);
  }

  // 8. Instanced Streetlights along Avenues
  if (world.streetlights.length > 0) {
    const poleGeo = new THREE.CylinderGeometry(0.11, 0.15, 5.4, 8);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.72, roughness: 0.35 });
    const lampGeo = new THREE.BoxGeometry(0.68, 0.18, 0.35);
    const lampMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xfde047,
      emissiveIntensity: 1.75,
    });

    const poles = new THREE.InstancedMesh(poleGeo, poleMat, world.streetlights.length);
    const lamps = new THREE.InstancedMesh(lampGeo, lampMat, world.streetlights.length);
    world.streetlights.forEach((sp, i) => {
      dummy.position.set(sp.x, 2.7, sp.z);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);

      dummy.position.set(sp.x + (sp.x > 0 ? -0.35 : 0.35), 5.35, sp.z);
      dummy.updateMatrix();
      lamps.setMatrixAt(i, dummy.matrix);
    });
    poles.instanceMatrix.needsUpdate = true;
    lamps.instanceMatrix.needsUpdate = true;
    poles.computeBoundingSphere();
    lamps.computeBoundingSphere();
    worldGroup.add(poles, lamps);
    disposables.push(poleGeo, poleMat, lampGeo, lampMat);
  }

  return {
    update: (elapsed: number) => {
      const ox = (elapsed * 0.016) % 1;
      const oy = (elapsed * 0.009) % 1;
      waterPbr.map.offset.set(ox, oy);
      waterPbr.normalMap.offset.set((elapsed * 0.022) % 1, (elapsed * 0.013) % 1);
      waterPbr.roughnessMap.offset.set(ox, oy);
    },
    dispose: () => {
      scene.remove(worldGroup);
      disposables.forEach((d) => d.dispose());
    },
  };
}
