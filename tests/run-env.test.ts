import { afterEach, describe, expect, it } from 'vitest';
import { cleanEnv, runEnv } from '../src/server/claudeRunner';

/**
 * Contract (v1.23.2): a QA run's Claude Code waits for its background agents instead of stopping them
 * 10 minutes after its last turn (the orchestrator ends its turn while its executors test), and does
 * not inherit the markers of a Claude session that started the app. The app's own time limit bounds it.
 */
describe('Environment of a QA run', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('waits for background agents, whatever the session that started the app had set', () => {
    process.env.CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS = '600000';
    process.env.CLAUDECODE = '1';
    const env = runEnv();
    expect(env.CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS).toBe('0');
    expect(env.CLAUDECODE).toBeUndefined();
    expect(env.PATH).toContain('/opt/homebrew/bin');
  });

  it('only QA runs wait: the translator and the assistant keep Claude Code\'s default', () => {
    process.env.CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS = '600000';
    expect(cleanEnv().CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS).toBeUndefined();
  });
});
