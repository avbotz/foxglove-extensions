import { describe, expect, it } from "vitest";

import { DetectionArray } from "./draw";
import {
  Prop,
  detectionsToScene,
  propsToScene,
  quaternionOf,
  rotate,
  symmetricEigen,
  uncertainty,
} from "./scene";

const IDENTITY = { x: 0, y: 0, z: 0, w: 1 };

function covariance(xx: number, yy: number, zz: number, xy = 0): number[] {
  const c = new Array<number>(36).fill(0);
  c[0] = xx;
  c[7] = yy;
  c[14] = zz;
  c[1] = c[6] = xy;
  c[35] = 0.01;
  return c;
}

function gate(labels: Prop["labels"] = []): Prop {
  const yaw = Math.PI / 2;
  return {
    header: { stamp: { sec: 3, nanosec: 7 }, frame_id: "marlin_v3/odom" },
    name: "gate",
    pose: {
      pose: {
        position: { x: 5, y: 2, z: -0.2 },
        orientation: { x: 0, y: 0, z: Math.sin(yaw / 2), w: Math.cos(yaw / 2) },
      },
      covariance: covariance(0.04, 0.01, 0.0025),
    },
    times_seen: 42,
    labels,
  };
}

describe("rotate", () => {
  it("turns x into y about z by a quarter turn", () => {
    const q = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 };
    const r = rotate(q, { x: 1, y: 0, z: 0 });
    expect(r.x).toBeCloseTo(0);
    expect(r.y).toBeCloseTo(1);
    expect(r.z).toBeCloseTo(0);
  });
});

describe("quaternionOf", () => {
  it("handles a half turn, where the trace is -1", () => {
    const q = quaternionOf([
      [1, 0, 0],
      [0, -1, 0],
      [0, 0, -1],
    ]);
    expect(Math.abs(q.x)).toBeCloseTo(1);
    expect(q.w).toBeCloseTo(0);
  });
});

describe("symmetricEigen", () => {
  it("diagonalizes a correlated covariance", () => {
    const { values, vectors } = symmetricEigen([
      [2, 1, 0],
      [1, 2, 0],
      [0, 0, 5],
    ]);
    expect([...values].sort()).toEqual([expect.closeTo(1), expect.closeTo(3), expect.closeTo(5)]);
    const i = values.findIndex((v) => Math.abs(v - 3) < 1e-9);
    const e = vectors.map((row) => row[i]!);
    expect(Math.abs(e[0]!)).toBeCloseTo(Math.SQRT1_2);
    expect(Math.abs(e[1]!)).toBeCloseTo(Math.SQRT1_2);
  });
});

describe("uncertainty", () => {
  it("is the 2σ ellipsoid along the covariance's axes", () => {
    const sphere = uncertainty({ x: 0, y: 0, z: 0 }, covariance(0.04, 0.01, 0.0025), {
      r: 1,
      g: 1,
      b: 1,
      a: 1,
    })!;
    expect([sphere.size.x, sphere.size.y, sphere.size.z].sort()).toEqual([
      expect.closeTo(0.2),
      expect.closeTo(0.4),
      expect.closeTo(0.8),
    ]);
  });

  it("is turned to follow a correlation", () => {
    // Uncertain along x = y, sure across it
    const sphere = uncertainty({ x: 0, y: 0, z: 0 }, covariance(0.5, 0.5, 0.01, 0.49), {
      r: 1,
      g: 1,
      b: 1,
      a: 1,
    })!;
    const sizes = [sphere.size.x, sphere.size.y, sphere.size.z];
    const long = sizes.indexOf(Math.max(...sizes));
    const axis = rotate(
      sphere.pose.orientation,
      [
        { x: 1, y: 0, z: 0 },
        { x: 0, y: 1, z: 0 },
        { x: 0, y: 0, z: 1 },
      ][long]!,
    );
    expect(Math.abs(axis.x)).toBeCloseTo(Math.SQRT1_2);
    expect(Math.abs(axis.y)).toBeCloseTo(Math.SQRT1_2);
  });

  it("is left out without a covariance", () => {
    expect(
      uncertainty({ x: 0, y: 0, z: 0 }, new Array<number>(36).fill(0), { r: 1, g: 1, b: 1, a: 1 }),
    ).toBeUndefined();
  });
});

