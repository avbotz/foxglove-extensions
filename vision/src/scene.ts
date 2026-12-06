// sub_vision's props and per-frame fits as foxglove.SceneUpdate, so Foxglove's 3D panel draws them:
// each tracked prop in odom, with its uncertainty and what has been read off it, and each frame's
// fit where the camera was when it took the frame.

import { DetectionArray, Pose, Rgb, classColor } from "./draw";

export const PROP_ARRAY_SCHEMA = "sub_vision_interfaces/msg/PropArray";
export const SCENE_UPDATE_SCHEMA = "foxglove.SceneUpdate";

// sub_vision_interfaces/msg/PropArray, the fields read here.
export type Prop = {
  header: { stamp: { sec: number; nanosec: number }; frame_id: string };
  name: string;
  pose: { pose: Pose; covariance: ArrayLike<number> };
  times_seen: number;
  labels: { key: string; value: string }[];
};
export type PropArray = { props: Prop[] };

type Vec3 = { x: number; y: number; z: number };
type Quaternion = Vec3 & { w: number };

/** A prop's outline in its own frame (x through it, y left, z up): polylines, and named panels. */
type Shape = { lines: Vec3[][]; panels: { key: string; corners: Vec3[] }[] };

const point = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

// From sub_vision's gate.py KEYPOINTS: the simulator's gate, origin at the middle of its top bar.
const SHAPES: Record<string, Shape> = {
  gate: {
    // Left post, top bar, right post
    lines: [
      [
        point(0, 1.47, -1.542),
        point(0, 1.475, 0.025),
        point(0, -1.475, 0.025),
        point(0, -1.47, -1.542),
      ],
    ],
    panels: [
      {
        key: "left_panel",
        corners: [
          point(0, 0.8733, -0.006),
          point(0, 0.5622, -0.006),
          point(0, 0.5622, -0.317),
          point(0, 0.8733, -0.317),
        ],
      },
      {
        key: "right_panel",
        corners: [
          point(0, -0.7143, -0.006),
          point(0, -1.0248, -0.006),
          point(0, -1.0248, -0.317),
          point(0, -0.7143, -0.317),
        ],
      },
    ],
  },
};

// foxglove.SceneUpdate, the fields written here.
type Time = { sec: number; nsec: number };
type Color = Rgb & { a: number };
type PosePrimitive = { position: Vec3; orientation: Quaternion };
const LINE_STRIP = 0;
const LINE_LOOP = 1;
const DELETE_ALL = 1;

type Line = {
  type: typeof LINE_STRIP | typeof LINE_LOOP;
  pose: PosePrimitive;
  thickness: number;
  scale_invariant: boolean;
  points: Vec3[];
  color: Color;
  colors: Color[];
  indices: number[];
};
type Text = {
  pose: PosePrimitive;
  billboard: boolean;
  font_size: number;
  scale_invariant: boolean;
  color: Color;
  text: string;
};
type Sphere = { pose: PosePrimitive; size: Vec3; color: Color };
type Arrow = {
  pose: PosePrimitive;
  shaft_length: number;
  shaft_diameter: number;
  head_length: number;
  head_diameter: number;
  color: Color;
};
export type SceneEntity = {
  timestamp: Time;
  frame_id: string;
  id: string;
  lifetime: Time;
  frame_locked: boolean;
  metadata: { key: string; value: string }[];
  arrows: Arrow[];
  cubes: never[];
  spheres: Sphere[];
  cylinders: never[];
  lines: Line[];
  triangles: never[];
  texts: Text[];
  models: never[];
};
export type SceneUpdate = {
  deletions: { timestamp: Time; type: typeof DELETE_ALL; id: string }[];
  entities: SceneEntity[];
};

const WHITE: Color = { r: 1, g: 1, b: 1, a: 1 };
const IDENTITY: Quaternion = { x: 0, y: 0, z: 0, w: 1 };

/** `v` rotated by `q`. */
export function rotate(q: Quaternion, v: Vec3): Vec3 {
  // v + 2w(u × v) + 2u × (u × v), u the vector part of q
  const cx = q.y * v.z - q.z * v.y;
  const cy = q.z * v.x - q.x * v.z;
  const cz = q.x * v.y - q.y * v.x;
  return {
    x: v.x + 2 * (q.w * cx + q.y * cz - q.z * cy),
    y: v.y + 2 * (q.w * cy + q.z * cx - q.x * cz),
    z: v.z + 2 * (q.w * cz + q.x * cy - q.y * cx),
  };
}

