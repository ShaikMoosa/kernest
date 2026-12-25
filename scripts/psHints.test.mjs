// SMO-497: PostScript hints made from and dragged onto nodes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ghostOf, hintsFromNodes, linkHints, moveHintEdge, unlinked } from "../src/lib/psHints.ts";

const on = (x, y) => ({ x, y, kind: "line", smooth: false });
const bar = (x) => ({ closed: true, nodes: [on(x, 0), on(x + 100, 0), on(x + 100, 700), on(x, 700)] });
const paths = [bar(80), bar(420)];

test("two nodes make a linked stem, origin on the lower one", () => {
  assert.deepEqual(hintsFromNodes(paths, [[0, 1], [0, 0]], false, 250), [
    { horizontal: false, position: 80, width: 100, origin: [0, 0], target: [0, 1] },
  ]);
});

test("one node makes a ghost on the side the middle gives", () => {
  assert.equal(hintsFromNodes(paths, [[0, 2]], true, 300)[0].ghostTop, true);
  assert.equal(hintsFromNodes(paths, [[0, 0]], true, 300)[0].ghostTop, false);
});

test("pairs on separate paths make a stem each", () => {
  const made = hintsFromNodes(paths, [[0, 0], [0, 1], [1, 0], [1, 1]], false, 250);
  assert.deepEqual(made.map((h) => [h.position, h.width]), [[80, 100], [420, 100]]);
});

test("dragging a marker moves that edge and links it to the node", () => {
  const [stem] = hintsFromNodes(paths, [[0, 0], [0, 1]], false, 250);
  const wider = moveHintEdge(paths, stem, "size", 520, [1, 1]);
  assert.deepEqual([wider.position, wider.width, wider.target], [80, 440, [1, 1]]);
  const loose = moveHintEdge(paths, stem, "origin", 60, null);
  assert.deepEqual([loose.position, loose.width, loose.origin, loose.target], [60, 120, undefined, undefined]);
});

test("a stem made a ghost marks its top edge", () => {
  const [stem] = hintsFromNodes(paths, [[0, 0], [0, 2]], true, 300);
  assert.deepEqual(ghostOf(stem), { horizontal: true, position: 700, width: 0, ghostTop: true, origin: [0, 2] });
});

test("autohints link to the nodes on their edges; typed numbers unlink", () => {
  const [h] = linkHints(paths, [{ horizontal: true, position: 0, width: 700 }]);
  assert.deepEqual([h.origin, h.target], [[0, 0], [0, 2]]);
  assert.equal(unlinked(h).origin, undefined);
});
