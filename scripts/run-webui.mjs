#!/usr/bin/env node
// Starts the studio service and the Vite dev server, waits until the page really
// answers through the proxy, then opens the browser.
//
// Why this exists: the product is exercised in the Web UI, not by calling the
// loopback API by hand. Every session used to re-derive the same three commands
// (service port, engine binary, vite port) and every session got one of them
// wrong. One command now, and the URL is printed even when a browser cannot be
// launched.
//
//   node scripts/run-webui.mjs            start (or reuse) and open the browser
//   node scripts/run-webui.mjs --no-open  start and only print the address
//   node scripts/run-webui.mjs --status   report what is up, start nothing
//
// Environment:
//   YUE_STUDIO_PORT   studio service port (default: 8791, else the next free one)
//   YUE_STUDIO_DATA_ROOT  data folder (default: the installed app's data folder,
//                         else %LOCALAPPDATA%\YuE2 Studio)
//   YUE_ENGINE_BIN    yue-server executable (default: the installed one, if any)
//   WEBUI_PORT        vite port (default: 3791)

import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const root = path.resolve(import.meta.dirname, '..');
const appDir = path.join(root, 'app');
const args = new Set(process.argv.slice(2));
const openBrowser = !args.has('--no-open');
const statusOnly = args.has('--status');

const WEBUI_PORT = Number(process.env.WEBUI_PORT || 3791);
const STUDIO_CANDIDATES = [Number(process.env.YUE_STUDIO_PORT) || 8791, 8793, 8795, 8797];

function say(line) {
  process.stdout.write(`${line}\n`);
}

async function responds(url, timeout = 900) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeout) });
    return response.status;
  } catch {
    return 0;
  }
}

function portFree(port) {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once('error', () => resolve(false));
    probe.once('listening', () => probe.close(() => resolve(true)));
    probe.listen(port, '127.0.0.1');
  });
}

// The installed app keeps its engine under its own resources folder. Borrowing it
// avoids a second copy of a multi-gigabyte runtime; the engine reads weights from
// the data folder it is handed, so nothing in the installed app changes.
function installedEngine() {
  const local = process.env.LOCALAPPDATA || process.env.APPDATA;
  if (!local) return null;
  const candidate = path.join(local, 'YuE2 Studio', 'resources', 'yue2-cpp', 'yue-server.exe');
  return existsSync(candidate) ? candidate : null;
}

// The desktop shell keeps its data beside the installed executable, so an install
// holds its weights and library in `%LOCALAPPDATA%\YuE2 Studio\data`. A bare
// service defaults to the parent folder instead, which hides every downloaded
// model and the whole library from the Web UI. Point at the folder the installed
// app actually uses whenever it is there.
function installedDataRoot() {
  const local = process.env.LOCALAPPDATA || process.env.APPDATA;
  if (!local) return null;
  const candidate = path.join(local, 'YuE2 Studio', 'data');
  return existsSync(candidate) ? candidate : null;
}