/** The point `offset` in the frame of `pose`, in the frame `pose` is in. */
function at(pose: Pose, offset: Vec3): PosePrimitive {
  const r = rotate(pose.orientation, offset);
  return {
    position: { x: pose.position.x + r.x, y: pose.position.y + r.y, z: pose.position.z + r.z },
    orientation: pose.orientation,
  };
}

function centroid(points: Vec3[]): Vec3 {
  const n = points.length;
  return {
    x: points.reduce((s, p) => s + p.x, 0) / n,
    y: points.reduce((s, p) => s + p.y, 0) / n,
    z: points.reduce((s, p) => s + p.z, 0) / n,
  };
}

/** Eigenvalues and eigenvectors (columns) of a symmetric 3×3 matrix, by Jacobi rotations. */
export function symmetricEigen(m: number[][]): { values: number[]; vectors: number[][] } {
  const a = m.map((row) => [...row]);
  const v = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  for (let sweep = 0; sweep < 50; sweep++) {
    const off = a[0]![1]! ** 2 + a[0]![2]! ** 2 + a[1]![2]! ** 2;
    if (off < 1e-30) {
      break;
    }
    for (const [p, q] of [
      [0, 1],
      [0, 2],
      [1, 2],
    ] as const) {
      const apq = a[p]![q]!;
      if (apq === 0) {
        continue;
      }
      const theta = (a[q]![q]! - a[p]![p]!) / (2 * apq);
      const t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1);
      const s = t * c;
      for (let k = 0; k < 3; k++) {
        const akp = a[k]![p]!;
        const akq = a[k]![q]!;
        a[k]![p] = c * akp - s * akq;
        a[k]![q] = s * akp + c * akq;
      }
      for (let k = 0; k < 3; k++) {
        const apk = a[p]![k]!;
        const aqk = a[q]![k]!;
        a[p]![k] = c * apk - s * aqk;
        a[q]![k] = s * apk + c * aqk;
      }
      for (let k = 0; k < 3; k++) {
        const vkp = v[k]![p]!;
        const vkq = v[k]![q]!;
        v[k]![p] = c * vkp - s * vkq;
        v[k]![q] = s * vkp + c * vkq;
      }
    }
  }
  return { values: [a[0]![0]!, a[1]![1]!, a[2]![2]!], vectors: v };
}

/** The quaternion of a rotation matrix (Shepperd: divide by the largest component). */
export function quaternionOf(r: number[][]): Quaternion {
  const m = (i: number, j: number) => r[i]![j]!;
  const trace = m(0, 0) + m(1, 1) + m(2, 2);
  if (trace > 0) {
    const s = 2 * Math.sqrt(1 + trace);
    return {
      w: s / 4,
      x: (m(2, 1) - m(1, 2)) / s,
      y: (m(0, 2) - m(2, 0)) / s,
      z: (m(1, 0) - m(0, 1)) / s,
    };
  }
  if (m(0, 0) > m(1, 1) && m(0, 0) > m(2, 2)) {
    const s = 2 * Math.sqrt(1 + m(0, 0) - m(1, 1) - m(2, 2));
    return {
      w: (m(2, 1) - m(1, 2)) / s,
      x: s / 4,
      y: (m(0, 1) + m(1, 0)) / s,
      z: (m(0, 2) + m(2, 0)) / s,
    };
  }
  if (m(1, 1) > m(2, 2)) {
    const s = 2 * Math.sqrt(1 + m(1, 1) - m(0, 0) - m(2, 2));
    return {
      w: (m(0, 2) - m(2, 0)) / s,
      x: (m(0, 1) + m(1, 0)) / s,
      y: s / 4,
      z: (m(1, 2) + m(2, 1)) / s,
    };
  }
  const s = 2 * Math.sqrt(1 + m(2, 2) - m(0, 0) - m(1, 1));
  return {
    w: (m(1, 0) - m(0, 1)) / s,
    x: (m(0, 2) + m(2, 0)) / s,
    y: (m(1, 2) + m(2, 1)) / s,
    z: s / 4,
  };
}

/** The 2σ ellipsoid of a 6×6 pose covariance's position block, centred on `position`. */
export function uncertainty(
  position: Vec3,
  covariance: ArrayLike<number>,
  color: Color,
): Sphere | undefined {
  const block = [0, 1, 2].map((i) => [0, 1, 2].map((j) => covariance[i * 6 + j] ?? 0));
  if (block.every((row) => row.every((value) => value === 0))) {
    return undefined;
  }
  const { values, vectors } = symmetricEigen(block);
  // A right-handed frame, so the matrix is a rotation
  const [e0, e1] = [0, 1].map((j) => vectors.map((row) => row[j]!)) as [number[], number[]];
  const e2 = [
    e0[1]! * e1[2]! - e0[2]! * e1[1]!,
    e0[2]! * e1[0]! - e0[0]! * e1[2]!,
    e0[0]! * e1[1]! - e0[1]! * e1[0]!,
  ];
  const rotation = [0, 1, 2].map((i) => [e0[i]!, e1[i]!, e2[i]!]);
  const diameter = (variance: number) => 4 * Math.sqrt(Math.max(variance, 0));
  return {
    pose: { position, orientation: quaternionOf(rotation) },
    size: { x: diameter(values[0]!), y: diameter(values[1]!), z: diameter(values[2]!) },
    color,
  };
}

