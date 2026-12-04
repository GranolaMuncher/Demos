// Procedural office audio (Web Audio, no sound files).
//
// Every sound in the office is a Spatial voice: a gain + stereo pan that main.js
// updates each frame from the player's position. Generators (hum, babble,
// keyboard clicks, beeps, songs, alarms) feed those voices. Two buses:
//   world -> lowpass (headphones / closed doors) -> worldGain -> master
//   inner (heartbeat, ringing ears)                            -> master
// A limiter sits before the speakers so nothing ever gets painfully loud.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createAudio() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return nullAudio();
  const ctx = new AC();

  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -12; limiter.knee.value = 6; limiter.ratio.value = 14;
  limiter.attack.value = 0.003; limiter.release.value = 0.25;
  const master = ctx.createGain(); master.gain.value = 0.85;
  master.connect(limiter).connect(ctx.destination);

  const worldIn = ctx.createGain();
  const worldFilter = ctx.createBiquadFilter(); worldFilter.type = 'lowpass'; worldFilter.frequency.value = 18000; worldFilter.Q.value = 0.4;
  const worldGain = ctx.createGain(); worldGain.gain.value = 1;
  worldIn.connect(worldFilter).connect(worldGain).connect(master);
  const inner = ctx.createGain(); inner.gain.value = 1;
  inner.connect(master);

  // ---------- buffers ----------
  const SR = ctx.sampleRate;
  function noiseBuf(kind, secs = 3) {
    const b = ctx.createBuffer(1, SR * secs, SR);
    const d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < d.length; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
      else d[i] = w;
    }
    return b;
  }
  const WHITE = noiseBuf('white'), BROWN = noiseBuf('brown', 5);
  const clickBuf = (() => {
    const b = ctx.createBuffer(1, Math.floor(SR * 0.03), SR);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (SR * 0.004));
    return b;
  })();

  function loopNoise(dest, buf, filters = [], vol = 1) {
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    src.loopStart = Math.random(); // decorrelate copies
    let node = src;
    for (const f of filters) {
      const bq = ctx.createBiquadFilter();
      bq.type = f.type; bq.frequency.value = f.f; if (f.q != null) bq.Q.value = f.q; if (f.g != null) bq.gain.value = f.g;
      node.connect(bq); node = bq;
    }
    const g = ctx.createGain(); g.gain.value = vol;
    node.connect(g).connect(dest);
    src.start(ctx.currentTime, Math.random() * 2);
    return { src, gain: g };
  }

  // ---------- spatial voices ----------
  const voices = [];
  class Spatial {
    constructor({ x = 0, z = 0, radius = 8, base = 0.5, room = 'open', far = 0.12 } = {}) {
      Object.assign(this, { x, z, radius, base, room, far });
      this.level = 1;        // set by the game (0..1+): how active the source is right now
      this.in = ctx.createGain();
      this.out = ctx.createGain(); this.out.gain.value = 0;
      this.pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      this.in.connect(this.out);
      if (this.pan) this.out.connect(this.pan).connect(worldIn); else this.out.connect(worldIn);
      voices.push(this);
    }
    setPos(x, z) { this.x = x; this.z = z; }
  }
  function falloff(d, R, far) {
    const near = Math.pow(Math.max(0, 1 - d / R), 1.5);
    return near * (1 - far) + far * Math.max(0, 1 - d / (R * 3));
  }

  let occlude = () => 1;
  function updateListener(lx, lz, listenerRoom) {
    const t = ctx.currentTime;
    for (const v of voices) {
      const dx = v.x - lx, dz = v.z - lz;
      const d = Math.hypot(dx, dz);
      const g = v.base * v.level * falloff(d, v.radius, v.far) * occlude(listenerRoom, v.room);
      v.out.gain.setTargetAtTime(g, t, 0.08);
      if (v.pan) v.pan.pan.setTargetAtTime(clamp((dx - dz) / Math.SQRT2 / 9, -0.85, 0.85), t, 0.1);
    }
  }

  // ---------- generators ----------
  // Speech-like murmur: a buzzy voice through two moving formants, chopped into syllables.
  function babble(sp, { pitch = 160, rate = 6, vol = 1 } = {}) {
    const osc = ctx.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = pitch;
    const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.Q.value = 6;
    const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.Q.value = 9;
    const env = ctx.createGain(); env.gain.value = 0;
    const mixG = ctx.createGain(); mixG.gain.value = vol * 1.6;
    osc.connect(f1); osc.connect(f2); f1.connect(env); f2.connect(env);
    const breath = loopNoise(env, WHITE, [{ type: 'bandpass', f: 2500, q: 1 }], 0.05);
    env.connect(mixG).connect(sp.in);
    osc.start();
    let next = 0, talking = true;
    return {
      set talking(v) { talking = v; },
      get talking() { return talking; },
      tick() {
        const t = ctx.currentTime;
        if (t < next) return;
        const syl = (0.6 + Math.random() * 0.8) / rate;
        const pause = Math.random() < 0.12 ? 0.25 + Math.random() * 0.5 : 0;
        next = t + syl + pause;
        if (!talking) { env.gain.setTargetAtTime(0, t, 0.03); return; }
        osc.frequency.setTargetAtTime(pitch * (0.85 + Math.random() * 0.35), t, 0.04);
        f1.frequency.setTargetAtTime(300 + Math.random() * 550, t, 0.02);
        f2.frequency.setTargetAtTime(900 + Math.random() * 1500, t, 0.02);
        env.gain.cancelScheduledValues(t);
        env.gain.setTargetAtTime(0.9, t, 0.015);
        env.gain.setTargetAtTime(0.0, t + syl * 0.7, 0.03);
      },
      stop() { try { osc.stop(); breath.src.stop(); } catch (e) {} },
    };
  }

  // Keyboard: bursts of plastic clicks.
  function keyboard(sp, { rate = 7 } = {}) {
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1800;
    const g = ctx.createGain(); g.gain.value = 0.9;
    hp.connect(g).connect(sp.in);
    let next = 0, burstLeft = 0;
    return {
      tick() {
        const t = ctx.currentTime;
        if (t < next) return;
        if (burstLeft <= 0) { burstLeft = 4 + Math.floor(Math.random() * 30); next = t + 0.4 + Math.random() * 2.2; return; }
        burstLeft--;
        const s = ctx.createBufferSource(); s.buffer = clickBuf; s.playbackRate.value = 0.8 + Math.random() * 0.6;
        const cg = ctx.createGain(); cg.gain.value = 0.35 + Math.random() * 0.5;
        s.connect(cg).connect(hp); s.start(t);
        if (Math.random() < 0.06) { // space bar thunk
          const s2 = ctx.createBufferSource(); s2.buffer = clickBuf; s2.playbackRate.value = 0.45;
          s2.connect(cg); s2.start(t + 0.01);
        }
        next = t + (0.5 + Math.random()) / rate;
      },
    };
  }

  function tone(dest, { f = 880, type = 'sine', at = 0, dur = 0.15, vol = 0.3, attack = 0.005, glide = null, release = 0.06 }) {
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t);
    if (glide) o.frequency.linearRampToValueAtTime(glide, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.setValueAtTime(vol, t + Math.max(attack, dur - release));
    g.gain.linearRampToValueAtTime(0, t + dur);
    o.connect(g).connect(dest);
    o.start(t); o.stop(t + dur + 0.05);
  }
  function burst(dest, { at = 0, dur = 1, f = 1000, q = 1, vol = 0.4, type = 'bandpass', buf = WHITE, attack = 0.02 }) {
    const t = ctx.currentTime + at;
    const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true;
    const bq = ctx.createBiquadFilter(); bq.type = type; bq.frequency.value = f; bq.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.setValueAtTime(vol, t + dur - 0.08);
    g.gain.linearRampToValueAtTime(0, t + dur);
    s.connect(bq).connect(g).connect(dest);
    s.start(t, Math.random()); s.stop(t + dur + 0.05);
    return { bq, g };
  }

  const sfx = {
    ping(sp) { // chat notification: two quick bright notes
      tone(sp.in, { f: 1318, at: 0, dur: 0.09, vol: 0.5, type: 'triangle' });
      tone(sp.in, { f: 1760, at: 0.09, dur: 0.16, vol: 0.5, type: 'triangle' });
    },
    printerBeep(sp) {
      for (let i = 0; i < 3; i++) tone(sp.in, { f: 2350, at: i * 0.32, dur: 0.16, vol: 0.32, type: 'square' });
    },
    printerRun(sp, secs = 6) {
      burst(sp.in, { dur: secs, f: 380, q: 2, vol: 0.5, buf: BROWN });
      for (let i = 0; i < secs * 1.6; i++) burst(sp.in, { at: i * 0.62, dur: 0.22, f: 1400, q: 3, vol: 0.35 });
    },
    microwaveDing(sp) { tone(sp.in, { f: 2093, dur: 0.9, vol: 0.4, release: 0.8 }); tone(sp.in, { f: 2093 * 2.01, dur: 0.6, vol: 0.08, release: 0.5 }); },
    grinder(sp, secs = 5) {
      const b = burst(sp.in, { dur: secs, f: 900, q: 1.2, vol: 0.9, attack: 0.15 });
      for (let i = 0; i < secs * 6; i++) b.bq.frequency.setValueAtTime(700 + Math.random() * 700, ctx.currentTime + i / 6);
    },
    phoneRing(sp, rings = 3) {
      for (let r = 0; r < rings; r++) for (let i = 0; i < 12; i++) {
        tone(sp.in, { f: i % 2 ? 1300 : 1050, at: r * 2.2 + i * 0.05, dur: 0.05, vol: 0.35, type: 'square', attack: 0.002, release: 0.01 });
      }
    },
    laugh(sp) { // a burst of laughter: pitched "ha" pulses
      const n = 5 + Math.floor(Math.random() * 4);
      for (let i = 0; i < n; i++) {
        const f = 240 + Math.random() * 120 - i * 8;
        tone(sp.in, { f, glide: f * 0.8, at: i * 0.17, dur: 0.12, vol: 0.5, type: 'sawtooth' });
        burst(sp.in, { at: i * 0.17, dur: 0.1, f: 1500, q: 1, vol: 0.12 });
      }
    },
    chairScrape(sp) { const b = burst(sp.in, { dur: 0.6, f: 500, q: 8, vol: 0.5 }); b.bq.frequency.linearRampToValueAtTime(1400, ctx.currentTime + 0.6); },
    paChime(sp) {
      [784, 659, 523].forEach((f, i) => tone(sp.in, { f, at: i * 0.45, dur: 0.6, vol: 0.4, release: 0.5 }));
    },
    tap(sp) { burst(sp.in, { dur: 0.05, f: 300, q: 1, vol: 0.9 }); burst(sp.in, { at: 0.18, dur: 0.05, f: 300, q: 1, vol: 0.9 }); },
    doorChime(sp) { tone(sp.in, { f: 988, dur: 0.5, vol: 0.3, release: 0.4 }); tone(sp.in, { f: 784, at: 0.35, dur: 0.7, vol: 0.3, release: 0.6 }); },
    clap(sp, secs = 3) {
      for (let i = 0; i < secs * 14; i++) burst(sp.in, { at: Math.random() * secs, dur: 0.04, f: 1200 + Math.random() * 900, q: 1.5, vol: 0.4, attack: 0.002 });
    },
    // Crowd singing the (public domain) birthday tune, a little out of time and tune.
    birthday(sp) {
      const N = { G4: 392, A4: 440, B4: 494, C5: 523, D5: 587, E5: 659, F5: 698, G5: 784 };
      const tune = [['G4', .5], ['G4', .5], ['A4', 1], ['G4', 1], ['C5', 1], ['B4', 2],
        ['G4', .5], ['G4', .5], ['A4', 1], ['G4', 1], ['D5', 1], ['C5', 2],
        ['G4', .5], ['G4', .5], ['G5', 1], ['E5', 1], ['C5', 1], ['B4', 1], ['A4', 2],
        ['F5', .5], ['F5', .5], ['E5', 1], ['C5', 1], ['D5', 1], ['C5', 2.5]];
      const beat = 0.42;
      for (let v = 0; v < 6; v++) {
        let t = Math.random() * 0.12;
        const detune = 1 + (Math.random() - 0.5) * 0.03;
        const oct = v % 3 === 0 ? 0.5 : 1;
        for (const [n, len] of tune) {
          const f = N[n] * detune * oct;
          tone(sp.in, { f, at: t + Math.random() * 0.05, dur: len * beat * 0.95, vol: 0.12, type: v % 2 ? 'sawtooth' : 'triangle', attack: 0.04, release: 0.1 });
          t += len * beat;
        }
      }
      const total = tune.reduce((a, [, l]) => a + l, 0) * beat;
      sfx.clap(sp, 3.5);
      setTimeout(() => sfx.clap(sp, 3), total * 1000);
      return total + 3;
    },
    // Fire alarm: harsh two-tone, repeating until stopped.
    alarm(sp) {
      const o = ctx.createOscillator(); o.type = 'square';
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
      const g = ctx.createGain(); g.gain.value = 0;
      o.connect(lp).connect(g).connect(sp.in);
      const t0 = ctx.currentTime;
      for (let i = 0; i < 80; i++) {
        o.frequency.setValueAtTime(i % 2 ? 700 : 960, t0 + i * 0.5);
        g.gain.setValueAtTime(0.6, t0 + i * 0.5);
        g.gain.setValueAtTime(0.5, t0 + i * 0.5 + 0.45);
      }
      o.start(t0);
      return { stop() { g.gain.setTargetAtTime(0, ctx.currentTime, 0.02); try { o.stop(ctx.currentTime + 0.2); } catch (e) {} } };
    },
  };

  // ---------- body (inner bus) ----------
  const tinn = ctx.createOscillator(); tinn.type = 'sine'; tinn.frequency.value = 6900;
  const tinnG = ctx.createGain(); tinnG.gain.value = 0;
  tinn.connect(tinnG).connect(inner); tinn.start();
  let nextBeat = 0, bpm = 64, heartVol = 0;
  function thump(at, vol) {
    tone(inner, { f: 62, glide: 40, at, dur: 0.14, vol, attack: 0.004, release: 0.1 });
  }

  let state = { load: 0, headphones: false, refuge: false, shutdown: false, calm: false };
  function body(dt, s) {
    state = { ...state, ...s };
    const t = ctx.currentTime;
    const L = clamp(state.load / 100, 0, 1);
    bpm = 62 + L * 70;
    heartVol = state.shutdown ? 0.25 : clamp((L - 0.35) / 0.65, 0, 1) * 0.55;
    if (t >= nextBeat) {
      if (heartVol > 0.01) { thump(0.01, heartVol); thump(0.22, heartVol * 0.6); }
      nextBeat = t + 60 / bpm;
    }
    const ring = state.shutdown ? 0.05 : clamp((L - 0.6) / 0.4, 0, 1) * 0.035;
    tinnG.gain.setTargetAtTime(ring, t, 0.3);

    // world muffling: headphones, closed doors, and (a little) overload itself
    let cut = 18000, wg = 1;
    if (state.refuge) { cut = 520; wg *= 0.55; }
    if (state.headphones) { cut = Math.min(cut, 420); wg *= 0.38; }
    if (!state.shutdown) {
      // as load climbs, everything gets louder, not quieter
      wg *= 1 + L * 0.45;
      worldFilter.frequency.setTargetAtTime(cut, t, 0.12);
      worldGain.gain.setTargetAtTime(wg, t, 0.15);
    }
  }

  // Overload: everything swells, then cuts out to ringing.
  function shutdown(on) {
    const t = ctx.currentTime;
    state.shutdown = on;
    worldGain.gain.cancelScheduledValues(t);
    if (on) {
      worldGain.gain.setValueAtTime(worldGain.gain.value, t);
      worldGain.gain.linearRampToValueAtTime(2.2, t + 1.6);
      worldGain.gain.linearRampToValueAtTime(0.0, t + 1.75);
      worldFilter.frequency.setTargetAtTime(300, t + 1.7, 0.05);
    } else {
      worldGain.gain.setTargetAtTime(0.6, t, 1.5);
    }
  }

  // ambient bed: HVAC + fridge-ish hum, everywhere in the open office
  const amb = new Spatial({ x: 0, z: 0, radius: 999, base: 0.32, far: 1 });
  loopNoise(amb.in, BROWN, [{ type: 'lowpass', f: 260 }], 1.0);
  const hum = ctx.createOscillator(); hum.frequency.value = 50; const humG = ctx.createGain(); humG.gain.value = 0.05;
  hum.connect(humG).connect(amb.in); hum.start();

  return {
    ctx,
    get running() { return ctx.state === 'running'; },
    resume() { return ctx.resume(); },
    setOcclusion(fn) { occlude = fn; },
    setMasterVolume(v) { master.gain.setTargetAtTime(v, ctx.currentTime, 0.05); },
    Spatial, babble, keyboard, loopNoise, tone, burst, sfx,
    WHITE, BROWN,
    ambient: amb,
    updateListener, body, shutdown,
    chime() { tone(inner, { f: 784, dur: 0.18, vol: 0.12, type: 'triangle' }); tone(inner, { f: 1175, at: 0.12, dur: 0.3, vol: 0.12, type: 'triangle', release: 0.2 }); },
  };
}

// Silent stand-in when Web Audio is missing, so the game still runs.
function nullAudio() {
  const noop = () => {};
  class Spatial { constructor(o = {}) { Object.assign(this, o); this.level = 1; this.in = null; } setPos(x, z) { this.x = x; this.z = z; } }
  const gen = () => ({ tick: noop, stop: noop, talking: false });
  return {
    ctx: null, running: false, resume: async () => {}, setOcclusion: noop, setMasterVolume: noop,
    Spatial, babble: gen, keyboard: gen, loopNoise: noop, tone: noop, burst: noop,
    sfx: new Proxy({}, { get: () => () => ({ stop: noop }) }),
    ambient: new Spatial(), updateListener: noop, body: noop, shutdown: noop, chime: noop,
  };
}
