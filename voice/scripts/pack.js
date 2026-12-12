import { execFileSync } from 'node:child_process';
import { chmod, cp, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { nightLineToken } from './night-line-config.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const voice = path.join(root, 'voice');
if (!process.env.BACKEND_API_TOKEN) {
  process.loadEnvFile(path.join(voice, 'examples/server/.env.shengwang'));
}
const token = nightLineToken(process.env.BACKEND_API_TOKEN, 'sniper');
const origin = new URL(process.env.GLASSES_BACKEND_URL || 'http://127.0.0.1:8800');
const usb = origin.protocol === 'http:' && origin.hostname === '127.0.0.1';
if ((!usb && origin.protocol !== 'https:') || origin.username || origin.password ||
    origin.pathname !== '/' || origin.search || origin.hash) {
  throw new Error('GLASSES_BACKEND_URL 应为服务的 HTTPS 来源地址或 USB 调试地址。');
}
const output = path.resolve(process.argv[2] || path.join(root, 'dist', usb
  ? 'sniper-missions-local.aix' : 'sniper-missions-cloud.aix'));
const cli = fileURLToPath(import.meta.resolve('@yodaos-pkg/aix-cli'));
const build = await mkdtemp(path.join(tmpdir(), 'two-lamps-'));
const stage = path.join(build, 'app');
try {
  const agentFiles = ['app.json', 'AGENTS.md', '.aix/agent-id', 'pages', 'assets'];
  for (const name of await readdir(root)) {
    if (name.endsWith('.js') && !name.endsWith('.local.js')) agentFiles.push(name);
  }
  for (const name of agentFiles) {
    await cp(path.join(root, name), path.join(stage, name), { recursive: true });
  }

  const sdk = path.join(stage, 'lib/agora-aiui');
  const client = path.join(stage, 'lib/night-line');
  await cp(path.join(voice, 'sdk'), sdk, { recursive: true });
  await cp(path.join(voice, 'LICENSE'), path.join(sdk, 'LICENSE'));
  await mkdir(client, { recursive: true });
  await cp(path.join(voice, 'examples/night-line/pages/call/client.js'), path.join(client, 'client.js'));
  const config = { backendURL: origin.origin, provider: 'shengwang', microphoneMode: 'full-duplex' };
  const module = 'export default { ...' + JSON.stringify(config) +
    ', async authorization() { return ' + JSON.stringify('Bearer ' + token) + '; } };\n';
  await writeFile(path.join(client, 'configuration.js'), module, { mode: 0o600 });
  await mkdir(path.dirname(output), { recursive: true });
  execFileSync(process.execPath, [cli, 'check', stage], { stdio: 'inherit' });
  const archive = path.join(build, 'agent.aix');
  execFileSync(process.execPath, [cli, 'pack', stage, '-o', archive, '-O'], { stdio: 'inherit' });
  await chmod(archive, 0o600);
  await cp(archive, output);
  await chmod(output, 0o600);
  console.log('安装包', output, '服务', origin.origin);
} finally {
  await rm(build, { recursive: true, force: true });
}
