import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { bakeShot, compileShot, renderGraph, reviewMotion, sampleMotion } from '../src/index.ts';
import spec from './fixtures/outline-point.ts';

// The graph of a point of an outline: one of the points a region or a stroke is drawn through, or its centroid,
// frame by frame. The graph of the node shows where the node is; the point shows what its outline does.

const near = (got: number, want: number, what: string, eps = 1e-3): void => assert.ok(Math.abs(got - want) < eps, `${what}: ${got} against ${want}`);

test('outline point: the series follows a point of a line, or its centroid, in its layer and within its outline', async () => {
  const c = compileShot(spec);
  const bake = await bakeShot(c);
  // Without a point the series is what it was.
  assert.equal('point' in sampleMotion(c, bake), false);
  const bend = sampleMotion(c, bake, { point: { node: 'line', at: 1 } }).point!;
  assert.equal(bend.id, 'line');
  // Still, then it bends out by 60 units within its outline, then its group carries it 300 units to the right.
  near(bend.x[30]!, -400, 'still: x');
  near(bend.ownX[30]!, 0, 'still: within');
  near(bend.ownX[120]!, 60, 'bent: within');
  near(bend.x[120]!, -340, 'bent: x');
  near(bend.ownX[239]!, 60, 'carried: within stays');
  near(bend.x[239]!, -40, 'carried: x');
  // The ends of the line never move within it; its centroid moves a third of its middle point's way (two equal halves).
  const end = sampleMotion(c, bake, { point: { node: 'line', at: 0 } }).point!;
  near(end.ownX[120]! - end.ownX[30]!, 0, 'the end within its outline');
  near(end.ownY[120]!, -150, 'the end, y');
  const middle = sampleMotion(c, bake, { point: { node: 'line', at: 'centroid' } }).point!;
  near(middle.ownX[30]!, 0, 'centroid before the bend');
  near(middle.ownX[120]!, 30, 'centroid after the bend');
  // A region's centroid: the middle of the area it holds; its corner runs out as it grows.
  const pad = sampleMotion(c, bake, { point: { node: 'pad', at: 'centroid' } }).point!;
  near(pad.x[0]!, 400, 'centroid of the region, x');
  near(pad.y[200]!, 0, 'centroid of the region, y');
  const corner = sampleMotion(c, bake, { point: { node: 'pad', at: 2 } }).point!;
  near(corner.ownX[0]!, 40, 'corner at rest');
  near(corner.ownX[200]!, 80, 'corner grown');
  // What it refuses.
  assert.throws(() => sampleMotion(c, bake, { point: { node: 'nobody', at: 0 } }), /point: there is no node "nobody"/);
  assert.throws(() => sampleMotion(c, bake, { point: { node: 'rig', at: 0 } }), /point: "rig" is a group; a point of an outline belongs to a shape or a stroke/);
  assert.throws(() => sampleMotion(c, bake, { point: { node: 'line', at: 3 } }), /the line of "line" runs through 3 points \(0\.\.2\); there is no point 3/);
  assert.throws(() => sampleMotion(c, bake, { point: { node: 'line', at: -1 } }), /give the index of a point \(0, 1, \.\.\.\) or "centroid", got -1/);
  assert.throws(() => sampleMotion(c, bake, { point: { node: 'ball', at: 0 } }), /"ball" is a circle, which has no points of its own to follow; give "centroid"/);
  near(sampleMotion(c, bake, { point: { node: 'ball', at: 'centroid' } }).point!.y[0]!, 300, 'centroid of a circle');
});

test('outline point: the graph gives the point the large panel, and the travel of the outline a panel of its own', async () => {
  const c = compileShot(spec);
  const bake = await bakeShot(c);
  const { series, report } = reviewMotion(c, bake, { point: { node: 'line', at: 1 } });
  const graph = await renderGraph(series, { subject: 'line', point: 1, findings: report.findings });
  assert.equal(graph.png.subarray(1, 4).toString('ascii'), 'PNG');
  assert.deepEqual(graph.panels, [
    'speed of its point 1, px per frame',
    'position of its point 1 in its layer, units',
    'speed, px per frame',
    'travel of its outline, px per frame (its point that travels farthest)',
    'position in its layer, units',
  ]);
  // Without a point, a line whose outline changes still shows the travel the review judges.
  const plain = await renderGraph(reviewMotion(c, bake).series, { subject: 'line' });
  assert.deepEqual(plain.panels, ['speed, px per frame', 'travel of its outline, px per frame (its point that travels farthest)', 'position in its layer, units']);
  // A point the series did not follow is refused, by name.
  await assert.rejects(renderGraph(series, { subject: 'line', point: 'centroid' }), /the series follows no point "centroid" of "line"; sample it with point: \{ node: "line", at: "centroid" \}/);
  await assert.rejects(renderGraph(series, { subject: 'pad', point: 1 }), /the series follows no point 1 of "pad"/);
});

test('cli: graph --point writes the graph of a point of an outline', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const cli = join(root, 'bin', 'skink3.mjs');
  const scene = join(root, 'test', 'fixtures', 'outline-point.ts');
  const dir = mkdtempSync(join(tmpdir(), 'skink3-point-'));
  const run = (...args: string[]) => spawnSync(process.execPath, [cli, 'graph', scene, ...args, '--cache', join(dir, 'cache'), '--cpu'], { cwd: dir, encoding: 'utf8' });
  try {
    const one = run('--node', 'line', '--point', '1');
    assert.equal(one.status, 0, one.stderr);
    assert.match(one.stdout, /graph of line: frames 0-239, 5 panel\(s\): .*graph_line_p1\.png/);
    assert.ok(existsSync(join(dir, 'out', 'outline-point', 'graph_line_p1.png')));
    const centroid = run('--node', 'pad', '--point', 'centroid', '--from', '30', '--to', '200');
    assert.equal(centroid.status, 0, centroid.stderr);
    assert.ok(existsSync(join(dir, 'out', 'outline-point', 'graph_pad_centroid_00030-00200.png')));
    const bad = run('--node', 'line', '--point', 'middle');
    assert.notEqual(bad.status, 0);
    assert.match(bad.stderr, /--point is the index of a point \(0, 1, \.\.\.\) or "centroid", got "middle"/);
    const camera = run('--camera', '--point', '1');
    assert.notEqual(camera.status, 0);
    assert.match(camera.stderr, /--point is a point of the outline of a node; give it with --node/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
