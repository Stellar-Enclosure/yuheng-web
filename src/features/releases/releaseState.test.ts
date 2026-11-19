import { describe, expect, it } from 'vitest'
import type { GatewayRelease } from '../../api/types'
import { releaseOutcome, shouldPollRelease } from './releaseState'

const release = (status: string, partialApplied = false): GatewayRelease => ({
  id: 'r1',
  gatewayGroupId: 'g1',
  draftRevision: 1,
  status,
  partialApplied,
  validationReport: { valid: true, errors: [], warnings: [] },
  structuredDiff: {exposureCount: 0},
  changeReason: 'test',
  createdAt: '2026-07-25T00:00:00Z',
  updatedAt: '2026-07-25T00:00:00Z',
})

describe('release evidence state', () => {
  it('never renders partial, failed, timeout, or unknown as success', () => {
    expect(releaseOutcome(release('SUCCESS', true))).toBe('DANGER')
    expect(releaseOutcome(release('FAILED'))).toBe('DANGER')
    expect(releaseOutcome(release('TIMEOUT'))).toBe('DANGER')
    expect(releaseOutcome(release('UNKNOWN'))).toBe('DANGER')
    expect(releaseOutcome(release('SUCCESS'))).toBe('SUCCESS')
  })

  it('ignores archived ACKs as current publication proof', () => {
    const archived = {...release('SUCCESS'), structuredDiff: {}, exposureOutcomes: [], clusterTargets: []}
    expect(releaseOutcome(archived)).toBe('HISTORICAL')
    expect(shouldPollRelease(archived, true)).toBe(false)
  })

  it('keeps a successful status pending until the current URL and cluster target match', () => {
    const target = {clusterId: 'k1', kind: 'HTTPRoute', namespace: 'yuheng-routes', name: 'exposure', uid: 'u1',
      metadataGeneration: '9007199254740993', resourceVersion: '1', converged: false}
    const entry = {exposureId: '9007199254740993', desiredGeneration: '9', observedGeneration: '8',
      effectiveState: 'CLOSED', result: 'CLOSED_OVERRIDE', errorCode: null}
    const pending = {...release('SUCCESS'), structuredDiff: {exposureCount: 1}, exposureOutcomes: [entry], clusterTargets: [target]}
    expect(releaseOutcome(pending)).toBe('PROGRESS')
    expect(shouldPollRelease(pending, true)).toBe(true)
    expect(shouldPollRelease(pending, false)).toBe(false)
    const done = {...pending, exposureOutcomes: [{...entry, observedGeneration: '9'}], clusterTargets: [{...target, converged: true}]}
    expect(releaseOutcome(done)).toBe('SUCCESS')
    expect(shouldPollRelease(done, true)).toBe(false)
  })

  it('polls only visible non-terminal releases', () => {
    expect(shouldPollRelease(release('PUBLISHING'), true)).toBe(true)
    expect(shouldPollRelease(release('PUBLISHING'), false)).toBe(false)
    expect(shouldPollRelease(release('SUCCESS'), true)).toBe(false)
    expect(shouldPollRelease(release('SUPERSEDED'), true)).toBe(false)
  })
})
