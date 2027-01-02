import type { PersonId, Side } from "@mister/match-engine";
import { textOn } from "@mister/ui/club-colors";
import {
  type BufferGeometry,
  CircleGeometry,
  Color,
  DirectionalLight,
  DoubleSide,
  Float32BufferAttribute,
  Fog,
  HemisphereLight,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  OrthographicCamera,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  Scene,
  Sprite,
  SpriteMaterial,
  Texture,
  Vector3,
  WebGLRenderer,
} from "three";
import { type Act, settle, turnBetween } from "./acts";
import { Bodies, type Look } from "./body";
import type { Figure, Frame } from "./footage";
import { chooseKits } from "./kits";
import { font, paint, skins } from "./paint";
import type { Detail } from "./quality";
import { buildStadium, type HomeClub, type PitchSize } from "./stadium";

export type CameraName = "side" | "top";

export interface SceneTeam {
  club: HomeClub;
  players: readonly { id: PersonId; name: string; number: number; isKeeper: boolean }[];
}

export interface View {
  camera: CameraName;
  hasNames: boolean;
  acts: readonly Act[];
  /** Seconds of the match since the last frame, or 0 when nothing moves. */
  seconds: number;
  /** In the replay of a goal, the end of the pitch where it went in. */
  goalEnd: 1 | -1 | undefined;
  /** Another number means that the picture jumped to another moment. */
  cut: number;
}

interface Player {
  size: number;
  look: Look;
  number: Mesh;
  disc: Sprite;
  name: Sprite;
}

interface Motion {
  x: number;
  y: number;
  speed: number;
  face: number;
  stride: number;
}

const sky = "#9fc4dd";
const hairs = ["#17120f", "#2b1c12", "#4a2f1b", "#7b5330", "#c9a25a", "#8f8f8f"];
const most = 22;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const mix = (from: number, to: number, part: number) => from + (to - from) * part;

/** Draws the moments of a match. It never changes them, and it knows nothing of the clock. */
export class MatchScene {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly fog = new Fog(sky, 90, 210);
  private readonly sun = new DirectionalLight("#fff3dc", 2.4);
  private readonly bodies = new Bodies(most);
  private readonly players = new Map<PersonId, Player>();
  private readonly ball = ballMesh();
  private readonly blobs: InstancedMesh;
  private readonly ownerRing = new Mesh(...flat("#ffe14d", 0.95, new RingGeometry(0.72, 0.95, 28)));
  private readonly ballRing = new Mesh(...flat("#ffffff", 0.9, new RingGeometry(0.28, 0.4, 24)));
  private readonly sideCamera = new PerspectiveCamera(25, 1, 1, 320);
  private readonly topCamera = new OrthographicCamera(-1, 1, 1, -1, 1, 200);
  private readonly aim = new Vector3();
  private readonly motions = new Map<PersonId, Motion>();
  private cut: number | undefined;
  private lastBall: Vector3 | undefined;
  private width = 1;
  private height = 1;
  private hasShadows = true;

