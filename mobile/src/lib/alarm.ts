import { Haptics, NotificationType } from '@capacitor/haptics'

let audioCtx: AudioContext | null = null

export async function triggerMobileAlarm(severity: 'CRITICAL' | 'WARNING' | 'INFO' = 'WARNING'): Promise<void> {
  // Native Haptics (Android + iOS) with Web Vibration fallback
  try {
    await Haptics.notification({
      type: severity === 'CRITICAL' ? NotificationType.Error : NotificationType.Warning,
    })
  } catch {
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate(severity === 'CRITICAL' ? [250, 100, 250, 100, 400] : [200, 100, 200])
    }
  }

  // Web Audio API siren/chime (works on both Android WebView and iOS Safari after user tap)
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return
    if (!audioCtx) audioCtx = new AudioCtx()
    if (audioCtx.state === 'suspended') {
      await audioCtx.resume()
    }

    const pulses = severity === 'CRITICAL' ? 3 : 2
    const now = audioCtx.currentTime
    for (let i = 0; i < pulses; i++) {
      const osc = audioCtx.createOscillator()
      const gain = audioCtx.createGain()
      osc.type = severity === 'CRITICAL' ? 'sawtooth' : 'triangle'
      osc.frequency.setValueAtTime(severity === 'CRITICAL' ? 960 : 720, now + i * 0.24)
      gain.gain.setValueAtTime(0.001, now + i * 0.24)
      gain.gain.exponentialRampToValueAtTime(0.18, now + i * 0.24 + 0.03)
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.24 + 0.18)
      osc.connect(gain)
      gain.connect(audioCtx.destination)
      osc.start(now + i * 0.24)
      osc.stop(now + i * 0.24 + 0.19)
    }
  } catch {
    // ignore audio unlock errors before user interaction
  }
}
