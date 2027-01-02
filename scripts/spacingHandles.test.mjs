import { test } from "node:test";
import assert from "node:assert/strict";
import { dragSide } from "../src/lib/spacingHandles.ts";

const m = { lsb: 80, rsb: 80, width: 680 };

test("dragging a sidebearing line changes that side", () => {
  assert.deepEqual(dragSide("left", -10, m), { lsb: 90, width: 690 });
  assert.deepEqual(dragSide("right", 10, m), { width: 690 });
  // An empty glyph has only a width, which never goes below nothing.
  assert.deepEqual(dragSide("left", 10, { lsb: null, rsb: null, width: 500 }), { width: 490 });
  assert.deepEqual(dragSide("right", -900, m), { width: 0 });
});
