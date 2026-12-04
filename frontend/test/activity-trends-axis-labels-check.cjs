const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../src/ActivityTimeTrends.jsx'), 'utf8');
const helper = source.slice(source.indexOf('function trendLabelIndices('), source.indexOf('function TrendGraph('));
const indices = vm.runInNewContext(helper + '\ntrendLabelIndices');
assert.equal(indices(0, 400).length, 0);
assert.equal(indices(1, 400).join(','), '0');
for (const count of [2, 3, 5, 8, 9, 10, 20, 21, 22, 23, 31, 90, 366]) {
  for (const available of [320, 650, 1024, 1366, 1920]) {
    const width = Math.max(320, available, count * 46 + 90) - 104;
    const labels = indices(count, width);
    assert.equal(labels[0], 0);
    assert.equal(labels.at(-1), count - 1);
    assert.ok(labels.length <= 9);
    for (let i = 1; i < labels.length; i++) {
      assert.ok(labels[i] > labels[i - 1]);
      assert.ok((labels[i] - labels[i - 1]) * width / (count - 1) >= 96 - 1e-8);
    }
  }
}
assert.match(source, /labelIndices\.has\(i\)/);
assert.match(source, /buckets\.map\(\(r,i\)=>value\(r,k\)!=null&&<circle/);
assert.match(source, /onPointerEnter=\{\(\)=>setSelected\(r.key\)\}/);
console.log('Axis label spacing, endpoint retention and interaction wiring checks passed');
