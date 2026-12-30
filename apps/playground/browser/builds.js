// Static release list. Only locally installed, lockfile-pinned builds can run.
// No fragment value is ever used to construct an import or asset URL.
export const currentBuild = { version: '0.0.1-alpha.12', revision: '57aa488005960d4e0bc1399826ba33679774fff2' }
export const previousBuild = { version: '0.0.1-alpha.11', revision: '1fd61c10707d86d85b768e5bea5778032370f1fb' }
export const alpha10 = { version: '0.0.1-alpha.10', revision: 'c24d6c44551d707934d12e8dbbe24618fb3a25f2' }
export const alpha9 = { version: '0.0.1-alpha.9', revision: 'aefeb642ab7e3c97a84bb5116c1a01aca2599d09' }
export const builds = [currentBuild, previousBuild, alpha10, alpha9]
export const findBuild = version => builds.find(build => build.version === version)
export const defaults = { compiler: currentBuild.version, previewRuntime: currentBuild.version }
export function supported({ compiler, previewRuntime }) {
  return !!findBuild(compiler) && !!findBuild(previewRuntime)
}