  constructor(
    canvas: HTMLCanvasElement,
    private readonly pitch: PitchSize,
    teams: Record<Side, SceneTeam>,
  ) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true });
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.shadowMap.enabled = true;
    const { scene, sun, fog, bodies, ball, ownerRing, ballRing } = this;
    scene.background = new Color(sky);
    scene.fog = fog;
    scene.add(new HemisphereLight("#ffffff", "#5c7a4a", 2.1));
    sun.position.set(-35, 60, 30);
    sun.castShadow = true;
    Object.assign(sun.shadow.camera, {
      left: -pitch.length / 2 - 10,
      right: pitch.length / 2 + 10,
      top: pitch.width / 2 + 12,
      bottom: -pitch.width / 2 - 12,
      near: 5,
      far: 150,
    });
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.05;
    this.blobs = new InstancedMesh(...flat("#0c2410", 0.34, new CircleGeometry(0.5, 14)), most + 1);
    this.blobs.frustumCulled = false;
    ownerRing.renderOrder = ballRing.renderOrder = 2;
    scene.add(sun, buildStadium(pitch, teams.home.club), ...bodies.meshes, ball);
    scene.add(this.blobs, ownerRing, ballRing);
    this.addPlayers(teams);
  }

  resize(width: number, height: number, { pixelRatio, hasShadows }: Detail) {
    if (width === 0 || height === 0) return;
    this.width = width;
    this.height = height;
    this.renderer.setPixelRatio(Math.min(pixelRatio, devicePixelRatio));
    this.renderer.setSize(width, height, false);
    if (this.hasShadows === hasShadows) return;
    this.hasShadows = hasShadows;
    // Without light that casts shadows, the shaders are built again without them.
    this.sun.castShadow = hasShadows;
  }

  draw(frame: Frame, view: View) {
    const isTop = view.camera === "top" && !view.goalEnd;
    if (this.cut !== view.cut) {
      this.cut = view.cut;
      this.lastBall = undefined;
      this.motions.clear();
    }
    const firmness = settle(frame, view.acts);
    const ball = this.place(frame.ball.x, frame.ball.y).setY(frame.ball.z);
    for (const { number, disc, name } of this.players.values()) {
      number.visible = disc.visible = name.visible = false;
    }
    // Meters for each pixel. In the side view it depends on the distance.
    const scale = isTop ? this.aimTop() : this.aimSide(ball, view);
    frame.figures.forEach((figure, index) => {
      const motion = this.move(figure, view.seconds, firmness.get(figure.id) ?? 0);
      if (isTop) this.drawDisc(figure, index, scale(ball));
      else {
        const holdsBall = frame.isHeld && frame.ownerId === figure.id;
        this.drawBody(figure, index, motion, holdsBall, view.acts, frame.time);
      }
    });
    for (const mesh of this.bodies.meshes) mesh.visible = !isTop;
    this.bodies.show(frame.figures.length);
    this.drawBall(ball, frame.figures.length, isTop ? scale(ball) : undefined, view);
    this.drawOwner(frame, isTop, view.hasNames, scale);
    this.fog.near = isTop ? 900 : 90;
    this.fog.far = isTop ? 1000 : 210;
    this.renderer.render(this.scene, isTop ? this.topCamera : this.sideCamera);
  }

  /** Also gives the graphics context back, because a browser only allows a few of them. */
  dispose() {
    this.scene.traverse((object) => {
      if (!(object instanceof Mesh || object instanceof Sprite)) return;
      object.geometry.dispose();
      for (const material of [object.material].flat()) {
        if ("map" in material && material.map instanceof Texture) material.map.dispose();
        material.dispose();
      }
    });
    const isLost = this.renderer.getContext().isContextLost();
    this.renderer.dispose();
    if (!isLost) this.renderer.forceContextLoss();
  }

  /** From the corner of the pitch to its center, where the scene starts. */
  private place(x: number, y: number): Vector3 {
    return new Vector3(x - this.pitch.length / 2, 0, y - this.pitch.width / 2);
  }

  /** How fast a body runs and where it looks, without the sudden changes of the engine. */
  private move(figure: Figure, seconds: number, firmness: number): Motion {
    const { id, x, y, face } = figure;
    const last = this.motions.get(id);
    const motion = last ?? { x, y, speed: 0, face, stride: 0 };
    if (last && seconds > 0) {
      const speed = Math.min(9.5, Math.hypot(x - last.x, y - last.y) / seconds);
      motion.speed = mix(last.speed, speed, Math.min(1, seconds * 9));
      const turn = Math.min(1, seconds * (8 + 40 * firmness));
      motion.face = last.face + turnBetween(last.face, face) * turn;
      motion.stride += motion.speed * seconds * 2.35;
    }
    motion.x = x;
    motion.y = y;
    this.motions.set(id, motion);
    return motion;
  }

  private drawBody(
    { id, x, y }: Figure,
    index: number,
    { face, speed, stride }: Motion,
    holdsBall: boolean,
    acts: readonly Act[],
    time: number,
  ) {
    const player = this.players.get(id);
    if (!player) return;
    const { bodies, blobs } = this;
    const at = this.place(x, y);
    const size = player.size * (this.hasShadows ? 1.22 : 1.3);
    const stance = { x: at.x, z: at.z, face, speed, stride, size, holdsBall };
    const own = acts.filter(({ playerId }) => playerId === id);
    bodies.set(index, stance, player.look, own, time);
    player.number.visible = true;
    player.number.matrix.copy(bodies.back.matrixWorld).multiply(half);
    player.number.matrixWorldNeedsUpdate = true;
    const shadow = new Vector3().setFromMatrixPosition(bodies.hips.matrixWorld).setY(0.02);
    blobs.setMatrixAt(index, scaled(shadow, this.hasShadows ? 0.7 : 1.1));
  }

  private drawDisc({ id, x, y }: Figure, index: number, scale: number) {
    const disc = this.players.get(id)?.disc;
    if (!disc) return;
    disc.visible = true;
    disc.position.copy(this.place(x, y)).setY(3 + index * 0.01);
    disc.scale.setScalar(clamp(3.4 / scale, 19, 30) * scale);
    this.blobs.setMatrixAt(index, scaled(disc.position, 0));
  }

  private drawBall(at: Vector3, index: number, topScale: number | undefined, view: View) {
    const { ball, ballRing, blobs } = this;
    const isTop = topScale !== undefined;
    const size = isTop ? Math.max(1, (5.5 * topScale) / radius) : view.goalEnd ? 1.5 : 2.1;
    ball.castShadow = !isTop;
    ball.scale.setScalar(size);
    ball.rotation.x += (at.z - ball.position.z) * 3;
    ball.rotation.z -= (at.x - ball.position.x) * 3;
    ball.position.set(at.x, isTop ? 20 : at.y + radius * size, at.z);
    ballRing.visible = isTop || at.y > 0.5;
    ballRing.position.set(at.x, isTop ? 19 : 0.03, at.z);
    ballRing.scale.setScalar(isTop ? (9 * topScale) / 0.34 : 1);
    blobs.setMatrixAt(index, scaled(new Vector3(at.x, 0.02, at.z), isTop ? 0 : 0.5));
    blobs.count = index + 1;
    blobs.instanceMatrix.needsUpdate = true;
  }

  private drawOwner(
    { figures, ownerId }: Frame,
    isTop: boolean,
    hasName: boolean,
    scaleAt: (at: Vector3) => number,
  ) {
    const figure = figures.find(({ id }) => id === ownerId);
    const player = figure && this.players.get(figure.id);
    this.ownerRing.visible = !!player;
    if (!player) return;
    const at = this.place(figure.x, figure.y);
    this.ownerRing.position.copy(at).setY(isTop ? 2.5 : 0.03);
    this.ownerRing.scale.setScalar(isTop ? player.disc.scale.x * 0.62 : 1);
    if (!hasName) return;
    const { name } = player;
    const scale = scaleAt(at.setY(1));
    name.visible = true;
    name.scale.set(118 * scale, 20.6 * scale, 1);
    const [dx, dz] = this.isUpright ? [-19 * scale, 0] : [0, 19 * scale];
    if (isTop) name.position.set(at.x + dx, 30, at.z + dz);
    else name.position.set(at.x, 2.45 + 11 * scale, at.z);
  }

  private get isUpright() {
    return this.width < this.height;
  }

  /** The whole pitch, along the longer side of the screen. */
  private aimTop(): () => number {
    const { width, height, topCamera, isUpright } = this;
    const [across, down] = isUpright
      ? [this.pitch.width, this.pitch.length]
      : [this.pitch.length, this.pitch.width];
    const scale = Math.max((across + 9) / width, (down + 9) / height);
    topCamera.right = (width / 2) * scale;
    topCamera.left = -topCamera.right;
    topCamera.top = (height / 2) * scale;
    topCamera.bottom = -topCamera.top;
    topCamera.position.set(0, 100, 0);
    topCamera.up.set(isUpright ? 1 : 0, 0, isUpright ? 0 : -1);
    topCamera.lookAt(0, 0, 0);
    topCamera.updateProjectionMatrix();
    return () => scale;
  }

  /** Follows the ball from the stand, or stays close to the goal in its replay. */
  private aimSide(ball: Vector3, { goalEnd, seconds }: View): (at: Vector3) => number {
    const { sideCamera: camera, aim, pitch } = this;
    const aspect = this.width / this.height;
    const target = new Vector3();
    if (goalEnd) {
      const line = goalEnd * (pitch.length / 2 - 2);
      target.set(line * 0.6 + ball.x * 0.4, 1 + ball.y * 0.3, ball.z * 0.45);
      camera.fov = degrees(0.36 / clamp(aspect, 0.8, 1.5));
    } else {
      const across = aspect < 1.3 ? 27 : aspect < 1.9 ? 36 : 44;
      const limit = pitch.length / 2 - across * 0.34;
      target.set(clamp(ball.x, -limit, limit), 1, clamp(ball.z * 0.85 + 1, -24, 24));
      camera.fov = degrees(across / 2 / aspect / 56);
    }
    // The ball is put in its place at once in a restart. The camera must not fly after it.
    const hasJumped = !this.lastBall || this.lastBall.distanceTo(ball) > 12 + 40 * seconds;
    this.lastBall = ball.clone();
    aim.lerp(target, hasJumped ? 1 : 1 - Math.exp(-seconds * 3.2));
    if (goalEnd) camera.position.set(goalEnd * (pitch.length / 2 - 15), 5.2, pitch.width / 2 - 15);
    else camera.position.set(aim.x * 0.93, 23, aim.z * 0.35 + 50);
    camera.aspect = aspect;
    camera.lookAt(aim);
    camera.updateProjectionMatrix();
    const slope = (2 * Math.tan((camera.fov * Math.PI) / 360)) / this.height;
    return (at) => slope * camera.position.distanceTo(at);
  }

  private addPlayers(teams: Record<Side, SceneTeam>) {
    const colorsOf = ({ club }: SceneTeam) => [club.primaryColor, club.secondaryColor] as const;
    const kits = chooseKits(colorsOf(teams.home), colorsOf(teams.away));
    for (const side of ["home", "away"] as const) {
      teams[side].players.forEach(({ id, name, number, isKeeper }) => {
        const kit = isKeeper ? { shirt: kits.keepers[side], shorts: "#1d232c" } : kits[side];
        const chance = hash(id);
        const player: Player = {
          size: 0.94 + ((chance >>> 5) % 13) / 100,
          look: lookOf(kit, isKeeper, chance),
          number: numberMesh(String(number), textOn(kit.shirt)),
          disc: discSprite(String(number), kit.shirt),
          name: nameSprite(shortened(name)),
        };
        this.players.set(id, player);
        this.scene.add(player.number, player.disc, player.name);
      });
    }
  }
}

