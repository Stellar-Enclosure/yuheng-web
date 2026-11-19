import type { GatewayRelease } from '../../api/types'

type PublicationEvidence = Pick<GatewayRelease, 'clusterTargets' | 'exposureOutcomes' | 'structuredDiff'>
const terminalFailures = new Set(['FAILED', 'TIMEOUT', 'UNKNOWN', 'SUPERSEDED'])

export const hasNativeRelease = (release: PublicationEvidence): boolean =>
  (release.exposureOutcomes?.length ?? 0) > 0 || (release.clusterTargets?.length ?? 0) > 0
  || (typeof release.structuredDiff.exposureCount === 'number' && Number.isInteger(release.structuredDiff.exposureCount)
    && release.structuredDiff.exposureCount >= 0)

const allExposuresObserved = (release: PublicationEvidence) => {
  const entries = release.exposureOutcomes ?? []
  const targets = release.clusterTargets ?? []
  if (entries.length === 0 && targets.length === 0) return release.structuredDiff.exposureCount === 0
  return entries.length > 0 && targets.length === entries.length
    && entries.every(entry => entry.desiredGeneration === entry.observedGeneration
      && ['APPLIED', 'CLOSED_OVERRIDE', 'WITHDRAWN_OVERRIDE'].includes(entry.result ?? ''))
    && targets.every(target => target.converged)
}

export const releaseOutcome = (
  release: Pick<GatewayRelease, 'status' | 'partialApplied'> & PublicationEvidence,
): 'SUCCESS' | 'DANGER' | 'PROGRESS' | 'HISTORICAL' => {
  if (release.partialApplied || terminalFailures.has(release.status)) return 'DANGER'
  if (!hasNativeRelease(release)) return 'HISTORICAL'
  return release.status === 'SUCCESS' && allExposuresObserved(release) ? 'SUCCESS' : 'PROGRESS'
}

export const shouldPollRelease = (
  release: GatewayRelease | undefined,
  visible: boolean,
): boolean => Boolean(visible && release && hasNativeRelease(release)
  && !terminalFailures.has(release.status) && releaseOutcome(release) !== 'SUCCESS')
