import assert from 'node:assert/strict'
import {createHash, randomUUID} from 'node:crypto'
import {existsSync, lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {test, type TestContext} from 'node:test'
import {bindBrowserEvidence, BrowserEvidenceRun, DIRECT_BROWSER_CASES} from './cilium-browser-evidence.ts'

const startedAt = '2026-11-20T18:00:00.000Z'
const current = Date.parse(startedAt) + 1000
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const read = (path: string) => readFileSync(path)

function setup(t: TestContext) {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), 'cilium-browser-proof-')))
  t.after(() => rmSync(directory, {recursive: true, force: true}))
  const runId = randomUUID()
  const manifest = Buffer.from(JSON.stringify({schemaVersion: 1, runId, runtimeRoot: directory}))
  const manifestSha256 = digest(manifest)
  const evidence = {environment: 'staging', runId, manifestSha256}
  const intent = {runId, manifestSha256, caseSet: 'full', startedAt}
  const binding = () => bindBrowserEvidence(evidence, manifest, JSON.parse(manifest.toString()), intent, directory, current)
  return {directory, runId, manifest, manifestSha256, evidence, intent, binding}
}

test('scope requires the exact approved manifest and a co-scoped full-rehearsal intent', t => {
  const {directory, manifest, evidence, intent, binding} = setup(t)
  assert.equal(binding().startedAt, Date.parse(startedAt))
  const document = JSON.parse(manifest.toString())
  for (const invalid of [{...evidence, environment: 'production'}, {...evidence, runId: randomUUID()},
    {...evidence, manifestSha256: 'a'.repeat(64)}, {...evidence, requestBody: 'forbidden'}]) {
    assert.throws(() => bindBrowserEvidence(invalid, manifest, document, intent, directory, current))
  }
  assert.throws(() => bindBrowserEvidence(evidence, Buffer.concat([manifest, Buffer.from('\n')]),
    document, intent, directory, current))
  for (const invalid of [{...intent, caseSet: 'smoke'}, {...intent, runId: randomUUID()},
    {...intent, startedAt: '2026-11-20T19:00:00.000Z'}, {...intent, startedAt: '2026-11-20T18:00:00+01:00'}]) {
    assert.throws(() => bindBrowserEvidence(evidence, manifest, document, invalid, directory, current))
  }
})

test('a partial or duplicate observation cannot publish a full browser proof', t => {
  const {directory, binding} = setup(t)
  const run = new BrowserEvidenceRun(binding(), read, () => current)
  run.record('STANDALONE_SIGN_IN')
  assert.throws(() => run.record('STANDALONE_SIGN_IN'))
  assert.throws(() => run.seal())
  assert.equal(existsSync(join(directory, 'browser-cilium-direct.json')), false)
  const partial = JSON.parse(read(join(directory, 'browser-cilium-standalone-sign-in.json')).toString())
  assert.deepEqual(Object.keys(partial).sort(), ['caseId', 'completedAt', 'manifestSha256', 'runId', 'schemaVersion', 'scope', 'status'])
  const second = new BrowserEvidenceRun(binding(), read, () => current)
  assert.throws(() => second.record('STANDALONE_SIGN_IN'))
  assert.throws(() => second.seal())
})

test('index seals byte digests of all eleven distinct observations in the current run', t => {
  const {directory, binding, runId, manifestSha256} = setup(t)
  const run = new BrowserEvidenceRun(binding(), read, () => current)
  assert.equal(DIRECT_BROWSER_CASES.length, 11)
  for (const id of [...DIRECT_BROWSER_CASES].reverse()) run.record(id)
  const publication = run.seal()
  const indexPath = join(directory, 'browser-cilium-direct.json')
  const indexBytes = read(indexPath)
  const index = JSON.parse(indexBytes.toString())
  assert.deepEqual(index.cases.map((entry: {caseId: string}) => entry.caseId), [...DIRECT_BROWSER_CASES].sort())
  assert.equal(publication, digest(indexBytes))
  for (const item of index.cases) {
    const path = join(directory, item.path)
    const bytes = read(path)
    assert.equal(digest(bytes), item.sha256)
    assert.equal(lstatSync(path).mode & 0o777, 0o600)
    assert.equal(JSON.parse(bytes.toString()).runId, runId)
    assert.equal(JSON.parse(bytes.toString()).manifestSha256, manifestSha256)
  }
  assert.equal(lstatSync(indexPath).mode & 0o777, 0o600)
  assert.throws(() => run.seal())
})

test('resealing rejects modified receipts and a case outside the approved time window', t => {
  const {directory, binding} = setup(t)
  assert.throws(() => new BrowserEvidenceRun(binding(), read, () => current - 2000).record('LOCAL_LOGOUT'))
  const run = new BrowserEvidenceRun(binding(), read, () => current)
  for (const id of DIRECT_BROWSER_CASES) run.record(id)
  const receipt = join(directory, 'browser-cilium-local-logout.json')
  writeFileSync(receipt, Buffer.concat([read(receipt), Buffer.from('\n')]))
  assert.throws(() => run.seal())
  assert.equal(existsSync(join(directory, 'browser-cilium-direct.json')), false)
})
