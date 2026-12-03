import { describe, expect, it } from 'vitest';
import { claudeDesktopConfigFile, mcpPlan, showCommand } from './setup-mcp.js';

const base = { home: '/h', platform: 'linux' as NodeJS.Platform };

describe('mcpPlan', () => {
  it('signs in through the browser by default and writes no key', () => {
    for (const c of ['claude', 'codex', 'gemini', 'antigravity', 'cursor', 'claude-desktop'] as const) {
      const p = mcpPlan(c, base);
      expect(p.storesKey).toBe(false);
      expect(JSON.stringify(p)).not.toContain('Bearer');
    }
    expect(mcpPlan('claude', base)).toMatchObject({ command: 'claude', args: ['mcp', 'add', '--transport', 'http', '--scope', 'user', 'wavespeed', 'https://api.wavespeed.ai/mcp'] });
    expect(mcpPlan('antigravity', base)).toMatchObject({ command: 'agy', args: ['mcp', 'add', 'wavespeed', 'https://api.wavespeed.ai/mcp'] });
  });

  it('puts the key in a header with --key, flags before the name', () => {
    const p = mcpPlan('antigravity', { ...base, apiKey: 'wsk_x' });
    expect(p).toMatchObject({ args: ['mcp', 'add', '--header', 'Authorization: Bearer wsk_x', 'wavespeed', 'https://api.wavespeed.ai/mcp'], storesKey: true });
    expect(mcpPlan('gemini', { ...base, apiKey: 'wsk_x' })).toMatchObject({ storesKey: true });
    // Claude Code's --header is variadic: name and URL must come before it.
    expect(mcpPlan('claude', { ...base, apiKey: 'wsk_x' })).toMatchObject({ args: ['mcp', 'add', '--transport', 'http', '--scope', 'user', 'wavespeed', 'https://api.wavespeed.ai/mcp', '--header', 'Authorization: Bearer wsk_x'] });
  });

  it('lets Codex read the key from the environment instead of storing it', () => {
    const p = mcpPlan('codex', { ...base, apiKey: 'wsk_x' });
    expect(p).toMatchObject({ args: ['mcp', 'add', 'wavespeed', '--url', 'https://api.wavespeed.ai/mcp', '--bearer-token-env-var', 'WAVESPEED_API_KEY'], storesKey: false, needsEnv: 'WAVESPEED_API_KEY' });
    expect(JSON.stringify(p)).not.toContain('wsk_x');
  });

  it('writes one mcpServers entry for config-file clients', () => {
    expect(mcpPlan('cursor', base)).toMatchObject({ file: '/h/.cursor/mcp.json', edits: [{ path: ['mcpServers', 'wavespeed'], value: { url: 'https://api.wavespeed.ai/mcp' } }] });
    expect(mcpPlan('claude-desktop', base)).toMatchObject({ edits: [{ value: { command: 'npx', args: ['-y', '@wavespeed/mcp@latest'] } }] });
  });
});

describe('helpers', () => {
  it('finds Claude Desktop config per platform', () => {
    expect(claudeDesktopConfigFile('/h', 'darwin')).toBe('/h/Library/Application Support/Claude/claude_desktop_config.json');
    expect(claudeDesktopConfigFile('/h', 'linux')).toBe('/h/.config/Claude/claude_desktop_config.json');
  });
  it('masks the key in displayed commands', () => {
    expect(showCommand('agy', ['mcp', 'add', '--header', 'Authorization: Bearer wsk_x', 'wavespeed'], 'wsk_x')).toBe('agy mcp add --header "Authorization: Bearer wsk_***" wavespeed');
  });
});
