/**
 * Reproducing a stored assessment. `audit/input.json` and `audit/result.json` in a bundle are canonical JSON.
 * `reproduce` parses the input strictly, re-runs the engine for the named rules version, and returns the
 * canonical result bytes, which a verifier compares with the stored result byte for byte.
 */
import { canonicalize, parseStrictJson } from '../../verify/canonical'
import { AuditInputError } from '../dates'
import { runAssessment } from './engine'
import { RULES_VERSION, type AssessmentInput, type AssessmentResult } from './types'

const enc = new TextEncoder()

export function assessmentInputBytes(input: AssessmentInput): Uint8Array {
  return enc.encode(canonicalize(input))
}

export function assessmentResultBytes(result: AssessmentResult): Uint8Array {
  return enc.encode(canonicalize(result))
}

export function reproduce(inputBytes: Uint8Array): Uint8Array {
  const text = new TextDecoder('utf-8', { fatal: true }).decode(inputBytes)
  const value = parseStrictJson(text) as AssessmentInput
  if (canonicalize(value) !== text) throw new AuditInputError('The calculation input is not in canonical form.')
  // Strict JSON objects have no prototype; give the engine ordinary objects.
  return assessmentResultBytes(runAssessment(JSON.parse(text) as AssessmentInput))
}

/** Every rules version this build can re-run. Older versions stay here when newer ones are added. */
export const RULES_REGISTRY = { [RULES_VERSION]: reproduce } as const