const radius = 0.11;
const half = new Matrix4().makeRotationY(Math.PI);
const upright = new Quaternion();
const scaled = (at: Vector3, size: number) =>
  new Matrix4().compose(at, upright, new Vector3(size, size, size));
/** The opening of a camera that sees this much to each side, one meter ahead. */
const degrees = (slope: number) => (2 * Math.atan(slope) * 180) / Math.PI;

/** Something painted on the ground. */
function flat(
  color: string,
  opacity: number,
  geometry: BufferGeometry,
): [BufferGeometry, MeshBasicMaterial] {
  geometry.rotateX(-Math.PI / 2);
  const offset = { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 };
  return [
    geometry,
    new MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, ...offset }),
  ];
}

function ballMesh(): Mesh {
  const geometry = new IcosahedronGeometry(radius, 2);
  const colors: number[] = [];
  const corners = geometry.getAttribute("position").count;
  for (let corner = 0; corner < corners; corner++) {
    const shade = Math.floor(corner / 3) % 16 === 3 ? 0.07 : 1;
    colors.push(shade, shade, shade);
  }
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  const look = { vertexColors: true, flatShading: true, emissive: "#555555" };
  const ball = new Mesh(geometry, new MeshLambertMaterial(look));
  ball.castShadow = true;
  return ball;
}

