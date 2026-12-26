import { expect, test } from "bun:test";
import { estimateRefreshTarget } from "./refreshRate";

test("measure refresh despite occasional missed or early browser callbacks", () => {
  for (const hz of [60, 90, 120, 144, 165]) {
    const intervals = Array.from({ length: 40 }, (_, i) =>
      i === 0 ? 1 : (i % 3 === 0 ? 2000 : 1000) / hz,
    );
    expect(estimateRefreshTarget(intervals)).toBe(Math.min(120, hz));
  }
});
