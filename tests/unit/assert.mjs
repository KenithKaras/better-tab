import assert from 'node:assert/strict';

export function runSuite(name, tests) {
  let passed = 0;
  return (async () => {
    for (const [label, fn] of tests) {
      await fn(assert);
      passed++;
    }
    console.log(`${name}: ${passed}/${tests.length} passed`);
  })();
}
