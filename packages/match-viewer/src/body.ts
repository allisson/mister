import {
  BoxGeometry,
  type BufferGeometry,
  Color,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  MeshLambertMaterial,
  Object3D,
  SphereGeometry,
} from "three";
import type { Act, Dive } from "./acts";

const partNames = [
  "torso",
  "shorts",
  "neck",
  "head",
  "hair",
  "leftThigh",
  "rightThigh",
  "leftSock",
  "rightSock",
  "leftBoot",
  "rightBoot",
  "leftSleeve",
  "rightSleeve",
  "leftArm",
  "rightArm",
] as const;
type PartName = (typeof partNames)[number];
export type Look = Record<PartName, Color>;

export interface Stance {
  /** Meters from the center of the pitch. */
  x: number;
  z: number;
  /** Radians from the x axis. */
  face: number;
  /** Meters per second. */
  speed: number;
  /** How far the legs went in their cycle, in radians. */
  stride: number;
  size: number;
  holdsBall: boolean;
}

const hipHeight = 0.92;
const pair = ["left", "right"] as const;

const tube = (top: number, bottom: number, height: number, depth = 1) => {
  const geometry = new CylinderGeometry(top, bottom, height, 7);
  geometry.scale(1, 1, depth);
  return geometry;
};

/** 0 outside, and 1 at its highest point. */
const bell = (value: number, start: number, middle: number, end: number) =>
  value < start || value > end
    ? 0
    : value < middle
      ? (value - start) / (middle - start)
      : 1 - (value - middle) / (end - middle);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const smooth = (value: number) => value * value * (3 - 2 * value);

/** One skeleton that takes the pose of each player in turn, and a mesh with all copies of a part. */
export class Bodies {
  readonly meshes: readonly InstancedMesh[];
  readonly hips = new Group();
  /** Where the number goes. */
  readonly back: Group;
  private readonly rig = new Group();
  private readonly chest: Group;
  private readonly legs: { thigh: Group; knee: Group }[];
  private readonly arms: { shoulder: Group; elbow: Group }[];
  private readonly parts = {} as Record<PartName, { place: Object3D; mesh: InstancedMesh }>;
  private readonly material = new MeshLambertMaterial({ color: "#ffffff", flatShading: true });

  constructor(private readonly limit: number) {
    const { hips, rig } = this;
    rig.add(hips);
    this.chest = joint(hips, 0, 0.06);
    const { chest } = this;
    this.part("torso", tube(0.25, 0.19, 0.56, 0.62), chest, 0.3);
    this.part("shorts", tube(0.2, 0.235, 0.3, 0.72), hips, -0.06);
    this.part("neck", tube(0.06, 0.07, 0.12), chest, 0.62);
    this.part("head", new IcosahedronGeometry(0.135, 1), chest, 0.77);
    const hair = new SphereGeometry(0.15, 8, 5, 0, Math.PI * 2, 0, 1.75);
    hair.rotateX(-0.35);
    this.part("hair", hair, chest, 0.785, -0.012);
    this.legs = pair.map((side, index) => {
      const thigh = joint(hips, index ? 0.11 : -0.11, -0.1);
      this.part(`${side}Thigh`, tube(0.095, 0.075, 0.42), thigh, -0.2);
      const knee = joint(thigh, 0, -0.41);
      this.part(`${side}Sock`, tube(0.075, 0.055, 0.4), knee, -0.19);
      this.part(`${side}Boot`, new BoxGeometry(0.1, 0.09, 0.27), knee, -0.385, 0.06);
      return { thigh, knee };
    });
    this.arms = pair.map((side, index) => {
      const shoulder = joint(chest, index ? 0.27 : -0.27, 0.53);
      this.part(`${side}Sleeve`, tube(0.085, 0.07, 0.28), shoulder, -0.12);
      const elbow = joint(shoulder, 0, -0.27);
      this.part(`${side}Arm`, tube(0.055, 0.042, 0.3), elbow, -0.14);
      return { shoulder, elbow };
    });
    this.back = joint(chest, 0, 0.36, -0.172);
    this.meshes = Object.values(this.parts).map(({ mesh }) => mesh);
  }