function entity(
  id: string,
  frameId: string,
  timestamp: Time,
  { frameLocked }: { frameLocked: boolean },
): SceneEntity {
  return {
    timestamp,
    frame_id: frameId,
    id,
    lifetime: { sec: 0, nsec: 0 },
    frame_locked: frameLocked,
    metadata: [],
    arrows: [],
    cubes: [],
    spheres: [],
    cylinders: [],
    lines: [],
    triangles: [],
    texts: [],
    models: [],
  };
}

function outline(shape: Shape, pose: Pose, color: Color, thickness: number): Line[] {
  const line = (type: Line["type"], points: Vec3[]): Line => ({
    type,
    pose: { position: pose.position, orientation: pose.orientation },
    thickness,
    scale_invariant: false,
    points,
    color,
    colors: [],
    indices: [],
  });
  return [
    ...shape.lines.map((points) => line(LINE_STRIP, points)),
    ...shape.panels.map(({ corners }) => line(LINE_LOOP, corners)),
  ];
}

function text(pose: PosePrimitive, value: string, color: Color, fontSize: number): Text {
  return { pose, billboard: true, font_size: fontSize, scale_invariant: true, color, text: value };
}

/** Each prop where sub_vision has it: outline, the way through, 2σ ellipsoid, name and labels. */
export function propsToScene(message: PropArray): SceneUpdate {
  const entities = message.props.map((prop) => {
    const { pose, covariance } = prop.pose;
    const timestamp = { sec: prop.header.stamp.sec, nsec: prop.header.stamp.nanosec };
    const color = { ...classColor(prop.name), a: 1 };
    // One entity per name, replaced by each message, so the prop is where it was last estimated
    const out = entity(`prop/${prop.name}`, prop.header.frame_id, timestamp, { frameLocked: true });
    const shape = SHAPES[prop.name];
    if (shape) {
      out.lines = outline(shape, pose, color, 0.05);
      const labels = new Map(prop.labels.map(({ key, value }) => [key, value]));
      for (const { key, corners } of shape.panels) {
        const value = labels.get(key);
        if (value != undefined) {
          out.texts.push(text(at(pose, centroid(corners)), value, WHITE, 14));
        }
      }
    }
    out.arrows.push({
      pose: at(pose, point(-1.0, 0, -0.8)),
      shaft_length: 1.4,
      shaft_diameter: 0.04,
      head_length: 0.25,
      head_diameter: 0.12,
      color,
    });
    const ellipsoid = uncertainty(pose.position, covariance, { ...color, a: 0.25 });
    if (ellipsoid) {
      out.spheres.push(ellipsoid);
    }
    out.texts.push(
      text(at(pose, point(0, 0, 0.35)), `${prop.name} ×${prop.times_seen}`, color, 14),
    );
    out.metadata = prop.labels.map(({ key, value }) => ({ key, value }));
    return out;
  });
  return { deletions: [], entities };
}

/** Each frame's fits, in the camera's frame at the frame's stamp; the previous frame's are cleared. */
export function detectionsToScene(message: DetectionArray): SceneUpdate {
  const timestamp = { sec: message.header.stamp.sec, nsec: message.header.stamp.nanosec };
  const entities: SceneEntity[] = [];
  message.detections.forEach((found, i) => {
    if (!found.pose_valid) {
      return;
    }
    const name = found.detection.results[0]?.hypothesis.class_id ?? "";
    const color = { ...classColor(name), a: 0.6 };
    const pose = found.pose.pose;
    const out = entity(`fit/${i}`, message.header.frame_id, timestamp, { frameLocked: false });
    const shape = SHAPES[name];
    if (shape) {
      out.lines = outline(shape, pose, color, 0.02);
    } else {
      out.spheres.push({
        pose: { position: pose.position, orientation: IDENTITY },
        size: point(0.2, 0.2, 0.2),
        color,
      });
    }
    entities.push(out);
  });
  return { deletions: [{ timestamp, type: DELETE_ALL, id: "" }], entities };
}
