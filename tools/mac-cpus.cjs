/**
 * Which CPUs a Mac packaging run is for. Read by apps/shell/electron-builder.cjs,
 * the scripts that build the bundled programs, and tools/prepare-voice.mjs, so
 * that they cannot disagree.
 *
 *   GENOFFICE_MAC_ARCH=arm64|x64   that package only (each of the two jobs of
 *                                  mac-build.yml, decision 0306)
 *   GENOFFICE_MAC_X64=1            both packages in one run (decision 0065)
 *   neither                        the arm64 package, with programs of any CPU
 */
const CPUS = {
  arm64: { lipo: 'arm64', triple: 'aarch64-apple-darwin' },
  x64: { lipo: 'x86_64', triple: 'x86_64-apple-darwin' },
}

/** The one package this run makes, or null when it was not asked for one only. */
function onlyMacArch(env) {
  const arch = env.GENOFFICE_MAC_ARCH
  if (!arch) return null
  if (!Object.hasOwn(CPUS, arch)) {
    throw new Error(`GENOFFICE_MAC_ARCH must be arm64 or x64, got "${arch}"`)
  }
  if (env.GENOFFICE_MAC_X64 === '1') {
    throw new Error('GENOFFICE_MAC_ARCH packs one CPU and GENOFFICE_MAC_X64=1 both: set one')
  }
  return arch
}

/** The Rust targets of a program for a release: one CPU, or both to be merged. */
function macTriples(env) {
  const only = onlyMacArch(env)
  return only ? [CPUS[only].triple] : [CPUS.x64.triple, CPUS.arm64.triple]
}

/** What `lipo -archs` has to name in a file that these packages ship. */
const lipoNames = (archs) => archs.map((arch) => CPUS[arch].lipo)

module.exports = { onlyMacArch, macTriples, lipoNames }