  /** Puts a body in its pose, as the copy number `index`. */
  set(index: number, stance: Stance, look: Look, acts: readonly Act[], time: number) {
    this.run(stance);
    for (const act of acts) this.perform(act, (time - act.time) / 1000);
    if (stance.holdsBall) {
      for (const { shoulder, elbow } of this.arms) {
        shoulder.rotation.set(-0.8, 0, 0);
        elbow.rotation.x = -0.9;
      }
    }
    this.rig.updateMatrixWorld(true);
    for (const name of partNames) {
      const { place, mesh } = this.parts[name];
      mesh.setMatrixAt(index, place.matrixWorld);
      mesh.setColorAt(index, look[name]);
    }
  }

  /** After every body is in place. */
  show(count: number) {
    for (const mesh of this.meshes) {
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  private part(name: PartName, geometry: BufferGeometry, parent: Object3D, y: number, z = 0) {
    const place = new Object3D();
    place.position.set(0, y, z);
    parent.add(place);
    const mesh = new InstancedMesh(geometry, this.material, this.limit);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    mesh.setColorAt(0, new Color());
    this.parts[name] = { place, mesh };
  }

  private run({ x, z, face, speed, stride, size }: Stance) {
    const { rig, hips, chest, legs, arms } = this;
    const step = Math.sin(stride);
    const run = Math.min(1, speed / 6.5);
    const swing = 0.15 * Math.min(1, speed) + 0.85 * run;
    rig.position.set(x, 0, z);
    rig.rotation.set(0, Math.PI / 2 - face, 0, "YXZ");
    rig.scale.setScalar(size);
    hips.position.set(0, hipHeight + Math.abs(Math.cos(stride)) * 0.05 * run - 0.03 * run, 0);
    hips.rotation.set(0, step * 0.16 * swing, 0);
    chest.rotation.set(0.05 + 0.2 * run, -step * 0.3 * swing, 0);
    legs.forEach(({ thigh, knee }, index) => {
      const way = index ? step : -step;
      const lift = index ? Math.cos(stride) : -Math.cos(stride);
      thigh.rotation.set(-way * 0.95 * swing - 0.12 * run, 0, 0);
      const bend = swing * (0.5 + 0.75 * Math.max(0, -lift)) * (way < 0.4 ? 1 : 0.45);
      knee.rotation.set(0.1 + bend, 0, 0);
    });
    arms.forEach(({ shoulder, elbow }, index) => {
      const way = index ? -step : step;
      shoulder.rotation.set(-way * 0.85 * swing, 0, index ? 0.14 : -0.14);
      elbow.rotation.set(-0.25 - 1.15 * run, 0, 0);
    });
  }

  private perform(act: Act, since: number) {
    const { rig, chest, legs, arms } = this;
    const [left, right] = legs as [(typeof legs)[0], (typeof legs)[0]];
    if (act.kind === "kick" && since > -0.28 && since < 0.35) {
      const swing =
        since < -0.05
          ? 1.1 * ((since + 0.28) / 0.23)
          : since < 0.08
            ? 1.1 - 2.6 * ((since + 0.05) / 0.13)
            : -1.5 * (1 - (since - 0.08) / 0.27);
      right.thigh.rotation.x = swing * act.power;
      right.knee.rotation.x = since < 0 ? 1.2 * act.power : 0.1;
      chest.rotation.x = 0.1 - 0.2 * bell(since, -0.2, 0.05, 0.3);
      arms[0]?.shoulder.rotation.set(-0.5, 0, -1);
    } else if (act.kind === "header") {
      const jump = bell(since, -0.35, 0, 0.35);
      if (jump === 0) return;
      rig.position.y = jump * 0.55;
      chest.rotation.x = since < 0 ? -0.35 * jump : 0.5 * jump;
      arms.forEach(({ shoulder }, index) => {
        shoulder.rotation.set(-0.5, 0, (index ? 1 : -1) * (0.3 + jump));
      });
    } else if (act.kind === "slide") {
      const down = bell(since, -0.25, 0.05, 0.7);
      if (down === 0) return;
      rig.position.y = -0.45 * down;
      chest.rotation.x = -0.9 * down;
      right.thigh.rotation.x = -1.35 * down;
      right.knee.rotation.x = 0.1;
      left.thigh.rotation.x = -0.9 * down;
      left.knee.rotation.x = 1.6 * down;
    } else if (act.kind === "fall" && since > 0 && since < 2.4) {
      const down = Math.min(1, since / 0.35) * Math.min(1, (2.4 - since) / 0.7);
      rig.rotation.x = 1.4 * down;
      rig.position.y = 0.16 * down;
      for (const { shoulder } of arms) shoulder.rotation.set(-2.2 * down, 0, 0);
    } else if (act.kind === "joy" && since > 0.25) {
      const jump = Math.abs(Math.sin(since * 7));
      rig.position.y += jump * (act.isScorer ? 0.28 : 0.12);
      arms.forEach(({ shoulder, elbow }, index) => {
        shoulder.rotation.set(-2.75, 0, index ? 0.35 : -0.35);
        elbow.rotation.x = -0.25;
      });
    } else if (act.kind === "dive" && since > -0.35 && since < 1.5) {
      const reach =
        since < 0 ? (since + 0.35) / 0.35 : since < 0.85 ? 1 : 1 - (since - 0.85) / 0.65;
      const effort = reach * (2 - reach);
      if (act.reach < 0.7 && act.height < 1.7) this.stoop(act, effort);
      else this.dive(act, since, effort);
    }
  }

  /** The ball comes straight to the goalkeeper, who stays on his feet. */
  private stoop({ height }: Dive, effort: number) {
    const isLow = height < 0.8;
    this.chest.rotation.x = 0.9 * effort * (isLow ? 1 : 0.3);
    for (const { shoulder } of this.arms) shoulder.rotation.set(-1.5 * effort, 0, 0);
    if (!isLow) return;
    for (const { thigh, knee } of this.legs) {
      thigh.rotation.x = -0.9 * effort;
      knee.rotation.x = 1.3 * effort;
    }
    this.hips.position.y -= 0.3 * effort;
  }

  /** The hips reach the height of the ball, lie on the grass 0.3 s later and then get up. */
  private dive({ height, to, reach, ahead }: Dive, since: number, effort: number) {
    const { rig, hips, chest, legs, arms } = this;
    const size = rig.scale.y;
    const standing = hipHeight * size;
    const lean = height > 1.3 ? 0.9 : 1.25;
    const top = clamp(height * 0.75, 0.45, 1.1);
    const fallen = clamp(since / 0.3, 0, 1);
    const risen = Math.max(0, (since - 0.9) / 0.6);
    const isUp = since < 0;
    const tilt = isUp ? lean * effort : (lean + (1.5 - lean) * fallen) * (1 - smooth(risen));
    const hip = isUp ? standing + (top - standing) * effort : top + (0.38 - top) * fallen * fallen;
    rig.rotation.z = -to * tilt;
    rig.position.y =
      risen > 0 ? 0.3 * (1 - risen) : Math.max(0.1 * effort, hip - standing * Math.cos(tilt));

    const sideways = to * clamp(reach - 2.05 * size * Math.sin(lean), -0.6, 1.1) * effort;
    const forward = clamp(ahead, -1, 1) * effort;
    const turn = rig.rotation.y;
    rig.position.x += Math.cos(turn) * sideways + Math.sin(turn) * forward;
    rig.position.z += Math.cos(turn) * forward - Math.sin(turn) * sideways;

    const crouch = Math.sin(Math.PI * risen);
    chest.rotation.set(0.5 * crouch, 0, 0);
    hips.rotation.y = 0;
    hips.position.y = hipHeight - 0.3 * crouch;
    legs.forEach(({ thigh, knee }, index) => {
      thigh.rotation.x = -(index ? 0.5 : 0.1) * effort - 0.9 * crouch;
      knee.rotation.x = (index ? 0.9 : 0.25) * effort + 0.9 * crouch;
    });
    for (const { shoulder, elbow } of arms) {
      shoulder.rotation.set(-3 * effort, 0, 0);
      elbow.rotation.x = -0.1;
    }
  }
}

function joint(parent: Object3D, x: number, y: number, z = 0): Group {
  const group = new Group();
  group.position.set(x, y, z);
  parent.add(group);
  return group;
}
