/**
 * Self-contained Web Audio API 5-second Mridangam rhythmic beat generator.
 * Combines low "Thoppi" bass thumps (95Hz-130Hz) and crisp "Valanthalai"
 * slaps (280Hz-420Hz) at gain 0.6 with zero external file dependencies.
 */
export function startMridangamBeat(ctx: AudioContext, durationMs = 5000): () => void {
  const totalSec = durationMs / 1000;
  const now = ctx.currentTime;

  const master = ctx.createGain();
  master.gain.setValueAtTime(0.6, now);
  master.gain.setValueAtTime(0.6, now + Math.max(0.2, totalSec - 0.4));
  master.gain.linearRampToValueAtTime(0.0001, now + totalSec);
  master.connect(ctx.destination);

  const cycle: Array<'thoppi' | 'valanthalai' | 'chapu' | 'rest'> = [
    'thoppi',
    'valanthalai',
    'chapu',
    'thoppi',
    'valanthalai',
    'rest',
    'thoppi',
    'chapu',
  ];
  const stepSec = 0.165;
  const oscillators: OscillatorNode[] = [];
  const sources: AudioBufferSourceNode[] = [];

  for (let i = 0; ; i++) {
    const offset = i * stepSec;
    if (offset >= totalSec - 0.05) break;

    const stroke = cycle[i % cycle.length];
    if (stroke === 'rest') continue;

    const when = now + offset;

    if (stroke === 'thoppi') {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(130, when);
      osc.frequency.exponentialRampToValueAtTime(95, when + 0.14);

      g.gain.setValueAtTime(0.001, when);
      g.gain.linearRampToValueAtTime(1.0, when + 0.008);
      g.gain.exponentialRampToValueAtTime(0.001, when + 0.2);

      osc.connect(g).connect(master);
      osc.start(when);
      osc.stop(when + 0.22);
      oscillators.push(osc);
    } else if (stroke === 'valanthalai') {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(360, when);
      osc.frequency.exponentialRampToValueAtTime(280, when + 0.09);

      g.gain.setValueAtTime(0.001, when);
      g.gain.linearRampToValueAtTime(0.85, when + 0.004);
      g.gain.exponentialRampToValueAtTime(0.001, when + 0.11);

      osc.connect(g).connect(master);
      osc.start(when);
      osc.stop(when + 0.12);
      oscillators.push(osc);

      const len = Math.floor(ctx.sampleRate * 0.035);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let j = 0; j < len; j++) {
        ch[j] = (Math.random() * 2 - 1) * Math.exp(-j / (len * 0.25));
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1400;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.45, when);
      ng.gain.exponentialRampToValueAtTime(0.001, when + 0.035);
      noise.connect(bp).connect(ng).connect(master);
      noise.start(when);
      sources.push(noise);
    } else {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(420, when);
      osc.frequency.exponentialRampToValueAtTime(330, when + 0.11);

      g.gain.setValueAtTime(0.001, when);
      g.gain.linearRampToValueAtTime(0.75, when + 0.005);
      g.gain.exponentialRampToValueAtTime(0.001, when + 0.14);

      osc.connect(g).connect(master);
      osc.start(when);
      osc.stop(when + 0.15);
      oscillators.push(osc);
    }
  }

  return () => {
    for (const osc of oscillators) {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        // Ignore already-stopped oscillator
      }
    }
    for (const src of sources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already-stopped source
      }
    }
    try {
      master.disconnect();
    } catch {
      // Ignore already-disconnected node
    }
  };
}
