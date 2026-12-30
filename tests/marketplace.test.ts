import { afterEach, expect, it, vi } from 'vitest';
import { coachId, marketplaceVersion, newer } from '../src/core/updates';

afterEach(() => vi.unstubAllGlobals());

it('only upgrades to a strictly newer stable version', () => {
  expect(newer('0.10.0', '0.9.9')).toBe(true);
  expect(newer('0.9.10', '0.9.2')).toBe(true);
  expect(newer('1.0.0', '0.9.99')).toBe(true);
  for (const value of ['0.8.99', '0.9.0', '0.9.1-beta', '1..2', '01.0.1', null, 2]) {
    expect(newer(value, '0.9.0')).toBe(false);
  }
  expect(newer('1.0.0', 'local')).toBe(false);
});

function marketplace(extensionName = 'lean-coach', properties: unknown[] = []) {
  const extension = { publisher: { publisherName: 'james-chenyuhang987' }, extensionName,
    versions: [{ version:'0.10.0', properties }] };
  return Response.json({ results: [{ extensions: [extension] }] });
}

it('queries only the official extension and rejects other packages, previews and failed requests', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(marketplace())
    .mockResolvedValueOnce(marketplace('unrelated'))
    .mockResolvedValueOnce(marketplace('lean-coach', [{key:'Microsoft.VisualStudio.Code.PreRelease',value:'true'}]))
    .mockResolvedValueOnce(new Response(null,{status:503}));
  vi.stubGlobal('fetch', fetch);
  const signal = new AbortController().signal;
  expect(await marketplaceVersion(signal)).toBe('0.10.0');
  const [url, options] = fetch.mock.calls[0];
  expect(url).toBe('https://marketplace.visualstudio.com/_apis/public/gallery/extensionquery');
  expect(options.signal).toBe(signal);
  expect(JSON.parse(options.body).filters).toEqual([{criteria:[{filterType:7,value:coachId}],pageNumber:1,pageSize:1}]);
  for (let i=0; i<3; i++) await expect(marketplaceVersion(signal)).rejects.toThrow();
});
