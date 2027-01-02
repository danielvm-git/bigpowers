// story: e90s04
// story: e90s05
// setup-catalogue.js — the tools `bigpowers setup` lists, and which of them it installs.
// Supported ids and the one global path each owns come from distribution-targets.yaml
// (owner: install). A tool the manifest does not list, or lists as owned by its package
// manager (e90s05), is shown as unsupported. Kept out of bin/setup.js so tests can read
// the supported set without running setup.

'use strict';

const { setupTarget } = require('./distribution-targets');

const CATALOGUE = [
  { id: 'claude', name: 'Claude Code', globalPath: '~/.claude', localPath: '.claude' },
  { id: 'antigravity', name: 'Antigravity', globalPath: '~/.gemini/config/plugins/bigpowers', localPath: '.agents/skills' },
  { id: 'augment', name: 'Augment', globalPath: '~/.augment', localPath: '.augment' },
  { id: 'cline', name: 'Cline', globalPath: '.clinerules', localPath: '.clinerules' },
  { id: 'codebuddy', name: 'CodeBuddy', globalPath: '~/.codebuddy', localPath: '.codebuddy' },
  { id: 'codex', name: 'Codex', globalPath: '~/.codex', localPath: '.codex' },
  { id: 'copilot', name: 'Copilot', globalPath: '~/.copilot', localPath: '.copilot' },
  { id: 'cursor', name: 'Cursor', globalPath: '~/.cursor', localPath: '.cursor' },
  { id: 'gemini', name: 'Gemini', globalPath: '~/.gemini/extensions/bigpowers', localPath: '.gemini' },
  { id: 'hermes', name: 'Hermes Agent', globalPath: '~/.hermes', localPath: '.hermes' },
  { id: 'mimo', name: 'MiMo Code', globalPath: '~/.mimocode', localPath: '.mimocode' },
  // story: e100s02
  { id: 'vibe', name: 'Mistral Vibe', globalPath: '~/.vibe', localPath: '.vibe' },
  { id: 'kilo', name: 'Kilo', globalPath: '~/.config/kilo', localPath: '.config/kilo' },
  { id: 'opencode', name: 'OpenCode', globalPath: '~/.config/opencode', localPath: '.config/opencode' },
  { id: 'pi', name: 'pi', globalPath: '~/.pi/agent/skills', localPath: '.pi/skills' },
  { id: 'qwen', name: 'Qwen Code', globalPath: '~/.qwen', localPath: '.qwen' },
  { id: 'trae', name: 'Trae', globalPath: '~/.trae', localPath: '.trae' },
  { id: 'windsurf', name: 'Windsurf', globalPath: '~/.codeium/windsurf', localPath: '.codeium/windsurf' },
  { id: 'zcode', name: 'ZCode', globalPath: '~/.zcode', localPath: '.zcode' },
];

/** @returns {{TOOLS: object[], SUPPORTED_IDS: Set<string>}} */
function setupCatalogue(root) {
  const TOOLS = CATALOGUE.map((tool) => {
    const target = setupTarget(root, tool.id);
    return target ? { ...tool, globalPath: target.globalPath } : { ...tool };
  });
  const SUPPORTED_IDS = new Set(TOOLS.map((t) => t.id).filter((id) => setupTarget(root, id)));
  if (setupTarget(root, 'agy')) SUPPORTED_IDS.add('agy');
  return { TOOLS, SUPPORTED_IDS };
}

module.exports = { setupCatalogue };
