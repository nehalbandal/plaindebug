import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function fail(message: string): number {
  process.stderr.write(`Error: ${message}\n`);
  return 2;
}

/** Reads a file, or stdin when the path is '-'. */
export function readBytes(path: string, label: string): { bytes: Buffer } | { error: string } {
  try {
    return { bytes: readFileSync(path === '-' ? 0 : path) };
  } catch (error) {
    const source = path === '-' ? 'stdin' : `file '${path}'`;
    return { error: `Unable to read ${label} from ${source}: ${messageOf(error)}` };
  }
}

/** Writes to a file, creating its folders, or to stdout without a path. Returns an error message if it fails. */
export function writeOutput(output: string, path: string | undefined): string | undefined {
  if (path === undefined) {
    process.stdout.write(output);
    return undefined;
  }
  try {
    const outputPath = resolve(path);
    mkdirSync(dirname(outputPath), { recursive: true });
    writeFileSync(outputPath, output, 'utf8');
    return undefined;
  } catch (error) {
    return `Unable to write output file '${path}': ${messageOf(error)}`;
  }
}