describe("propsToScene", () => {
  it("draws the gate in odom, posed as sub_vision has it", () => {
    const [entity] = propsToScene({ props: [gate()] }).entities;
    expect(entity).toMatchObject({
      id: "prop/gate",
      frame_id: "marlin_v3/odom",
      frame_locked: true,
    });
    expect(entity!.timestamp).toEqual({ sec: 3, nsec: 7 });
    // The posts and bar, and the two panels
    expect(entity!.lines).toHaveLength(3);
    expect(entity!.lines[0]!.pose.position).toEqual({ x: 5, y: 2, z: -0.2 });
    // The way through is the gate's x: odom +y at a yaw of a quarter turn
    const way = rotate(entity!.arrows[0]!.pose.orientation, { x: 1, y: 0, z: 0 });
    expect(way.y).toBeCloseTo(1);
    expect(entity!.spheres).toHaveLength(1);
    expect(entity!.texts.map((t) => t.text)).toEqual(["gate ×42"]);
  });

  it("names the role on each panel once it is read", () => {
    const [entity] = propsToScene({
      props: [
        gate([
          { key: "left_panel", value: "SURVEY" },
          { key: "right_panel", value: "SEARCH" },
        ]),
      ],
    }).entities;
    const texts = entity!.texts;
    expect(texts.map((t) => t.text)).toEqual(["SURVEY", "SEARCH", "gate ×42"]);
    // The left panel is on the gate's +y, odom -x at this yaw
    expect(texts[0]!.pose.position.x).toBeLessThan(5);
    expect(texts[1]!.pose.position.x).toBeGreaterThan(5);
  });

  it("draws a prop it has no shape for as its way through and uncertainty", () => {
    const [entity] = propsToScene({ props: [{ ...gate(), name: "buoy" }] }).entities;
    expect(entity!.lines).toHaveLength(0);
    expect(entity!.arrows).toHaveLength(1);
    expect(entity!.spheres).toHaveLength(1);
  });
});

describe("detectionsToScene", () => {
  const message = ({ poseValid }: { poseValid: boolean }): DetectionArray => ({
    header: { stamp: { sec: 9, nanosec: 1 }, frame_id: "marlin_v3/front_camera_optical" },
    detections: [
      {
        detection: {
          results: [{ hypothesis: { class_id: "gate", score: 0.9 } }],
          bbox: { center: { position: { x: 0, y: 0 }, theta: 0 }, size_x: 1, size_y: 1 },
          id: "",
        },
        keypoints: [],
        keypoint_scores: [],
        pose: {
          pose: { position: { x: 0.1, y: 0.4, z: 3 }, orientation: IDENTITY },
          covariance: [],
        },
        pose_valid: poseValid,
      },
    ],
  });

  it("draws each fit in the camera's frame at the frame's stamp, replacing the last frame's", () => {
    const scene = detectionsToScene(message({ poseValid: true }));
    expect(scene.deletions).toEqual([{ timestamp: { sec: 9, nsec: 1 }, type: 1, id: "" }]);
    expect(scene.entities).toHaveLength(1);
    expect(scene.entities[0]).toMatchObject({
      frame_id: "marlin_v3/front_camera_optical",
      frame_locked: false,
    });
    expect(scene.entities[0]!.lines[0]!.pose.position).toEqual({ x: 0.1, y: 0.4, z: 3 });
  });

  it("leaves out detections without a pose", () => {
    expect(detectionsToScene(message({ poseValid: false })).entities).toHaveLength(0);
  });
});
