import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// The stat preview maths lives inside report-template/site.html between STATS-BEGIN and STATS-END markers.
const code = readFileSync("report-template/site.html", "utf8").split("// STATS-BEGIN")[1].split("// STATS-END")[0];
const { interp, previewStats } = new Function(`${code}; return { interp, previewStats };`)() as {
  interp: (p: [number, number][], v: number) => number;
  previewStats: (cur: Record<string, number>, inv: Record<string, number>, curves: Record<string, [number, number][]>, out: object[], into: object[]) => Record<string, number>;
};

test("stat curve: linear between points, flat outside them, halves to even", () => {
  const c: [number, number][] = [[100, 100], [0, 20]];
  assert.equal(interp(c, 50), 60);
  assert.equal(interp(c, -10), 20);
  assert.equal(interp(c, 130), 100);
  assert.equal(interp([[0, 0], [2, 1]], 1), 0);
  assert.equal(interp([[0, 0], [2, 3]], 1), 2);
});

test("stat preview: the current number plus what the curve makes of the swap", () => {
  const cur = { Range: 52, Handling: 40, Magazine: 30, Zoom: 14 };
  const curves: Record<string, [number, number][]> = { Range: [[0, 20], [100, 100]], Magazine: [[0, 20], [100, 60]] };
  const next = previewStats(cur, { Range: 40, Handling: 40, Magazine: 25 }, curves, [{ Range: 10 }], [{ Range: 20, Handling: -5, Magazine: 50, Velocity: 3 }]);
  assert.equal(next.Range, 52 + (interp(curves.Range, 50) - interp(curves.Range, 40)));
  assert.equal(next.Handling, 35, "a stat with no curve moves one for one");
  assert.equal(next.Magazine, 50);
  assert.equal(next.Zoom, 14);
  assert.equal("Velocity" in next, false, "a stat the weapon doesn't show isn't added");
  assert.deepEqual(previewStats(cur, {}, curves, [{ Range: 10 }], [{ Range: 10 }]), cur, "no change reads as the game shows it");
});
