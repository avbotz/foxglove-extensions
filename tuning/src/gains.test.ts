import { describe, expect, it } from "vitest";

import {
  bandwidthOf,
  changedParams,
  elementLabels,
  gainAxisOf,
  gainNames,
  gainsFor,
  groupOf,
  isNotSaved,
  paramRows,
  parseParam,
  toYaml,
  withElement,
} from "./gains";
import {
  PARAMETER_BOOL,
  PARAMETER_DOUBLE,
  PARAMETER_DOUBLE_ARRAY,
  PARAMETER_INTEGER_ARRAY,
  PARAMETER_STRING,
  PARAMETER_STRING_ARRAY,
  RosParam,
  fromParameterValue,
  sameParam,
  toParameterValue,
} from "../../common/params";

const doubles = (value: number[]): RosParam => ({ type: PARAMETER_DOUBLE_ARRAY, value });

describe("bandwidth shortcut", () => {
  it("round-trips a critically damped triple", () => {
    expect(gainsFor(0.8)).toEqual([1.92, 0.512, 2.4]);
    expect(bandwidthOf([1.92, 0.512, 2.4])).toBe(0.8);
    expect(bandwidthOf([1.92, 0.9, 2.4])).toBeUndefined();
    expect(bandwidthOf([0, 0, 0])).toBeUndefined();
  });

  it("finds an axis's kp, ki and kd", () => {
    expect(gainAxisOf("gains.pitch.kd")).toBe("pitch");
    expect(gainAxisOf("gains.pitch.integral_limit")).toBeUndefined();
    expect(gainAxisOf("gains.anti_windup")).toBeUndefined();
    expect(gainNames("z")).toEqual(["gains.z.kp", "gains.z.ki", "gains.z.kd"]);
  });

  it("puts an axis's kp, ki and kd on one row, and the rest on their own", () => {
    const double = (value: number): RosParam => ({ type: PARAMETER_DOUBLE, value });
    const params = new Map<string, RosParam>([
      ["safety.max_stamp_lead", double(0.05)],
      ["gains.x.kd", double(3)],
      ["gains.x.kp", double(3)],
      ["gains.x.ki", double(1)],
      ["gains.x.integral_limit", double(1)],
      ["gains.y.kp", double(3)],
      ["thruster_names", { type: PARAMETER_STRING_ARRAY, value: ["fwd_port_vert"] }],
      ["thrusters.fwd_port_vert.health", double(1)],
    ]);
    expect(paramRows(params).map((row) => [row.name, row.members.length, row.readOnly])).toEqual([
      ["gains.x", 3, false],
      ["gains.x.integral_limit", 1, false],
      ["gains.y.kp", 1, false],
      ["thruster_names", 1, true],
      ["thrusters.fwd_port_vert.health", 1, false],
      ["safety.max_stamp_lead", 1, false],
    ]);
    expect(paramRows(params)[0]!.members).toEqual(["gains.x.kp", "gains.x.ki", "gains.x.kd"]);
  });
});

describe("grouping and labels", () => {
  it("groups by prefix with the thrusters' names and health together", () => {
    expect(groupOf("gains.x.kp").title).toBe("Gains");
    expect(groupOf("thrusters.aft_stbd_vert.health").title).toBe("Thrusters");
    expect(groupOf("thruster_names").title).toBe("Thrusters");
    expect(groupOf("allocation.power_limit").title).toBe("Allocation");
    expect(groupOf("thruster_voltage").title).toBe("General");
    expect(groupOf("gains.x.kp").order).toBeLessThan(groupOf("safety.odometry.thrusters_off_after").order);
  });

  it("labels short double arrays", () => {
    expect(elementLabels("trajectory.yaw", doubles([0.6, 0.5, 1]))).toEqual(["v max", "a max", "j max"]);
    expect(elementLabels("model.drag.linear", doubles([1, 2, 3, 4, 5, 6]))).toEqual([
      "x",
      "y",
      "z",
      "roll",
      "pitch",
      "yaw",
    ]);
    expect(elementLabels("model.inertia", doubles([1, 2, 3]))).toEqual(["roll", "pitch", "yaw"]);
    expect(elementLabels("allocation.thruster_reversed", { type: PARAMETER_INTEGER_ARRAY, value: [] })).toBeUndefined();
  });
});

