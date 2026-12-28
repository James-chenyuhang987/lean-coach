import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const versionPattern = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const valid = tags => tags.filter(tag => versionPattern.test(tag));
function compare(a, b) {
  const [x,y,z] = a.slice(1).split('.').map(Number);
  const [i,j,k] = b.slice(1).split('.').map(Number);
  return x-i || y-j || z-k;
}

// Treat package.json as a version floor. Only the runner's copy is updated.
// A retry after GitHub Release succeeds must reuse the tag and its asset.
export function releaseVersion(base, tags, atHead) {
  const floor = 'v' + base;
  assert.match(floor, versionPattern);
  const latest = valid(tags).sort(compare).at(-1);
  const existing = valid(atHead).sort(compare).at(-1);
  if (existing) {
    assert.equal(existing, latest, 'Refusing to replace a newer release with an old commit');
    return existing.slice(1);
  }
  if (!latest || compare(floor,latest)>0) return base;
  const [major,minor,patch] = latest.slice(1).split('.');
  return [major,minor,Number(patch)+1].join('.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const tags = (...args) => execFileSync('git',['tag','--list',...args],{encoding:'utf8'}).split('\n');
  const all = tags();
  console.log(releaseVersion(JSON.parse(readFileSync('package.json','utf8')).version,all,all.some(Boolean) ? tags('--points-at','HEAD') : []));
}
