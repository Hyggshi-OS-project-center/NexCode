import { spawn } from 'node:child_process';
import electronPath from 'electron';

const forceNoSandbox = process.argv.includes('--no-sandbox');
const args = process.platform === 'linux' || forceNoSandbox ? ['--no-sandbox', '.'] : ['.'];
const child = spawn(electronPath, args, { stdio: 'inherit', env: process.env });

child.on('error', (error) => {
  console.error(`Failed to start Electron: ${error.message}`);
  process.exitCode = 1;
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exitCode = code ?? 1;
});
