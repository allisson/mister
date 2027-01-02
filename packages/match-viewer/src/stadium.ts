import { textOn } from "@mister/ui/club-colors";
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineSegments,
  type Material,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  RepeatWrapping,
  RingGeometry,
} from "three";
import { font, paint, skins } from "./paint";

export interface PitchSize {
  length: number;
  width: number;
}
export interface HomeClub {
  name: string;
  primaryColor: string;
  secondaryColor: string;
}

type Rectangle = [x0: number, z0: number, x1: number, z1: number, color: string];

const white = "#f4f8f2";
const goal = { half: 3.66, height: 2.44, depth: 2 };
const above = { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 };

/** The pitch, the goals and three stands. The side of the camera stays open. */
export function buildStadium(pitch: PitchSize, club: HomeClub): Group {
  const stadium = new Group();
  stadium.add(...ground(pitch), ...goals(pitch), ...stands(pitch, club));
  return stadium;
}

/** Many rectangles of the ground in a single mesh. */
function rectangles(list: readonly Rectangle[], height: number, material: Material): Mesh {
  const positions: number[] = [];
  const colors: number[] = [];
  const normals: number[] = [];
  for (const [x0, z0, x1, z1, name] of list) {
    const color = new Color(name);
    const corners = [x0, z0, x0, z1, x1, z1, x0, z0, x1, z1, x1, z0];
    for (let corner = 0; corner < corners.length; corner += 2) {
      positions.push(corners[corner] as number, height, corners[corner + 1] as number);
      colors.push(color.r, color.g, color.b);
      normals.push(0, 1, 0);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normals, 3));
  const mesh = new Mesh(geometry, material);
  mesh.receiveShadow = true;
  return mesh;
}

function ground({ length, width }: PitchSize): Mesh[] {
  const grass = new MeshLambertMaterial({ vertexColors: true });
  const margin = 2.5;
  const stripe = (length + 2 * margin) / 20;
  const stripes = Array.from({ length: 20 }, (_, index): Rectangle => {
    const start = -length / 2 - margin + index * stripe;
    const color = index % 2 ? "#4f9440" : "#5aa349";
    return [start, -width / 2 - margin, start + stripe, width / 2 + margin, color];
  });

  const half = 0.07;
  const lines: Rectangle[] = [[-half, -width / 2, half, width / 2, white]];
  const box = (x0: number, z0: number, x1: number, z1: number) =>
    lines.push(
      [x0 - half, z0 - half, x1 + half, z0 + half, white],
      [x0 - half, z1 - half, x1 + half, z1 + half, white],
      [x0 - half, z0, x0 + half, z1, white],
      [x1 - half, z0, x1 + half, z1, white],
    );
  box(-length / 2, -width / 2, length / 2, width / 2);
  for (const end of [-1, 1]) {
    const line = (end * length) / 2;
    for (const [depth, reach] of [
      [16.5, 20.16],
      [5.5, 9.16],
    ] as const) {
      const inner = line - end * depth;
      box(Math.min(line, inner), -reach, Math.max(line, inner), reach);
    }
  }

  const ring = (inner: number, outer: number, x: number, from = 0, angle = Math.PI * 2) => {
    const geometry = new RingGeometry(inner, outer, 40, 1, from, angle);
    const mesh = new Mesh(geometry, new MeshBasicMaterial({ color: white, ...above }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.012, 0);
    return mesh;
  };
  const spot = length / 2 - 11;
  const arc = Math.acos(5.5 / 9.15);
  return [
    rectangles([[-160, -120, 160, 120, "#3f7a35"]], -0.03, grass),
    rectangles(stripes, 0, grass),
    rectangles(lines, 0.012, new MeshBasicMaterial({ vertexColors: true, ...above })),
    ring(9.08, 9.22, 0),
    ring(0, 0.2, 0),
    ring(0, 0.18, -spot),
    ring(0, 0.18, spot),
    ring(9.08, 9.22, -spot, -arc, arc * 2),
    ring(9.08, 9.22, spot, Math.PI - arc, arc * 2),
  ];
}

function goals({ length }: PitchSize) {
  const { half, height, depth } = goal;
  const material = new MeshLambertMaterial({ color: "#ffffff" });
  const posts: Mesh[] = [];
  const net: number[] = [];
  for (const end of [-1, 1]) {
    const x = (end * length) / 2;
    const behind = (distance: number) => x + end * distance;
    for (const z of [-half, half]) {
      const post = new Mesh(new CylinderGeometry(0.07, 0.07, height, 8), material);
      post.position.set(x, height / 2, z);
      posts.push(post);
    }
    const bar = new Mesh(new CylinderGeometry(0.07, 0.07, 2 * half + 0.14, 8), material);
    bar.rotation.x = Math.PI / 2;
    bar.position.set(x, height, 0);
    posts.push(bar);

    // The net is flat for a meter behind the bar, and then goes down to the grass.
    const line = (...points: number[]) => net.push(...points);
    for (let column = 0; column <= 18; column++) {
      const z = -half + (column * 2 * half) / 18;
      line(x, height, z, behind(1), height, z, behind(1), height, z, behind(depth), 0, z);
    }
    for (let row = 0; row <= 3; row++) {
      line(behind(row / 3), height, -half, behind(row / 3), height, half);
    }
    for (let row = 1; row <= 6; row++) {
      const y = height * (1 - row / 6);
      line(behind(1 + row / 6), y, -half, behind(1 + row / 6), y, half);
    }
    for (const z of [-half, half]) {
      for (let column = 0; column <= 5; column++) {
        const back = column * 0.4;
        line(behind(back), 0, z, behind(back), back <= 1 ? height : height * (depth - back), z);
      }
      for (let row = 0; row < 6; row++) {
        const y = (row * height) / 6;
        line(x, y, z, behind(depth - y / height), y, z);
      }
    }
  }
  for (const post of posts) post.castShadow = true;
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(net, 3));
  const look = { color: "#ffffff", transparent: true, opacity: 0.55 };
  return [...posts, new LineSegments(geometry, new LineBasicMaterial(look))];
}

