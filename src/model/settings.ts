import type { SecretStorage, window } from 'vscode';
import { normalizeModelEndpoint, type ModelConfig } from './client';

// One encrypted record makes saving all three fields atomic, including across restarts.
const profileKey = 'leanCoach.model.profile.v1';
export const defaultModelEndpoint = 'https://truemaas.com/';
type SettingsUI = Pick<typeof window, 'showInputBox' | 'showQuickPick'>;

async function savedProfile(secrets: SecretStorage): Promise<(ModelConfig & { localOnly: boolean }) | undefined> {
  const stored = await secrets.get(profileKey);
  if (!stored) return undefined;
  try {
    const data = JSON.parse(stored);
    if (typeof data.endpoint === 'string' && typeof data.model === 'string' && data.model.trim()
      && (data.apiKey === undefined || typeof data.apiKey === 'string')) {
      return { endpoint: normalizeModelEndpoint(data.endpoint), model: data.model, apiKey: data.apiKey, localOnly: data.localOnly === true };
    }
  } catch { /* A malformed saved profile can be replaced from Settings. */ }
  return undefined;
}

// Every request reads through this gate, including manual requests and stories.
export async function readModelSettings(secrets: SecretStorage): Promise<ModelConfig | undefined> {
  const profile = await savedProfile(secrets);
  if (!profile || profile.localOnly) return;
  const { endpoint, model, apiKey } = profile;
  return { endpoint, model, apiKey };
}

function endpointError(value: string): string | undefined {
  try { normalizeModelEndpoint(value); } catch { return '请输入 HTTPS API 端点。本机服务也可用 http://localhost 或 127.0.0.1。'; }
}

export async function editModelSettings(secrets: SecretStorage, ui: SettingsUI): Promise<boolean> {
  const prev = await savedProfile(secrets);
  const options = { ignoreFocusOut: true };
  if (prev) {
    const toggle = prev.localOnly ? '启用 AI 辅助' : '只用本地教学';
    const choice = await ui.showQuickPick([toggle, '修改模型设置并启用 AI 辅助'], {
      ...options, title: 'Lean Coach · 当前使用' + (prev.localOnly ? '本地教学' : ' AI 辅助'),
      placeHolder: prev.localOnly ? '主动请求 AI 解释时会发送附近代码、目标、报错及启用的同类统计。' : '切换到本地后停止模型请求，端点和密钥仍保留。',
    });
    if (choice === undefined) return false;
    if (choice === toggle) {
      await secrets.store(profileKey, JSON.stringify({ ...prev, localOnly: !prev.localOnly }));
      return true;
    }
  }
  const endpointInput = await ui.showInputBox({
    ...options, title: 'Lean Coach 设置（1/3） · API 端点',
    prompt: `默认 ${defaultModelEndpoint}。点击 AI 解释时会把附近代码、目标、报错和启用的同类统计发给此服务。`,
    placeHolder: defaultModelEndpoint, value: prev?.endpoint ?? defaultModelEndpoint,
    validateInput: endpointError
  });
  if (endpointInput === undefined) return false;
  const endpoint = normalizeModelEndpoint(endpointInput);
  const sameEndpoint = endpoint === prev?.endpoint;
  const model = await ui.showInputBox({
    ...options, title: 'Lean Coach 设置（2/3） · 模型名称',
    prompt: '填写此端点提供的模型 ID。', value: sameEndpoint ? prev?.model : undefined,
    validateInput: value => value.trim().length > 0 && value.trim().length <= 256 ? undefined : '请输入模型 ID（最多 256 个字符）。'
  });
  if (model === undefined) return false;

  const keyTitle = 'Lean Coach 设置（3/3） · API Key';
  let apiKey: string | undefined;
  let enterKey = true;
  if (sameEndpoint && prev?.apiKey) {
    const choice = await ui.showQuickPick(['保留当前密钥', '更换密钥', '清除密钥，使用免密服务'], {
      ...options, title: keyTitle, placeHolder: '选择此端点的认证方式'
    });
    if (choice === undefined) return false;
    if (choice === '保留当前密钥') apiKey = prev.apiKey;
    enterKey = choice === '更换密钥';
  }
  if (enterKey) {
    const input = await ui.showInputBox({
      ...options, title: keyTitle, password: true,
      prompt: '输入 sk- 开头的 API Key。输入后按 Enter，设置会自动保存到 VS Code 密钥存储。',
      validateInput: value => {
        const key = value.trim();
        if (/[^\x21-\x7e]/.test(key)) return '请检查密钥是否包含空格、换行或其他无效字符。';
        if (key && !key.startsWith('sk-')) return 'API Key 应以 sk- 开头，请检查后重试。';
        return undefined;
      }
    });
    if (input === undefined) return false;
    apiKey = input.trim() || undefined;
  }
  await secrets.store(profileKey, JSON.stringify({ endpoint, model: model.trim(), apiKey }));
  return true;
}
