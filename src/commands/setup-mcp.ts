import chalk from 'chalk';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { confirm } from '@inquirer/prompts';
import { getApiKey, userConfig } from '../lib/config.js';
import { emitJson, emitJsonError, info } from '../lib/log.js';
import { applyJson, revertJson, type JsonPrevious } from '../lib/setup-agents.js';
import { MCP_CLIENTS, MCP_URL, mcpPlan, showCommand, type McpClientId } from '../lib/setup-mcp.js';

export interface SetupMcpOptions {
  key?: boolean;
  dryRun?: boolean;
  undo?: boolean;
  yes?: boolean;
  json?: boolean;
}

interface McpFileState {
  file: string;
  previous: JsonPrevious[];
  existed: boolean;
}

const home = os.homedir();
const shown = (p: string) => p.replace(home, '~');

function onPath(cmd: string): boolean {
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  return (process.env.PATH ?? '').split(path.delimiter).some((d) => d && exts.some((e) => fs.existsSync(path.join(d, cmd + e))));
}

function run(command: string, args: string[], timeoutMs?: number): { ok: boolean; output: string } {
  const r = spawnSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32', timeout: timeoutMs });
  return { ok: r.status === 0, output: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() || (r.error?.message ?? '') };
}

/**
 * Codex's `mcp add` writes the entry, then runs the browser sign-in and waits for it.
 * In a terminal the user finishes it right there; elsewhere the entry is kept and the
 * sign-in is left for `codex mcp login`.
 */
function addWithSignIn(command: string, args: string[], json: boolean): { ok: boolean; output: string } {
  if (process.stdin.isTTY && !json) {
    const r = spawnSync(command, args, { stdio: 'inherit', shell: process.platform === 'win32' });
    return { ok: r.status === 0, output: r.error?.message ?? '' };
  }
  const r = run(command, args, 15_000);
  return { ok: r.ok || /Added (global )?MCP server/i.test(r.output), output: r.output };
}

function readJsonFile(file: string): Record<string, unknown> {
  if (!fs.existsSync(file)) return {};
  const raw = fs.readFileSync(file, 'utf8');
  if (raw.trim() === '') return {};
  const v = JSON.parse(raw);
  if (v && typeof v === 'object' && !Array.isArray(v)) return v;
  throw new Error(`${shown(file)} is not a JSON object`);
}

