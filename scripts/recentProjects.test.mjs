import { test } from "node:test";
import assert from "node:assert/strict";
import { withProject } from "../src/lib/recentProjects.ts";

test("the newest project goes first, once, and the list stays short", () => {
  let list = [];
  for (let i = 0; i < 10; i++) list = withProject(list, { path: `C:\\p${i}.glyphsproject`, styles: i });
  assert.equal(list.length, 8);
  assert.equal(list[0].styles, 9);
  list = withProject(list, { path: "c:/P5.glyphsproject", styles: 50 });
  assert.equal(list.length, 8);
  assert.deepEqual(list.map((p) => p.styles).slice(0, 3), [50, 9, 8]);
});
