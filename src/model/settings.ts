import { t } from '../i18n';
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
  try { normalizeModelEndpoint(value); } catch { return t('请输入 HTTPS API 端点。本机服务也可用 http://localhost 或 127.0.0.1。','Enter an HTTPS endpoint. Local servers can also use http://localhost or 127.0.0.1.'); }
}

export async function editModelSettings(secrets: SecretStorage, ui: SettingsUI): Promise<boolean> {
  const prev = await savedProfile(secrets);
  const options = { ignoreFocusOut: true };
  if (prev) {
    const toggle = prev.localOnly ? t('启用 AI 辅助','Enable AI assistance') : t('只用本地教学','Use local explanations only');
    const choice = await ui.showQuickPick([toggle, t('修改模型设置并启用 AI 辅助','Edit model settings and enable AI')], {
      ...options, title: t('Lean Coach · 当前使用','Lean Coach · Using ') + (prev.localOnly ? t('本地教学','local explanations') : t(' AI 辅助','AI assistance')),
      placeHolder: prev.localOnly ? t('主动请求 AI 解释时会发送附近代码、目标、报错及启用的同类统计。','Asking AI sends nearby code, the goal, the error and any enabled history summary.') : t('切换到本地后停止模型请求，端点和密钥仍保留。','Local mode stops AI requests and keeps your endpoint and key.'),
    });
    if (choice === undefined) return false;
    if (choice === toggle) {
      await secrets.store(profileKey, JSON.stringify({ ...prev, localOnly: !prev.localOnly }));
      return true;
    }
  }
  const endpointInput = await ui.showInputBox({
    ...options, title: t('Lean Coach 设置（1/3） · API 端点','Lean Coach (1/3) · API endpoint'),
    prompt: t(`默认 ${defaultModelEndpoint}。点击 AI 解释时会把附近代码、目标、报错和启用的同类统计发给此服务。`, `Default ${defaultModelEndpoint}. Asking AI sends nearby code, the goal, the error and enabled history summaries to this service.`),
    placeHolder: defaultModelEndpoint, value: prev?.endpoint ?? defaultModelEndpoint,
    validateInput: endpointError
  });
  if (endpointInput === undefined) return false;
  const endpoint = normalizeModelEndpoint(endpointInput);
  const sameEndpoint = endpoint === prev?.endpoint;
  const model = await ui.showInputBox({
    ...options, title: t('Lean Coach 设置（2/3） · 模型名称','Lean Coach (2/3) · Model name'),
    prompt: t('填写此端点提供的模型 ID。','Enter the model ID supported by this endpoint.'), value: sameEndpoint ? prev?.model : undefined,
    validateInput: value => value.trim().length > 0 && value.trim().length <= 256 ? undefined : t('请输入模型 ID（最多 256 个字符）。','Enter a model ID of up to 256 characters.')
  });
  if (model === undefined) return false;

  const keyTitle = t('Lean Coach 设置（3/3） · API Key','Lean Coach (3/3) · API key');
  let apiKey: string | undefined;
  let enterKey = true;
  if (sameEndpoint && prev?.apiKey) {
    const choice = await ui.showQuickPick([t('保留当前密钥','Keep current key'), t('更换密钥','Replace key'), t('清除密钥，使用免密服务','Clear key and use a service without authentication')], {
      ...options, title: keyTitle, placeHolder: t('选择此端点的认证方式','Choose how to authenticate with this endpoint')
    });
    if (choice === undefined) return false;
    if (choice === t('保留当前密钥','Keep current key')) apiKey = prev.apiKey;
    enterKey = choice === t('更换密钥','Replace key');
  }
  if (enterKey) {
    const input = await ui.showInputBox({
      ...options, title: keyTitle, password: true,
      prompt: t('输入 sk- 开头的 API Key。输入后按 Enter，设置会自动保存到 VS Code 密钥存储。','Enter an API key starting with sk-. Press Enter to save it in VS Code Secret Storage.'),
      validateInput: value => {
        const key = value.trim();
        if (/[^\x21-\x7e]/.test(key)) return t('请检查密钥是否包含空格、换行或其他无效字符。','Check the key for spaces, line breaks or invalid characters.');
        if (key && !key.startsWith('sk-')) return t('API Key 应以 sk- 开头，请检查后重试。','The API key must start with sk-.');
        return undefined;
      }
    });
    if (input === undefined) return false;
    apiKey = input.trim() || undefined;
  }
  await secrets.store(profileKey, JSON.stringify({ endpoint, model: model.trim(), apiKey }));
  return true;
}