export async function runSetupMcp(clientId: string | undefined, opts: SetupMcpOptions): Promise<void> {
  const fail = (message: string): never => {
    if (opts.json) emitJsonError(message);
    else console.error(chalk.red('Error: ') + message);
    process.exit(1);
  };

  if (!clientId) {
    const rows = MCP_CLIENTS.map((c) => ({ client: c.id, name: c.name, found: c.id === 'cursor' || c.id === 'claude-desktop' ? null : onPath(c.command) }));
    if (opts.json) return emitJson(rows);
    info(chalk.bold('Add the WaveSpeed MCP server to:'));
    for (const r of rows) info(`  ${chalk.cyan(r.client.padEnd(15))} ${r.name.padEnd(15)} ${r.found === null ? chalk.gray('config file') : r.found ? chalk.green('found') : chalk.gray('not on PATH')}`);
    info('\nRun ' + chalk.cyan('wavespeed setup mcp <client>') + ' to sign in through your browser, or add --key to use your stored API key (servers, CI).');
    info(chalk.gray(`Other clients: add ${MCP_URL} by URL, or see https://wavespeed.ai/docs/mcp`));
    return;
  }

  const client = MCP_CLIENTS.find((c) => c.id === clientId);
  if (!client) return fail(`Unknown client "${clientId}". Choose one of: ${MCP_CLIENTS.map((c) => c.id).join(', ')}`);
  const id = client.id as McpClientId;

  let apiKey: string | undefined;
  if (opts.key && !opts.undo) {
    apiKey = getApiKey();
    if (!apiKey) return fail('No API key. Run `wavespeed login` first, or leave out --key to sign in through the browser.');
  }
  const plan = mcpPlan(id, { apiKey, home, platform: process.platform });

  // ----- command-line clients: the client's own `mcp add` / `mcp remove` -----
  if (plan.kind === 'cli') {
    if (!onPath(plan.command)) return fail(`${client.name} (\`${plan.command}\`) is not on PATH.`);
    if (opts.undo) {
      if (opts.dryRun) return void info(`Would run: ${showCommand(plan.command, plan.remove)}`);
      const r = run(plan.command, plan.remove);
      if (!r.ok) return fail(`${showCommand(plan.command, plan.remove)} failed: ${r.output.slice(0, 300)}`);
      if (opts.json) return emitJson({ client: id, removed: true });
      return void info(chalk.green(`Removed the wavespeed MCP server from ${client.name}.`));
    }
    if (opts.dryRun) {
      if (opts.json) return emitJson({ client: id, dry_run: true, command: showCommand(plan.command, plan.args, apiKey) });
      info(`Would run: ${chalk.cyan(showCommand(plan.command, plan.args, apiKey))}`);
      return void info(chalk.gray('Nothing changed.'));
    }
    if (plan.storesKey && !opts.yes) {
      if (!process.stdin.isTTY) return fail(`With --key, ${client.name} stores your API key in its own config. Re-run with --yes to allow that.`);
      info(chalk.yellow(`${client.name} will store your API key in its MCP config.`));
      if (!(await confirm({ message: 'Continue?', default: false }))) return fail('Cancelled; nothing changed.');
    }
    run(plan.command, plan.remove); // a re-run replaces the entry; "not found" is fine
    const r = plan.signsInDuringAdd ? addWithSignIn(plan.command, plan.args, !!opts.json) : run(plan.command, plan.args);
    if (!r.ok) return fail(`${showCommand(plan.command, plan.args, apiKey)} failed: ${r.output.slice(0, 300)}`);
    if (opts.json) return emitJson({ client: id, added: true, url: MCP_URL, auth: apiKey ? 'api_key' : 'oauth', needs_env: plan.needsEnv ?? null });
    info(chalk.green(`Added the wavespeed MCP server to ${client.name}`) + chalk.gray(` (${MCP_URL})`));
    if (plan.needsEnv) info(`\n${client.name} reads the key from ${chalk.bold(plan.needsEnv)}; set it in the shell that launches it.`);
    if (plan.signIn) info(`\n${plan.signIn}`);
    return void info(`Remove it with ${chalk.cyan(`wavespeed setup mcp ${id} --undo`)}.`);
  }

  // ----- config-file clients -----
  const states = (userConfig.get('setupMcp') ?? {}) as Record<string, McpFileState>;
  const forget = () => {
    const rest = { ...states };
    delete rest[id];
    userConfig.set('setupMcp', rest);
  };
  try {
    if (opts.undo) {
      const state = states[id];
      if (!state) return fail(`No recorded ${client.name} MCP setup to undo`);
      if (!fs.existsSync(state.file)) {
        if (!opts.dryRun) forget();
        return void info(chalk.yellow(`${shown(state.file)} is already gone; cleared the saved setup state.`));
      }
      const doc = revertJson(readJsonFile(state.file), state.previous);
      if (opts.dryRun) return void info(`Would restore ${shown(state.file)}.`);
      // A file we created goes away once it holds nothing but the emptied server list.
      const leftover = Object.keys(doc).filter((k) => !(k === 'mcpServers' && isEmptyServers(doc)));
      if (!state.existed && leftover.length === 0) fs.rmSync(state.file, { force: true });
      else fs.writeFileSync(state.file, JSON.stringify(doc, null, 2) + '\n');
      fs.rmSync(`${state.file}.wavespeed.bak`, { force: true });
      forget();
      if (opts.json) return emitJson({ client: id, removed: true, file: state.file });
      return void info(chalk.green(`Removed the wavespeed MCP server from ${shown(state.file)}.`));
    }

    const existed = fs.existsSync(plan.file);
    const { doc, previous } = applyJson(readJsonFile(plan.file), plan.edits);
    if (opts.dryRun) {
      if (opts.json) return emitJson({ client: id, dry_run: true, file: plan.file, will_create: !existed });
      info(`Would ${existed ? 'update' : 'create'} ${shown(plan.file)}${plan.storesKey ? chalk.gray(' (your API key would be stored in it)') : ''}`);
      return void info(chalk.gray('Nothing written.'));
    }
    if (plan.storesKey && !opts.yes) {
      if (!process.stdin.isTTY) return fail(`With --key, your API key is stored in ${shown(plan.file)}. Re-run with --yes to allow that.`);
      info(chalk.yellow(`Your API key will be stored in ${shown(plan.file)}.`));
      if (!(await confirm({ message: 'Continue?', default: false }))) return fail('Cancelled; nothing written.');
    }
    fs.mkdirSync(path.dirname(plan.file), { recursive: true });
    const bak = `${plan.file}.wavespeed.bak`;
    if (existed && !states[id] && !fs.existsSync(bak)) fs.copyFileSync(plan.file, bak);
    fs.writeFileSync(plan.file, JSON.stringify(doc, null, 2) + '\n', plan.storesKey ? { mode: 0o600 } : undefined);
    if (plan.storesKey) fs.chmodSync(plan.file, 0o600);
    // A re-run keeps the first run's undo data, so --undo goes back to before WaveSpeed was added.
    userConfig.set('setupMcp', { ...states, [id]: states[id] ?? { file: plan.file, previous, existed } });
    if (opts.json) return emitJson({ client: id, added: true, file: plan.file, auth: apiKey ? 'api_key' : id === 'claude-desktop' ? 'wavespeed_login' : 'oauth' });
    info(chalk.green(`${existed ? 'Updated' : 'Created'} ${shown(plan.file)}`));
    if (plan.signIn) info(`\n${plan.signIn}`);
    info(`Remove it with ${chalk.cyan(`wavespeed setup mcp ${id} --undo`)}.`);
  } catch (err: any) {
    return fail(err.message ?? String(err));
  }
}

function isEmptyServers(doc: Record<string, unknown>): boolean {
  const s = doc.mcpServers;
  return !!s && typeof s === 'object' && !Array.isArray(s) && Object.keys(s).length === 0;
}
