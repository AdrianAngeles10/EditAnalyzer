import { spawn } from 'node:child_process';

/** The program took too long, ran out of memory, or was stopped from outside. */
export class ToolStoppedError extends Error {}

/** The program ended by itself and reported that it could not do the work. */
export class ToolFailedError extends Error {}

export interface ToolLimits {
  seconds: number;
  memoryBytes: number;
  outputBytes: number;
}

const DEFAULT_LIMITS: ToolLimits = {
  seconds: 600,
  memoryBytes: 2 * 1024 ** 3,
  outputBytes: 250 * 1024 ** 2,
};

const MAX_TEXT = 1024 * 1024;

/**
 * Runs FFmpeg or FFprobe on a file we do not trust.
 * The operating system enforces the limits through prlimit, so they hold even if the program is
 * taken over by a malicious file. It also gets no environment, and so none of our passwords.
 */
export function runTool(tool: 'ffmpeg' | 'ffprobe', args: string[], limits: Partial<ToolLimits> = {}) {
  const { seconds, memoryBytes, outputBytes } = { ...DEFAULT_LIMITS, ...limits };
  return new Promise<string>((resolve, reject) => {
    const child = spawn(
      'prlimit',
      [
        `--as=${memoryBytes}`,
        `--fsize=${outputBytes}`,
        `--cpu=${Math.ceil(seconds * 2)}`,
        '--nofile=64',
        '--core=0',
        tool,
        ...args,
      ],
      { env: { PATH: process.env.PATH }, stdio: ['ignore', 'pipe', 'pipe'] },
    );

    let output = '';
    let errors = '';
    let stopped = '';
    const stop = (reason: string) => {
      stopped ||= reason;
      child.kill('SIGKILL');
    };
    const timer = setTimeout(() => stop(`took longer than ${seconds} seconds`), seconds * 1000);

    child.stdout.on('data', (chunk) => {
      output += chunk;
      if (output.length > MAX_TEXT) stop('wrote too much text');
    });
    child.stderr.on('data', (chunk) => {
      errors = (errors + chunk).slice(-2000);
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (code === 0) resolve(output);
      else if (stopped || signal) reject(new ToolStoppedError(`${tool} ${stopped || `was stopped by ${signal}`}`));
      else if (/cannot allocate memory/i.test(errors)) reject(new ToolStoppedError(`${tool} ran out of memory`));
      else reject(new ToolFailedError(`${tool} failed: ${errors.trim()}`));
    });
  });
}