/** Skin and hair come from the ID of the player alone, never from a nationality. */
function hash(text: string): number {
  let value = 2166136261;
  for (let index = 0; index < text.length; index++) {
    value = Math.imul(value ^ text.charCodeAt(index), 16777619);
  }
  return (value ^ (value >>> 15)) >>> 0;
}

function lookOf(kit: { shirt: string; shorts: string }, isKeeper: boolean, chance: number): Look {
  const [shirt, shorts, boot] = [new Color(kit.shirt), new Color(kit.shorts), new Color("#16181c")];
  const skin = new Color(skins[chance % skins.length]);
  const isShaved = (chance >>> 9) % 9 === 0;
  const arm = isKeeper ? shirt : skin;
  return {
    torso: shirt,
    leftSleeve: shirt,
    rightSleeve: shirt,
    shorts,
    leftSock: shirt,
    rightSock: shirt,
    leftBoot: boot,
    rightBoot: boot,
    head: skin,
    neck: skin,
    leftThigh: skin,
    rightThigh: skin,
    leftArm: arm,
    rightArm: arm,
    hair: isShaved ? skin : new Color(hairs[(chance >>> 13) % hairs.length]),
  };
}

function write(context: CanvasRenderingContext2D, text: string, x: number, y: number) {
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(text, x, y, 300);
}