function stands({ length, width }: PitchSize, club: HomeClub) {
  const crowd = paint(512, 128, (context) => {
    context.fillStyle = "#39424f";
    context.fillRect(0, 0, 512, 128);
    let seed = 7;
    // Only for the picture, and the same in every match.
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const pick = (list: readonly string[]) => list[Math.floor(random() * list.length)] as string;
    const { primaryColor, secondaryColor } = club;
    const clothes = [primaryColor, primaryColor, secondaryColor, "#dfe5ec", "#2a3240", "#8a94a3"];
    for (let row = 0; row < 16; row++) {
      for (let seat = 0; seat < 85; seat++) {
        if (random() > 0.86) continue;
        context.fillStyle = pick(clothes);
        context.fillRect(seat * 6 + 1, row * 8 + 3, 4, 5);
        context.fillStyle = pick(skins);
        context.fillRect(seat * 6 + 2, row * 8, 2, 3);
      }
    }
  });
  crowd.wrapS = RepeatWrapping;

  const block = (size: [number, number, number], y: number, z: number, color: string) => {
    const mesh = new Mesh(new BoxGeometry(...size), new MeshLambertMaterial({ color }));
    mesh.position.set(0, y, z);
    return mesh;
  };
  const stand = (size: number, x: number, z: number, turn: number) => {
    const map = crowd.clone();
    map.repeat.set(size / 42, 1);
    const seats = new Mesh(new PlaneGeometry(size, 17), new MeshLambertMaterial({ map }));
    seats.rotation.x = -Math.PI / 2 + 0.55;
    seats.position.set(0, 5.6, -7.2);
    const group = new Group();
    group.add(
      seats,
      block([size, 1.2, 0.3], 0.6, 0.2, "#c9d1da"),
      block([size, 4, 0.4], 12, -14.6, club.primaryColor),
      block([size, 0.35, 9], 14.2, -11, "#eef2f6"),
    );
    group.position.set(x, 0, z);
    group.rotation.y = turn;
    return group;
  };
  const board = (size: number, x: number, z: number, turn: number) => {
    const map = paint(1024, 32, (context) => {
      context.fillStyle = club.primaryColor;
      context.fillRect(0, 0, 1024, 32);
      context.fillStyle = textOn(club.primaryColor);
      context.font = font(22, 700);
      context.textBaseline = "middle";
      for (let index = 0; index < 4; index++) {
        const text = index % 2 ? "MISTER" : club.name.toLocaleUpperCase("pt-BR");
        context.fillText(text, 20 + index * 256, 17, 230);
      }
    });
    map.wrapS = RepeatWrapping;
    map.repeat.set(size / 34, 1);
    const mesh = new Mesh(new BoxGeometry(size, 0.9, 0.15), new MeshLambertMaterial({ map }));
    mesh.position.set(x, 0.45, z);
    mesh.rotation.y = turn;
    return mesh;
  };
  const [x, z] = [length / 2, -width / 2];
  return [
    stand(length + 11, 0, z - 9, 0),
    stand(width + 8, -x - 10, 0, Math.PI / 2),
    stand(width + 8, x + 10, 0, -Math.PI / 2),
    board(length - 1, 0, z - 5, 0),
    board(width - 2, -x - 6, 0, Math.PI / 2),
    board(width - 2, x + 6, 0, -Math.PI / 2),
  ];
}