describe("parseParam", () => {
  it("parses each type and reports what does not fit", () => {
    expect(parseParam("[3, 5]", PARAMETER_INTEGER_ARRAY)).toEqual({ type: PARAMETER_INTEGER_ARRAY, value: [3, 5] });
    expect(parseParam("", PARAMETER_INTEGER_ARRAY)).toEqual({ type: PARAMETER_INTEGER_ARRAY, value: [] });
    expect(parseParam("1.5", PARAMETER_INTEGER_ARRAY)).toHaveProperty("error");
    expect(parseParam("true", PARAMETER_BOOL)).toEqual({ type: PARAMETER_BOOL, value: true });
    expect(parseParam("yes", PARAMETER_BOOL)).toHaveProperty("error");
    expect(parseParam(" 0.5 ", PARAMETER_DOUBLE)).toEqual({ type: PARAMETER_DOUBLE, value: 0.5 });
    expect(parseParam("", PARAMETER_DOUBLE)).toHaveProperty("error");
    expect(parseParam("marlin", PARAMETER_STRING)).toEqual({ type: PARAMETER_STRING, value: "marlin" });
  });

  it("sets one element of an array", () => {
    expect(withElement(doubles([1, 2, 3]), 1, 9)).toEqual(doubles([1, 9, 3]));
  });
});

describe("profile export", () => {
  it("nests dotted names and keeps doubles as doubles", () => {
    const params = new Map<string, RosParam>([
      ["gains.x.kp", { type: PARAMETER_DOUBLE, value: 3 }],
      ["gains.x.ki", { type: PARAMETER_DOUBLE, value: 1 }],
      ["gains.anti_windup", { type: PARAMETER_DOUBLE, value: 5 }],
      ["allocation.power_limit", { type: PARAMETER_DOUBLE, value: 0.6 }],
      ["thruster_names", { type: PARAMETER_STRING_ARRAY, value: ["fwd_port_vert"] }],
      ["safety.require_kill_cycle", { type: PARAMETER_BOOL, value: true }],
      ["robot_name", { type: PARAMETER_STRING, value: "marlin_v3" }],
    ]);
    expect(toYaml(params)).toBe(
      [
        "/**:",
        "  ros__parameters:",
        "    allocation:",
        "      power_limit: 0.6",
        "    gains:",
        "      anti_windup: 5.0",
        "      x:",
        "        ki: 1.0",
        "        kp: 3.0",
        "    robot_name: 'marlin_v3'",
        "    safety:",
        "      require_kill_cycle: true",
        "    thruster_names: ['fwd_port_vert']",
        "",
      ].join("\n"),
    );
  });

  it("exports what changed, never the layout, the names or the fault state", () => {
    const double = (value: number): RosParam => ({ type: PARAMETER_DOUBLE, value });
    const names: RosParam = { type: PARAMETER_STRING_ARRAY, value: ["fwd_port_vert"] };
    const baseline = new Map<string, RosParam>([
      ["gains.x.kd", double(3)],
      ["gains.y.kp", double(3)],
      ["thrusters.fwd_port_vert.health", double(1)],
      ["thruster_names", names],
      ["control_rate_hz", double(50)],
    ]);
    const current = new Map<string, RosParam>([
      ["gains.x.kd", double(3.0000000001)],
      ["gains.y.kp", double(4)],
      ["thrusters.fwd_port_vert.health", double(0)],
      ["thruster_names", names],
      ["control_rate_hz", double(100)],
    ]);
    expect([...changedParams(current, baseline).keys()]).toEqual(["gains.y.kp"]);
    expect([...changedParams(current, undefined).keys()]).toEqual(["gains.x.kd", "gains.y.kp"]);
    expect(isNotSaved("thrusters.fwd_port_vert.health")).toBe(true);
    expect(isNotSaved("thruster_names")).toBe(false);
  });
});

describe("parameter messages", () => {
  it("round-trips through rcl_interfaces/msg/ParameterValue", () => {
    const param = doubles([1.5, 2]);
    expect(sameParam(fromParameterValue(toParameterValue(param)), param)).toBe(true);
    const ints = { type: PARAMETER_INTEGER_ARRAY, value: [3, 5] };
    const message = toParameterValue(ints);
    expect(message.integer_array_value).toBeInstanceOf(BigInt64Array);
    expect(sameParam(fromParameterValue(message), ints)).toBe(true);
    expect(fromParameterValue({ type: 2, integer_value: 7n })).toEqual({ type: 2, value: 7 });
  });
});
