/**
 * Minimal audio helpers used by the loudness-based speaker classifier.
 *
 * The one thing we rely on: on the G2 mic array, the wearer is
 * consistently louder than anyone they're talking to because their
 * mouth is ~5 cm from the mic. That's the entire "diarization" signal.
 */

/** Root-mean-square amplitude of a Float32 PCM buffer. Range [0, 1]. */
export function computeRMS(pcm: Float32Array): number {
  if (pcm.length === 0) return 0
  let sum = 0
  for (let i = 0; i < pcm.length; i++) {
    const s = pcm[i]
    sum += s * s
  }
  return Math.sqrt(sum / pcm.length)
}

/** RMS in dBFS (decibels below full scale). Silence → -120, peaks → 0. */
export function computeRMSDb(pcm: Float32Array): number {
  const rms = computeRMS(pcm)
  if (rms <= 1e-6) return -120
  return 20 * Math.log10(rms)
}
