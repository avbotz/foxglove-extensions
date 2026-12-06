import { describe, expect, it } from "vitest";

import { DetectionArray, boxesOf, classColor, fitContain } from "./draw";

function detection(classId: string, score: number, range?: number) {
  return {
    detection: {
      results: [{ hypothesis: { class_id: classId, score } }],
      bbox: { center: { position: { x: 100, y: 50 }, theta: 0 }, size_x: 40, size_y: 20 },
      id: "",
    },
    keypoints: [
      { x: 85, y: 45 },
      { x: 115, y: 45 },
    ],
    keypoint_scores: [0.9, 0.2],
    pose: {
      pose: { position: { x: 0, y: 0, z: range ?? 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } },
      covariance: new Array<number>(36).fill(0),
    },
    pose_valid: range != undefined,
  };
}

describe("boxesOf", () => {
  it("turns centered boxes into corners and labels them", () => {
    const message: DetectionArray = {
      header: { stamp: { sec: 1, nanosec: 0 }, frame_id: "cam" },
      detections: [detection("gate", 0.91, 2.34), detection("buoy", 0.2)],
    };
    const boxes = boxesOf(message, 0.5);
    expect(boxes).toHaveLength(1);
    expect(boxes[0]).toMatchObject({ x: 80, y: 40, width: 40, height: 20, label: "gate 0.91 2.3 m" });
    expect(boxes[0]!.keypoints).toEqual([{ x: 85, y: 45 }]);
    expect(boxesOf(message, 0)).toHaveLength(2);
  });
});

describe("classColor", () => {
  it("is stable and differs between classes", () => {
    expect(classColor("gate")).toEqual(classColor("gate"));
    expect(classColor("gate")).not.toEqual(classColor("buoy"));
  });

  it("is a bright color", () => {
    const { r, g, b } = classColor("gate");
    // HSL lightness 55%: the brightest and darkest channels average to 0.55.
    expect((Math.max(r, g, b) + Math.min(r, g, b)) / 2).toBeCloseTo(0.55);
  });
});

describe("fitContain", () => {
  it("letterboxes a wide image in a tall box", () => {
    expect(fitContain(200, 100, 100, 100)).toEqual({ scale: 0.5, dx: 0, dy: 25 });
  });
});
