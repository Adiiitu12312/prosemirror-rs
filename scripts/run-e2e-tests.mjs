#!/usr/bin/env node
/**
 * ProseMirror-rs E2E Test Suite CLI Runner
 */
import { run, ExitCode } from '../tests/e2e/runner.js';

try {
  const exitCode = await run(process.argv.slice(2));
  process.exit(exitCode);
} catch (err) {
  console.error(`Runner error: ${err.message}`);
  process.exit(ExitCode.RUNNER_ERROR);
}