function studioBinary() {
  const name = process.platform === 'win32' ? 'music-server.exe' : 'music-server';
  for (const profile of ['debug', 'release']) {
    const candidate = path.join(root, 'target', profile, name);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

async function pickStudioPort() {
  for (const port of STUDIO_CANDIDATES) {
    if (await portFree(port)) return { port, reuse: false };
    // Occupied: fine only when it is this build already serving.
    if (await responds(`http://127.0.0.1:${port}/health`)) {
      const version = await responds(`http://127.0.0.1:${port}/v1/capabilities`);
      if (version) return { port, reuse: true };
    }
  }
  throw new Error(`no free studio port among ${STUDIO_CANDIDATES.join(', ')}`);
}

function prefix(chunk, tag) {
  const text = chunk.toString();
  for (const line of text.split(/\r?\n/)) {
    if (line.trim()) say(`  ${tag} ${line}`);
  }
}

async function waitFor(label, url, seconds) {
  const deadline = Date.now() + seconds * 1000;
  process.stdout.write(`  waiting for ${label}`);
  while (Date.now() < deadline) {
    if (await responds(url)) {
      say(' — ready');
      return true;
    }
    process.stdout.write('.');
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  say(' — timed out');
  return false;
}

function openUrl(url) {
  const opener =
    process.platform === 'win32'
      ? ['cmd.exe', ['/c', 'start', '', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];
  try {
    spawn(opener[0], opener[1], { detached: true, stdio: 'ignore' }).unref();
    return true;
  } catch {
    return false;
  }
}

const children = [];

function start(command, argv, options, tag) {
  const child = spawn(command, argv, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', (chunk) => prefix(chunk, tag));
  child.stderr.on('data', (chunk) => prefix(chunk, tag));
  child.once('exit', (code) => say(`  ${tag} exited (${code})`));
  children.push(child);
  return child;
}

function shutdown() {
  for (const child of children) {
    if (!child.killed) child.kill();
  }
}

const webuiUrl = `http://127.0.0.1:${WEBUI_PORT}/`;

if (statusOnly) {
  const page = await responds(webuiUrl);
  let service = 'not running';
  for (const candidate of STUDIO_CANDIDATES) {
    if (await responds(`http://127.0.0.1:${candidate}/health`)) {
      service = `port ${candidate} answers /health`;
      break;
    }
  }
  say(`web ui   ${webuiUrl} ${page ? `HTTP ${page}` : 'not running'}`);
  say(`service  ${service}`);
  process.exit(page && service !== 'not running' ? 0 : 1);
}

say('studio');
const { port: studioPort, reuse } = await pickStudioPort();
const serviceUrl = `http://127.0.0.1:${studioPort}`;

if (reuse) {
  say(`  reusing the service already on ${studioPort}`);
} else {
  const binary = studioBinary();
  if (!binary) {
    say('  no music-server build yet: run `cargo build -p music-server` first');
    process.exit(1);
  }
  const engine = process.env.YUE_ENGINE_BIN || installedEngine();
  const env = { ...process.env, YUE_STUDIO_PORT: String(studioPort) };
  if (engine) env.YUE_ENGINE_BIN = engine;
  if (!env.YUE_STUDIO_DATA_ROOT) {
    const dataRoot = installedDataRoot();
    if (dataRoot) env.YUE_STUDIO_DATA_ROOT = dataRoot;
  }
  say(`  ${path.relative(root, binary)} on ${studioPort}${engine ? `, engine ${engine}` : ', engine decided by the service'}`);
  if (env.YUE_STUDIO_DATA_ROOT) say(`  data ${env.YUE_STUDIO_DATA_ROOT}`);
  start(binary, [], { cwd: root, env }, 'service');
  if (!(await waitFor('the service', `${serviceUrl}/health`, 60))) process.exit(1);
}

say('web ui');
const alreadyServing = Boolean(await responds(webuiUrl));
if (alreadyServing) {
  say(`  reusing the dev server already on ${WEBUI_PORT}`);
} else {
  const viteBin = path.join(appDir, 'node_modules', 'vite', 'bin', 'vite.js');
  if (!existsSync(viteBin)) {
    say(`  vite is not installed in ${path.relative(root, appDir)} (npm install first)`);
    process.exit(1);
  }
  const env = { ...process.env, YUE_STUDIO_PROXY: serviceUrl };
  // The page imports app/data/changelog.json, which is generated and never
  // committed: `npm run dev` builds it through the predev hook, a direct vite
  // call does not, and the missing import then fails the whole page.
  execFileSync(process.execPath, [path.join(root, 'scripts', 'changelog.mjs')], { cwd: root, stdio: 'inherit' });
  start(process.execPath, [viteBin, '--port', String(WEBUI_PORT), '--strictPort'], { cwd: appDir, env }, 'vite');
  if (!(await waitFor('the dev server', webuiUrl, 90))) process.exit(1);
}

// The page can answer while the proxy target is wrong; prove the wiring too.
if (!(await waitFor('the proxy to the service', `${webuiUrl}health`, 20))) {
  say('  the page loads but /health does not reach the service: check YUE_STUDIO_PROXY');
  process.exit(1);
}

say('');
say(`open  ${webuiUrl}`);
say(`service ${serviceUrl}`);
if (openBrowser && !alreadyServing) {
  say(openUrl(webuiUrl) ? 'browser opened' : 'could not launch a browser, use the address above');
}

process.on('SIGINT', () => {
  shutdown();
  process.exit(0);
});
process.on('SIGTERM', () => {
  shutdown();
  process.exit(0);
});