function numberMesh(number: string, color: string): Mesh {
  const map = paint(64, 64, (context) => {
    context.fillStyle = color;
    context.font = font(50);
    write(context, number, 32, 35);
  });
  const offset = { polygonOffset: true, polygonOffsetFactor: -3 };
  const look = { map, transparent: true, side: DoubleSide, ...offset };
  const mesh = new Mesh(new PlaneGeometry(0.34, 0.34), new MeshBasicMaterial(look));
  mesh.matrixAutoUpdate = false;
  return mesh;
}

function discSprite(number: string, shirt: string): Sprite {
  const map = paint(96, 96, (context) => {
    context.beginPath();
    context.arc(48, 48, 43, 0, 2 * Math.PI);
    context.fillStyle = shirt;
    context.fill();
    context.lineWidth = 7;
    context.strokeStyle = textOn(shirt);
    context.stroke();
    context.fillStyle = textOn(shirt);
    context.font = font(46);
    write(context, number, 48, 51);
  });
  return new Sprite(new SpriteMaterial({ map, depthTest: false }));
}

/** "Roberto Nascimento" becomes "R. Nascimento", to fit over the player. */
function shortened(name: string): string {
  const words = name.split(" ");
  return words.length > 1 && name.length > 14 ? `${[...name][0]}. ${words.at(-1)}` : name;
}

function nameSprite(name: string): Sprite {
  const map = paint(320, 56, (context) => {
    context.font = font(32, 700);
    const width = Math.min(312, context.measureText(name).width + 28);
    context.fillStyle = "rgba(11, 31, 58, 0.82)";
    context.beginPath();
    context.roundRect(160 - width / 2, 4, width, 48, 12);
    context.fill();
    context.fillStyle = "#ffffff";
    write(context, name, 160, 30);
  });
  const sprite = new Sprite(new SpriteMaterial({ map, depthTest: false }));
  sprite.renderOrder = 5;
  return sprite;
}
