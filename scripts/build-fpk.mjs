import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const root = process.cwd()
const archInput = process.argv[2] || 'x86'
const archAliases = {
  x86: 'x86',
  x64: 'x86',
  amd64: 'x86',
  arm: 'arm',
  arm64: 'arm',
  aarch64: 'arm',
}
const arch = archAliases[archInput.toLowerCase()]
if (!arch) {
  console.error(`Unsupported architecture: ${archInput} (expected x86 or arm)`)
  process.exit(1)
}
const platform = arch === 'arm' ? 'arm' : 'x86'
const manifestPath = path.join(root, 'fnos', 'manifest')
const manifest = fs.readFileSync(manifestPath, 'utf8')
const version = manifest.match(/^version\s*=\s*(.+)$/m)?.[1]?.trim() || '0.0.0'
const appname = manifest.match(/^appname\s*=\s*(.+)$/m)?.[1]?.trim() || 'it-toolbox'

function run(command, args, options = {}) {
  console.log(`\n$ ${command} ${args.join(' ')}`)
  execFileSync(command, args, { stdio: 'inherit', cwd: root, env: { ...process.env, ...options.env } })
}

function copyDir(from, to) {
  fs.rmSync(to, { recursive: true, force: true })
  fs.mkdirSync(path.dirname(to), { recursive: true })
  fs.cpSync(from, to, { recursive: true, dereference: true })
}

function findFpk(dir, minMtime = 0) {
  if (!fs.existsSync(dir)) return null
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      const nested = findFpk(full, minMtime)
      if (nested) return nested
    } else if (entry.name.endsWith('.fpk') && fs.statSync(full).mtimeMs >= minMtime) {
      return full
    }
  }
  return null
}

const packageDir = path.join(root, 'build', `${appname}-${arch}`)
const outputDir = path.join(root, 'dist-fpk')
const outputFile = path.join(outputDir, `${appname}-${version}-${arch}.fpk`)

run('pnpm', ['build:fnos'])
run('pnpm', ['build:server'])
run('bash', ['scripts/prepare-node-runtime.sh', arch, 'fnos/app/server/runtime'])

fs.rmSync(path.join(root, 'fnos', 'app', 'www'), { recursive: true, force: true })
copyDir(path.join(root, 'dist'), path.join(root, 'fnos', 'app', 'www'))
copyDir(path.join(root, 'fnos'), packageDir)

const packageManifestPath = path.join(packageDir, 'manifest')
fs.writeFileSync(
  packageManifestPath,
  fs.readFileSync(packageManifestPath, 'utf8').replace(/^platform\s*=.*$/m, `platform=${platform}`),
)
fs.writeFileSync(path.join(packageDir, 'app', 'server', 'ARCH'), `${platform}\n`)

const fnpack = process.env.FNPACK_BIN || 'fnpack'
const buildArgs = ['build']
if (process.env.FNPACK_SIGN !== '1') buildArgs.push('--nosign')
buildArgs.push('--directory', packageDir)
if (process.env.FNPACK_KEY) buildArgs.push('--key', process.env.FNPACK_KEY)
if (process.env.FNPACK_CERT) buildArgs.push('--cert', process.env.FNPACK_CERT)
const buildStart = Date.now() - 1000
run(fnpack, buildArgs)

const built = findFpk(root, buildStart)
if (!built) throw new Error('fnpack 未生成 .fpk 文件')
fs.mkdirSync(outputDir, { recursive: true })
fs.copyFileSync(built, outputFile)

const digest = createHash('sha256').update(fs.readFileSync(outputFile)).digest('hex')
fs.writeFileSync(path.join(outputDir, 'SHA256SUMS'), `${digest}  ${path.basename(outputFile)}\n`)
console.log(`\ncreated ${outputFile}`)
console.log(`sha256 ${digest}`)
