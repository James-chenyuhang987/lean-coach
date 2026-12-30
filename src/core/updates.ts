export const coachId = 'james-chenyuhang987.lean-coach';

function parts(version: unknown) {
  if (typeof version !== 'string' || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) return;
  const numbers = version.split('.').map(Number);
  return numbers.every(Number.isSafeInteger) ? numbers : undefined;
}

export function newer(candidate: unknown, current: string): candidate is string {
  const a = parts(candidate), b = parts(current);
  return !!a && !!b && (a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) > 0;
}

// Query metadata only. VS Code resolves compatibility, downloads and verifies
// the package using the fixed extension ID, never a URL from the response.
export async function marketplaceVersion(signal: AbortSignal): Promise<string> {
  const response = await fetch('https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery', {
    method: 'POST', signal, redirect: 'error',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json;api-version=7.2-preview.1' },
    body: JSON.stringify({
      filters: [{ criteria: [{ filterType: 7, value: coachId }], pageNumber: 1, pageSize: 1 }],
      flags: 1 | 16 | 512, // IncludeVersions, IncludeVersionProperties, IncludeLatestVersionOnly
    }),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Marketplace HTTP ${response.status}`);
  }
  const item = (await response.json()).results?.[0]?.extensions?.[0];
  const release = item?.versions?.[0];
  if (`${item?.publisher?.publisherName}.${item?.extensionName}` !== coachId ||
      !parts(release?.version) || !Array.isArray(release.properties) ||
      release.properties.some((p: {key: string; value: string}) =>
        p.key === 'Microsoft.VisualStudio.Code.PreRelease' && p.value === 'true')) {
    throw new Error('No stable Lean Coach release in Marketplace response');
  }
  return release.version;
}
