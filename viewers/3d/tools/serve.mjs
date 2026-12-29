// The server that a tool looks at the works with.
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { engine } from './project.mjs';

/** The address of the server at PORT. Without PORT it is a server of its own, which ends with the tool. */
export async function serve() {
  if (process.env.PORT) return `http://localhost:${process.env.PORT}`;
  const server = spawn(process.execPath, [join(engine, 'server.mjs')], { env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'] });
  process.once('exit', () => server.kill());
  for await (const line of createInterface({ input: server.stdout })) if (line.startsWith('http:')) return line.replace(/\/$/, '');
  throw new Error('The server ended before it told its address');
}
