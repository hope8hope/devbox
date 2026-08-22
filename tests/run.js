/**
 * Node test runner: `node tests/run.js [filter]`.
 *
 * Requires Node 18 or newer (WebCrypto, Blob and fetch are used by the specs).
 * The browser runner at /tests/ executes exactly the same files.
 *
 * @module tests/run
 */

import { runAll, collected } from './harness.js';

// Node 18 exposes WebCrypto as a global, but only from 19 is it guaranteed.
// The library code targets browsers, so the shim belongs here, not in src/.
if (!globalThis.crypto || typeof globalThis.crypto.getRandomValues !== 'function') {
  const { webcrypto } = await import('node:crypto');
  globalThis.crypto = /** @type {any} */ (webcrypto);
}

await import('./all.js');

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const paint = (code, text) => (useColor ? `\u001b[${code}m${text}\u001b[0m` : text);
const green = (text) => paint('32', text);
const red = (text) => paint('31', text);
const dim = (text) => paint('90', text);
const bold = (text) => paint('1', text);

const [, , filter] = process.argv;

const major = Number(process.versions.node.split('.')[0]);
if (major < 18) {
  console.error(red(`DevBox tests need Node 18 or newer, this is ${process.versions.node}`));
  process.exit(1);
}

let currentSuite = '';
const summary = await runAll({
  filter,
  onResult(result) {
    if (result.suite !== currentSuite) {
      currentSuite = result.suite;
      console.log(`\n${bold(currentSuite)}`);
    }
    const time = result.durationMs >= 10 ? dim(` ${result.durationMs}ms`) : '';
    if (result.passed) {
      console.log(`  ${green('✓')} ${result.name}${time}`);
    } else {
      console.log(`  ${red('✗')} ${result.name}${time}`);
      console.log(`      ${red(String(result.error))}`);
    }
  },
});

const total = collected().length;
console.log('');
if (summary.failed === 0) {
  console.log(green(`${summary.passed} passing`) + dim(` (${summary.durationMs}ms)`));
} else {
  console.log(`${green(`${summary.passed} passing`)}  ${red(`${summary.failed} failing`)}`);
  console.log('');
  for (const result of summary.results.filter((entry) => !entry.passed)) {
    console.log(red(`  ${result.suite} › ${result.name}`));
    console.log(`    ${result.error}`);
  }
}
if (filter) console.log(dim(`filter "${filter}" selected ${summary.results.length} of ${total} tests`));

process.exit(summary.failed === 0 ? 0 : 1);
