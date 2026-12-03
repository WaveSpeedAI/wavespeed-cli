// `wavespeed setup mcp <client>`: add the WaveSpeed MCP server to an AI client.
// Clients with their own `mcp add` command are configured through it (the client
// owns its file format and its OAuth); clients that only read a JSON file get
// one key written, with the setup machinery's backup and undo.
import path from 'node:path';
import type { JsonEdit } from './setup-agents.js';

export const MCP_URL = 'https://api.wavespeed.ai/mcp';
export const MCP_NAME = 'wavespeed';
/** The key a --key setup reads at run time, for clients that can take it from the environment. */
export const MCP_KEY_ENV = 'WAVESPEED_API_KEY';

export type McpClientId = 'claude' | 'codex' | 'gemini' | 'antigravity' | 'cursor' | 'claude-desktop';

export interface McpCliPlan {
  kind: 'cli';
  command: string;
  args: string[];
  /** Run first so a re-run replaces the entry instead of failing on a duplicate name. */
  remove: string[];
  /** What the user does next to finish signing in, when the client signs in itself. */
  signIn?: string;
  /** The API key is passed to the client and stored in its own config. */
  storesKey: boolean;
  /** The client reads the key from this variable at run time. */
  needsEnv?: string;
  /** `mcp add` itself goes on to the browser sign-in and waits for it (Codex), so it must see the terminal. */
  signsInDuringAdd?: boolean;
}

export interface McpFilePlan {
  kind: 'file';
  file: string;
  edits: JsonEdit[];
  storesKey: boolean;
  signIn?: string;
}

export type McpPlan = McpCliPlan | McpFilePlan;

export interface McpClient {
  id: McpClientId;
  name: string;
  /** The executable we call (cli clients) or look for (file clients). */
  command: string;
}

export const MCP_CLIENTS: McpClient[] = [
  { id: 'claude', name: 'Claude Code', command: 'claude' },
  { id: 'codex', name: 'Codex', command: 'codex' },
  { id: 'gemini', name: 'Gemini CLI', command: 'gemini' },
  { id: 'antigravity', name: 'Antigravity', command: 'agy' },
  { id: 'cursor', name: 'Cursor', command: 'cursor' },
  { id: 'claude-desktop', name: 'Claude Desktop', command: 'claude-desktop' },
];

export function claudeDesktopConfigFile(home: string, platform: NodeJS.Platform, appData = process.env.APPDATA): string {
  if (platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');
  if (platform === 'win32') return path.join(appData || path.join(home, 'AppData', 'Roaming'), 'Claude', 'claude_desktop_config.json');
  return path.join(home, '.config', 'Claude', 'claude_desktop_config.json');
}

/**
 * What `setup mcp <client>` does. Without `apiKey` the client signs in through
 * the browser (OAuth) and no key is written anywhere; with it the key goes in
 * an Authorization header, for machines without a browser.
 */
export function mcpPlan(client: McpClientId, opts: { apiKey?: string; home: string; platform: NodeJS.Platform }): McpPlan {
  const { apiKey, home, platform } = opts;
  const bearer = apiKey ? `Authorization: Bearer ${apiKey}` : '';
  switch (client) {
    case 'claude':
      return {
        kind: 'cli',
        command: 'claude',
        // Claude Code's --header takes every value after it, so it goes last.
        args: ['mcp', 'add', '--transport', 'http', '--scope', 'user', MCP_NAME, MCP_URL, ...(apiKey ? ['--header', bearer] : [])],
        remove: ['mcp', 'remove', '--scope', 'user', MCP_NAME],
        signIn: apiKey ? undefined : 'In Claude Code run /mcp, pick wavespeed and approve the sign-in in your browser.',
        storesKey: !!apiKey,
      };
    case 'codex':
      // Codex reads a bearer token from an environment variable, so the key never lands in its config.
      return {
        kind: 'cli',
        command: 'codex',
        args: ['mcp', 'add', MCP_NAME, '--url', MCP_URL, ...(apiKey ? ['--bearer-token-env-var', MCP_KEY_ENV] : [])],
        remove: ['mcp', 'remove', MCP_NAME],
        signIn: apiKey ? undefined : `If the sign-in did not finish, run \`codex mcp login ${MCP_NAME}\` and approve it in your browser.`,
        storesKey: false,
        signsInDuringAdd: !apiKey,
        needsEnv: apiKey ? MCP_KEY_ENV : undefined,
      };
    case 'gemini':
      return {
        kind: 'cli',
        command: 'gemini',
        args: ['mcp', 'add', '--transport', 'http', '--scope', 'user', ...(apiKey ? ['--header', bearer] : []), MCP_NAME, MCP_URL],
        remove: ['mcp', 'remove', '--scope', 'user', MCP_NAME],
        signIn: `${apiKey ? '' : 'Gemini CLI opens the WaveSpeed sign-in in your browser the first time it uses the server. '}It runs MCP servers only in folders it trusts: accept the trust prompt on first start.`,
        storesKey: !!apiKey,
      };
    case 'antigravity':
      // agy wants flags before the name.
      return {
        kind: 'cli',
        command: 'agy',
        args: ['mcp', 'add', ...(apiKey ? ['--header', bearer] : []), MCP_NAME, MCP_URL],
        remove: ['mcp', 'remove', MCP_NAME],
        signIn: apiKey ? undefined : 'Antigravity opens the WaveSpeed sign-in in your browser the first time the agent uses the server.',
        storesKey: !!apiKey,
      };
    case 'cursor':
      return {
        kind: 'file',
        file: path.join(home, '.cursor', 'mcp.json'),
        edits: [{ path: ['mcpServers', MCP_NAME], value: apiKey ? { url: MCP_URL, headers: { Authorization: `Bearer ${apiKey}` } } : { url: MCP_URL } }],
        storesKey: !!apiKey,
        signIn: apiKey ? undefined : 'In Cursor open Settings → MCP, find wavespeed and click Connect to sign in.',
      };
    case 'claude-desktop':
      // Claude Desktop's config file only starts local commands. The local server signs in with
      // the WaveSpeed CLI's own login, so no key is written unless --key asks for it.
      return {
        kind: 'file',
        file: claudeDesktopConfigFile(home, platform),
        edits: [
          {
            path: ['mcpServers', MCP_NAME],
            value: apiKey
              ? { command: 'npx', args: ['-y', '@wavespeed/mcp@latest'], env: { [MCP_KEY_ENV]: apiKey } }
              : { command: 'npx', args: ['-y', '@wavespeed/mcp@latest'] },
          },
        ],
        storesKey: !!apiKey,
        signIn: 'Restart Claude Desktop. The server uses your `wavespeed login`; it needs Node.js 20 or later.',
      };
  }
}

/** A command line for display, with the key masked. */
export function showCommand(command: string, args: string[], apiKey?: string): string {
  const mask = (s: string) => (apiKey ? s.split(apiKey).join('wsk_***') : s);
  return [command, ...args].map((a) => (/[\s"]/.test(a) ? JSON.stringify(mask(a)) : mask(a))).join(' ');
}
