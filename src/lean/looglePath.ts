import path from 'node:path';
import { access, readFile } from 'node:fs/promises';

// An optional platform-specific preview can include one binary per Lean
// version. Never run files from the user's Lake project based on its name.
export async function looglePath(root:string, extension:string, configured?:string) {
  if(configured?.trim())return configured.trim();
  try {
    const toolchain=(await readFile(path.join(root,'lean-toolchain'),'utf8')).trim();
    const version=/^leanprover\/lean4:v(\d+\.\d+\.\d+)$/.exec(toolchain)?.[1];
    if(!version)return;
    const name=process.platform==='win32'?'loogle.exe':'loogle';
    const file=path.join(extension,'loogle-bin',process.platform+'-'+process.arch,version,name);
    await access(file);
    return file;
  }catch{return;}
}
