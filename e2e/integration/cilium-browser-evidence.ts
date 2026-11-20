import {createHash, randomUUID} from 'node:crypto'
import {closeSync, fsyncSync, linkSync, lstatSync, openSync, realpathSync, unlinkSync, writeFileSync} from 'node:fs'
import {isAbsolute, join, resolve} from 'node:path'

export const DIRECT_BROWSER_CASES = [
  'PORTAL_SIGN_IN', 'STANDALONE_SIGN_IN', 'DIRECT_REST', 'SSE_RESUME', 'ACCESS_REAUTHORIZE',
  'WRONG_AUDIENCE', 'WRONG_TENANT', 'TENANT_SWITCH', 'LOCAL_LOGOUT', 'GLOBAL_LOGOUT',
  'BROWSER_CREDENTIAL_BOUNDARY',
] as const

export type DirectBrowserCase = typeof DIRECT_BROWSER_CASES[number]
export type BrowserEvidenceBinding = Readonly<{
  directory: string
  runId: string
  manifestSha256: string
  startedAt: number
}>

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?![\s\S])/
const utc = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?Z(?![\s\S])/
const hash = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')

function evidenceError(): never {
  throw new Error('XINGYUAN_CILIUM_BROWSER_EVIDENCE_INVALID')
}

export function bindBrowserEvidence(
  selection: Record<string, unknown>,
  manifestBytes: Buffer,
  manifest: Record<string, unknown>,
  intent: Record<string, unknown>,
  directory: string,
  now = Date.now(),
): BrowserEvidenceBinding {
  const runId = manifest.runId
  const manifestSha256 = hash(manifestBytes)
  if (Object.keys(selection).length !== 3 || selection.environment !== 'staging'
      || typeof runId !== 'string' || !uuid.test(runId) || runId === '00000000-0000-0000-0000-000000000000'
      || manifest.schemaVersion !== 1 || selection.runId !== runId || selection.manifestSha256 !== manifestSha256
      || intent.runId !== runId || intent.manifestSha256 !== manifestSha256 || intent.caseSet !== 'full'
      || typeof intent.startedAt !== 'string' || !utc.test(intent.startedAt)) evidenceError()
  const startedAt = Date.parse(intent.startedAt)
  if (!Number.isFinite(startedAt) || startedAt > now
      || new Date(startedAt).toISOString().slice(0, 19) !== intent.startedAt.slice(0, 19)) evidenceError()
  return Object.freeze({directory, runId, manifestSha256, startedAt})
}

function publish(directory: string, filename: string, content: object): string {
  const bytes = Buffer.from(JSON.stringify(content) + '\n', 'utf8')
  const temporary = join(directory, `.browser-cilium-${randomUUID()}.tmp`)
  const target = join(directory, filename)
  let createdTemporary = false
  let createdTarget = false
  try {
    const parent = lstatSync(directory)
    if (!isAbsolute(directory) || resolve(directory) !== directory || realpathSync(directory) !== directory
        || !parent.isDirectory() || parent.uid !== process.getuid?.() || (parent.mode & 0o777) !== 0o700) evidenceError()
    const file = openSync(temporary, 'wx', 0o600)
    createdTemporary = true
    try {
      writeFileSync(file, bytes)
      fsyncSync(file)
    } finally { closeSync(file) }
    linkSync(temporary, target)
    createdTarget = true
    const folder = openSync(directory, 'r')
    try { fsyncSync(folder) } finally { closeSync(folder) }
  } catch {
    if (createdTarget) unlinkSync(target)
    evidenceError()
  } finally {
    if (createdTemporary) unlinkSync(temporary)
  }
  return hash(bytes)
}

export class BrowserEvidenceRun {
  private readonly entries = new Map<DirectBrowserCase, {path: string; sha256: string; observedAt: number}>()
  private sealed = false

  private readonly binding: BrowserEvidenceBinding
  private readonly readPrivate: (path: string, directory: string) => Buffer
  private readonly clock: () => number

  constructor(binding: BrowserEvidenceBinding, readPrivate: (path: string, directory: string) => Buffer,
              clock: () => number = Date.now) {
    this.binding = binding
    this.readPrivate = readPrivate
    this.clock = clock
  }

  private stamp() {
    const now = this.clock()
    if (!Number.isFinite(now) || now < this.binding.startedAt) evidenceError()
    return {
      schemaVersion: 1,
      scope: 'DIRECT_CILIUM_BROWSER',
      status: 'PASSED',
      runId: this.binding.runId,
      manifestSha256: this.binding.manifestSha256,
      completedAt: new Date(now).toISOString(),
    }
  }

  record(caseId: DirectBrowserCase): void {
    if (this.sealed || !DIRECT_BROWSER_CASES.includes(caseId) || this.entries.has(caseId)) evidenceError()
    const path = `browser-cilium-${caseId.toLowerCase().replaceAll('_', '-')}.json`
    const stamp = this.stamp()
    const sha256 = publish(this.binding.directory, path, {...stamp, caseId})
    this.entries.set(caseId, {path, sha256, observedAt: Date.parse(stamp.completedAt)})
  }

  seal(): string {
    if (this.sealed || this.entries.size !== DIRECT_BROWSER_CASES.length) evidenceError()
    const stamp = this.stamp()
    const completed = Date.parse(stamp.completedAt)
    const cases = [...this.entries]
      .sort(([left], [right]) => left.localeCompare(right, 'en'))
      .map(([caseId, {path, sha256, observedAt}]) => {
        if (observedAt > completed || hash(this.readPrivate(join(this.binding.directory, path), this.binding.directory)) !== sha256) {
          evidenceError()
        }
        return {caseId, path, sha256}
      })
    const digest = publish(this.binding.directory, 'browser-cilium-direct.json', {...stamp, cases})
    this.sealed = true
    return digest
  }
}
