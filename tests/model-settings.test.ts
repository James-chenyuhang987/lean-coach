import { describe, expect, it, vi } from 'vitest';
import type { InputBoxOptions, SecretStorage } from 'vscode';
import { editModelSettings, readModelSettings } from '../src/model/settings';

type SettingsUI = Parameters<typeof editModelSettings>[1];
const base = 'https://first.example/v1';
const key = 'sk-test-only-original';

function memorySecrets(): SecretStorage {
  const values = new Map<string, string>();
  return {
    keys: async () => [...values.keys()],
    get: async name => values.get(name),
    store: async (name, value) => { values.set(name, value); },
    delete: async name => { values.delete(name); },
    onDidChange: () => ({ dispose() {} }),
  };
}

function wizard(answers: (string | undefined)[], choice?: string) {
  const showInputBox = vi.fn(async (_options: InputBoxOptions) => {
    if (answers.length === 0) throw new Error('Unexpected wizard prompt');
    return answers.shift();
  });
  const showQuickPick = vi.fn(async (items: string[]) => items.length === 2 ? '修改模型设置并启用 AI 辅助' : choice);
  return { ui: { showInputBox, showQuickPick } as unknown as SettingsUI, showInputBox, showQuickPick };
}

async function initialProfile() {
  const secrets = memorySecrets();
  const dialog = wizard([base, ' first-model ', key]);
  expect(await editModelSettings(secrets, dialog.ui)).toBe(true);
  return { secrets, dialog };
}

describe('model connection settings', () => {
  it('prefills the TrueMaaS relay endpoint for a new profile', async () => {
    const secrets = memorySecrets();
    const dialog = wizard(['https://truemaas.com/', 'demo-model', 'sk-demo-key']);
    await editModelSettings(secrets, dialog.ui);
    expect(dialog.showInputBox.mock.calls[0][0]).toMatchObject({ value: 'https://truemaas.com/' });
    expect(await readModelSettings(secrets)).toMatchObject({ endpoint: 'https://truemaas.com/v1/chat/completions' });
  });

  it('stores and reopens the full profile and prompts for the key with password masking', async () => {
    const { secrets, dialog } = await initialProfile();
    expect(await readModelSettings(secrets)).toEqual({
      endpoint: base + '/chat/completions', model: 'first-model', apiKey: key,
    });
    expect(dialog.showInputBox.mock.calls[2][0]).toMatchObject({ password: true });
    expect(JSON.stringify(dialog.showInputBox.mock.calls)).not.toContain(key);
  });

  it('keeps, replaces, or clears the key on the same normalized endpoint', async () => {
    const { secrets } = await initialProfile();
    const keep = wizard([base + '/chat/completions', 'second-model'], '保留当前密钥');
    expect(await editModelSettings(secrets, keep.ui)).toBe(true);
    expect(await readModelSettings(secrets)).toMatchObject({ model: 'second-model', apiKey: key });
    expect(keep.showInputBox).toHaveBeenCalledTimes(2);

    const replace = wizard([base, 'second-model', 'new-test-key'], '更换密钥');
    expect(await editModelSettings(secrets, replace.ui)).toBe(true);
    expect((await readModelSettings(secrets))?.apiKey).toBe('new-test-key');
    const clear = wizard([base + '/', 'second-model'], '清除密钥，使用免密服务');
    expect(await editModelSettings(secrets, clear.ui)).toBe(true);
    expect((await readModelSettings(secrets))?.apiKey).toBeUndefined();
    expect(clear.showInputBox).toHaveBeenCalledTimes(2);
  });

  it('asks for new credentials when the endpoint changes and accepts a keyless new service', async () => {
    const { secrets } = await initialProfile();
    const newBase = 'http://localhost:11434/v1';
    const dialog = wizard([newBase, 'local-model', '']);
    expect(await editModelSettings(secrets, dialog.ui)).toBe(true);
    expect(dialog.showQuickPick).toHaveBeenCalledTimes(1);
    expect(dialog.showInputBox.mock.calls[2][0].value).toBeUndefined();
    expect(await readModelSettings(secrets)).toEqual({
      endpoint: newBase + '/chat/completions', model: 'local-model', apiKey: undefined,
    });
  });

  it('pauses requests without losing the stored profile and requires an explicit resume', async () => {
    const {secrets} = await initialProfile();
    const original = await readModelSettings(secrets);
    const dialog = wizard([]);
    dialog.showQuickPick.mockResolvedValueOnce('只用本地教学');
    expect(await editModelSettings(secrets, dialog.ui)).toBe(true);
    expect(await readModelSettings(secrets)).toBeUndefined();
    dialog.showQuickPick.mockResolvedValueOnce(undefined);
    expect(await editModelSettings(secrets, dialog.ui)).toBe(false);
    expect(await readModelSettings(secrets)).toBeUndefined();
    dialog.showQuickPick.mockResolvedValueOnce('启用 AI 辅助');
    expect(await editModelSettings(secrets, dialog.ui)).toBe(true);
    expect(await readModelSettings(secrets)).toEqual(original);
    expect(dialog.showInputBox).not.toHaveBeenCalled();
  });

  it('preserves all previous settings after cancelling any wizard step', async () => {
    const { secrets } = await initialProfile();
    const original = await readModelSettings(secrets);
    for (const dialog of [
      wizard([undefined]),
      wizard(['https://new.example/v1', undefined]),
      wizard([base, 'changed-model'], undefined),
      wizard([base, 'changed-model', undefined], '更换密钥'),
      wizard(['https://new.example/v1', 'changed-model', undefined]),
    ]) {
      expect(await editModelSettings(secrets, dialog.ui)).toBe(false);
      expect(await readModelSettings(secrets)).toEqual(original);
    }
  });
});
