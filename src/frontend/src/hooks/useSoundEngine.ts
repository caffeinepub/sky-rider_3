import { useCallback, useEffect, useRef, useState } from "react";

type ZoneId =
  | "sky"
  | "desert"
  | "storm"
  | "space"
  | "ground"
  | "olympus"
  | "ice"
  | "dreaming"
  | "alien"
  | "mirror"
  | "beyond";

export function useSoundEngine() {
  const ctxRef = useRef<AudioContext | null>(null);
  const schedulerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const masterGainRef = useRef<GainNode | null>(null);
  const reverbRef = useRef<ConvolverNode | null>(null);
  const currentZoneRef = useRef<ZoneId | null>(null);
  const loopActiveRef = useRef(false);
  const [isMuted, setIsMuted] = useState(false);

  // ── Audio context bootstrap ────────────────────────────────────────────────
  const getCtx = useCallback((): AudioContext => {
    if (!ctxRef.current || ctxRef.current.state === "closed") {
      const ctx = new AudioContext();
      ctxRef.current = ctx;
      const master = ctx.createGain();
      master.gain.value = 1.0;
      master.connect(ctx.destination);
      masterGainRef.current = master;
      // Reverb impulse
      try {
        const conv = ctx.createConvolver();
        const sr = ctx.sampleRate;
        const len = Math.floor(sr * 3.8); // Drive-style long decay
        const buf = ctx.createBuffer(2, len, sr);
        for (let ch = 0; ch < 2; ch++) {
          const d = buf.getChannelData(ch);
          for (let i = 0; i < len; i++) {
            d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 1.8;
          }
        }
        conv.buffer = buf;
        const rvGain = ctx.createGain();
        rvGain.gain.value = 0.38; // Higher for Drive-style wash
        conv.connect(rvGain);
        rvGain.connect(master);
        reverbRef.current = conv;
      } catch {}
    }
    if (ctxRef.current.state === "suspended") ctxRef.current.resume();
    return ctxRef.current;
  }, []);

  const getOut = useCallback(
    () => masterGainRef.current ?? ctxRef.current?.destination,
    [],
  );

  // ── Low-level note scheduler ──────────────────────────────────────────────────
  const sched = useCallback(
    (
      freq: number,
      type: OscillatorType,
      t: number,
      dur: number,
      vol: number,
      filterFreq?: number,
      detune = 0,
      rv = false,
    ) => {
      const ctx = ctxRef.current;
      const out = getOut();
      if (!ctx || !out) return;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      if (detune) osc.detune.value = detune;
      const att = Math.min(0.012, dur * 0.08);
      const rel = Math.min(dur * 0.4, 0.06);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol, t + att);
      g.gain.setValueAtTime(vol * 0.78, t + dur - rel);
      g.gain.linearRampToValueAtTime(0, t + dur);
      if (filterFreq) {
        const filt = ctx.createBiquadFilter();
        filt.type = "lowpass";
        // Sawtooth gets a darker analog filter sweep
        const filterScale = type === "sawtooth" ? 0.5 : 0.3;
        filt.frequency.setValueAtTime(filterFreq * filterScale, t);
        filt.frequency.linearRampToValueAtTime(filterFreq, t + dur * 0.3);
        filt.Q.value = type === "sawtooth" ? 4 : 6;
        osc.connect(filt);
        filt.connect(g);
      } else {
        osc.connect(g);
      }
      g.connect(out);
      if (rv && reverbRef.current) g.connect(reverbRef.current);
      osc.start(t);
      osc.stop(t + dur + 0.01);
    },
    [getOut],
  );

  // Kick drum: short sine thud
  const kick = useCallback(
    (t: number, vol = 0.55) => {
      const ctx = ctxRef.current;
      const out = getOut();
      if (!ctx || !out) return;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(160, t);
      osc.frequency.exponentialRampToValueAtTime(40, t + 0.08);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
      osc.connect(g);
      g.connect(out);
      osc.start(t);
      osc.stop(t + 0.2);
    },
    [getOut],
  );

  // Hi-hat: filtered noise burst
  const hihat = useCallback(
    (t: number, vol = 0.08, open = false) => {
      const ctx = ctxRef.current;
      const out = getOut();
      if (!ctx || !out) return;
      const buf = ctx.createBuffer(
        1,
        Math.floor(ctx.sampleRate * 0.05),
        ctx.sampleRate,
      );
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const filt = ctx.createBiquadFilter();
      filt.type = "highpass";
      filt.frequency.value = 8000;
      const g = ctx.createGain();
      const dur = open ? 0.08 : 0.03;
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(filt);
      filt.connect(g);
      g.connect(out);
      src.start(t);
      src.stop(t + dur + 0.01);
    },
    [getOut],
  );

  // Snare: filtered noise + tone
  const snare = useCallback(
    (t: number, vol = 0.22) => {
      const ctx = ctxRef.current;
      const out = getOut();
      if (!ctx || !out) return;
      const buf = ctx.createBuffer(
        1,
        Math.floor(ctx.sampleRate * 0.1),
        ctx.sampleRate,
      );
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const filt = ctx.createBiquadFilter();
      filt.type = "bandpass";
      filt.frequency.value = 2000;
      filt.Q.value = 0.8;
      const g = ctx.createGain();
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      src.connect(filt);
      filt.connect(g);
      g.connect(out);
      src.start(t);
      src.stop(t + 0.14);
      // Tone component
      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.value = 200;
      og.gain.setValueAtTime(vol * 0.4, t);
      og.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
      osc.connect(og);
      og.connect(out);
      osc.start(t);
      osc.stop(t + 0.1);
    },
    [getOut],
  );

  // ── SFX ────────────────────────────────────────────────────────────────────
  const playJump = useCallback(() => {
    const ctx = getCtx();
    const t = ctx.currentTime;
    sched(280, "square", t, 0.07, 0.2, 1200, 0);
    sched(420, "square", t + 0.03, 0.06, 0.12, 2000, 0);
    sched(560, "sine", t + 0.06, 0.05, 0.1);
  }, [getCtx, sched]);

  const playLand = useCallback(() => {
    const ctx = getCtx();
    const t = ctx.currentTime;
    kick(t, 0.4);
    sched(80, "sine", t, 0.06, 0.15, undefined, 0);
  }, [getCtx, kick, sched]);

  const playCoin = useCallback(() => {
    const ctx = getCtx();
    const t = ctx.currentTime;
    sched(1046, "sine", t, 0.05, 0.18);
    sched(1318, "sine", t + 0.05, 0.05, 0.16);
    sched(1568, "sine", t + 0.1, 0.06, 0.14);
  }, [getCtx, sched]);

  const playPowerUp = useCallback(() => {
    const ctx = getCtx();
    const t = ctx.currentTime;
    const freqs = [392, 523, 659, 784, 1046];
    freqs.forEach((f, i) => sched(f, "square", t + i * 0.06, 0.1, 0.14, 2400));
  }, [getCtx, sched]);

  const playHit = useCallback(() => {
    const ctx = getCtx();
    const t = ctx.currentTime;
    sched(110, "sawtooth", t, 0.09, 0.3, 600);
    snare(t + 0.02, 0.3);
  }, [getCtx, sched, snare]);

  const playDeath = useCallback(() => {
    const ctx = getCtx();
    const t = ctx.currentTime;
    const notes = [440, 349, 277, 220, 174, 138, 110];
    notes.forEach((f, i) =>
      sched(f, "sawtooth", t + i * 0.09, 0.12, 0.22, 1200),
    );
    kick(t + 0.65, 0.5);
    snare(t + 0.7, 0.4);
  }, [getCtx, sched, kick, snare]);

  const playCombo = useCallback(() => {
    const ctx = getCtx();
    const t = ctx.currentTime;
    sched(880, "square", t, 0.06, 0.14, 3000);
    sched(1108, "square", t + 0.07, 0.06, 0.14, 3000);
    sched(1320, "square", t + 0.14, 0.07, 0.14, 3000);
  }, [getCtx, sched]);

  const playZoneTransition = useCallback(() => {
    const ctx = getCtx();
    const t = ctx.currentTime;
    const scale = [261, 329, 415, 523, 659, 784, 988, 1046];
    scale.forEach((f, i) => {
      sched(f, "square", t + i * 0.07, 0.14, 0.15, 3000);
      sched(f * 2, "sine", t + i * 0.07 + 0.01, 0.08, 0.06);
    });
  }, [getCtx, sched]);

  // ── Music engine ───────────────────────────────────────────────────────────────
  const stopMusic = useCallback(() => {
    loopActiveRef.current = false;
    if (schedulerRef.current) {
      clearTimeout(schedulerRef.current);
      schedulerRef.current = null;
    }
    currentZoneRef.current = null;
  }, []);

  const startMusic = useCallback(
    (zone: ZoneId) => {
      stopMusic();
      const ctx = getCtx();
      loopActiveRef.current = true;
      currentZoneRef.current = zone;

      interface ZoneDef {
        bpm: number;
        arpNotes: number[][];
        arpType: OscillatorType;
        arpVol: number;
        arpFilter: number;
        bassNotes: number[];
        bassVol: number;
        chords: Array<{ beat: number; freqs: number[]; dur: number }>;
        chordVol: number;
        kickPattern: number[];
        snarePattern: number[];
        hihatPattern: number[];
        reverbAmt: boolean;
        detuneAmt: number;
      }

      const N = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

      const defs: Record<ZoneId, ZoneDef> = {
        // ── GROUND: A minor, 95 BPM, slow pulsing dark synthwave ─────────
        ground: {
          bpm: 95,
          arpNotes: [
            [N(69), N(72), N(69), N(65), N(69), N(72), N(65), N(67)],
            [N(67), N(69), N(72), N(67), N(65), N(67), N(69), N(65)],
            [N(69), N(65), N(67), N(69), N(72), N(69), N(67), N(65)],
            [N(67), N(72), N(69), N(67), N(65), N(69), N(72), N(74)],
          ],
          arpType: "sawtooth",
          arpVol: 0.07,
          arpFilter: 900,
          bassNotes: [N(33), N(33), N(33), N(36), N(33), N(33), N(36), N(38)],
          bassVol: 0.28,
          chords: [
            { beat: 0, freqs: [N(45), N(52), N(57)], dur: 1.8 },
            { beat: 8, freqs: [N(43), N(50), N(55)], dur: 1.8 },
          ],
          chordVol: 0.06,
          kickPattern: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
          snarePattern: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
          hihatPattern: [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0],
          reverbAmt: true,
          detuneAmt: 0,
        },
        // ── SKY: C minor, 100 BPM, airy but cold and tense ──────────────
        sky: {
          bpm: 100,
          arpNotes: [
            [N(72), N(75), N(79), N(72), N(75), N(82), N(79), N(75)],
            [N(70), N(72), N(75), N(70), N(77), N(75), N(72), N(79)],
            [N(72), N(79), N(82), N(75), N(72), N(75), N(77), N(72)],
            [N(75), N(72), N(70), N(72), N(75), N(79), N(82), N(79)],
          ],
          arpType: "sawtooth",
          arpVol: 0.065,
          arpFilter: 1000,
          bassNotes: [N(36), N(36), N(36), N(39), N(36), N(36), N(34), N(36)],
          bassVol: 0.26,
          chords: [
            { beat: 0, freqs: [N(48), N(55), N(60)], dur: 2.0 },
            { beat: 8, freqs: [N(46), N(53), N(58)], dur: 2.0 },
          ],
          chordVol: 0.055,
          kickPattern: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
          snarePattern: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
          hihatPattern: [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0],
          reverbAmt: true,
          detuneAmt: 0,
        },
        // ── DESERT: E minor Phrygian, 105 BPM, exotic dark pulse ─────────
        desert: {
          bpm: 105,
          arpNotes: [
            [N(64), N(65), N(67), N(64), N(71), N(67), N(65), N(64)],
            [N(62), N(64), N(67), N(69), N(67), N(64), N(62), N(64)],
            [N(60), N(62), N(64), N(67), N(64), N(62), N(67), N(69)],
            [N(64), N(67), N(69), N(64), N(62), N(64), N(67), N(71)],
          ],
          arpType: "sawtooth",
          arpVol: 0.07,
          arpFilter: 850,
          bassNotes: [N(28), N(28), N(30), N(28), N(28), N(31), N(30), N(28)],
          bassVol: 0.3,
          chords: [
            { beat: 0, freqs: [N(40), N(47), N(52)], dur: 1.6 },
            { beat: 8, freqs: [N(38), N(45), N(50)], dur: 1.6 },
          ],
          chordVol: 0.065,
          kickPattern: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
          snarePattern: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
          hihatPattern: [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0],
          reverbAmt: true,
          detuneAmt: 0,
        },
        // ── STORM: D minor, 112 BPM, most aggressive, extra kicks ────────
        storm: {
          bpm: 112,
          arpNotes: [
            [N(62), N(65), N(62), N(69), N(65), N(62), N(65), N(69)],
            [N(60), N(62), N(65), N(60), N(67), N(65), N(62), N(65)],
            [N(62), N(65), N(69), N(65), N(62), N(60), N(62), N(65)],
            [N(65), N(62), N(60), N(62), N(65), N(69), N(67), N(65)],
          ],
          arpType: "sawtooth",
          arpVol: 0.09,
          arpFilter: 1100,
          bassNotes: [N(38), N(38), N(38), N(41), N(38), N(41), N(43), N(38)],
          bassVol: 0.32,
          chords: [
            { beat: 0, freqs: [N(50), N(57), N(62)], dur: 1.2 },
            { beat: 6, freqs: [N(48), N(55), N(60)], dur: 1.2 },
            { beat: 12, freqs: [N(46), N(53), N(58)], dur: 1.2 },
          ],
          chordVol: 0.07,
          kickPattern: [1, 0, 0, 1, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0],
          snarePattern: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
          hihatPattern: [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0],
          reverbAmt: true,
          detuneAmt: 0,
        },
        // ── OLYMPUS: E minor, 105 BPM, epic but ominous ──────────────────
        olympus: {
          bpm: 105,
          arpNotes: [
            [N(64), N(67), N(71), N(64), N(71), N(76), N(71), N(67)],
            [N(62), N(64), N(67), N(62), N(69), N(67), N(64), N(71)],
            [N(64), N(71), N(76), N(71), N(64), N(67), N(69), N(64)],
            [N(67), N(64), N(62), N(64), N(67), N(71), N(74), N(71)],
          ],
          arpType: "sawtooth",
          arpVol: 0.075,
          arpFilter: 1200,
          bassNotes: [N(40), N(40), N(40), N(43), N(40), N(40), N(38), N(40)],
          bassVol: 0.29,
          chords: [
            { beat: 0, freqs: [N(52), N(59), N(64)], dur: 2.2 },
            { beat: 8, freqs: [N(50), N(57), N(62)], dur: 2.2 },
          ],
          chordVol: 0.065,
          kickPattern: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
          snarePattern: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
          hihatPattern: [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0],
          reverbAmt: true,
          detuneAmt: 0,
        },
        // ── ICE: B minor, 100 BPM, coldest and most minimal ──────────────
        ice: {
          bpm: 100,
          arpNotes: [
            [N(71), N(74), N(71), N(0), N(74), N(71), N(0), N(69)],
            [N(69), N(71), N(74), N(0), N(71), N(0), N(69), N(66)],
            [N(71), N(0), N(74), N(71), N(0), N(74), N(76), N(74)],
            [N(74), N(71), N(0), N(69), N(71), N(0), N(74), N(71)],
          ],
          arpType: "sawtooth",
          arpVol: 0.055,
          arpFilter: 800,
          bassNotes: [N(35), N(35), N(0), N(35), N(38), N(0), N(35), N(0)],
          bassVol: 0.25,
          chords: [
            { beat: 0, freqs: [N(47), N(54), N(59)], dur: 3.0 },
            { beat: 12, freqs: [N(45), N(52), N(57)], dur: 2.5 },
          ],
          chordVol: 0.05,
          kickPattern: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
          snarePattern: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
          hihatPattern: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
          reverbAmt: true,
          detuneAmt: 0,
        },
        // ── DREAMING: F# minor, 95 BPM, glitchy hypnotic, detuned ───────
        dreaming: {
          bpm: 95,
          arpNotes: [
            [N(66), N(69), N(66), N(73), N(69), N(66), N(73), N(71)],
            [N(64), N(66), N(69), N(64), N(71), N(69), N(66), N(73)],
            [N(66), N(73), N(71), N(66), N(64), N(66), N(69), N(66)],
            [N(69), N(66), N(64), N(66), N(69), N(73), N(71), N(69)],
          ],
          arpType: "sawtooth",
          arpVol: 0.065,
          arpFilter: 950,
          bassNotes: [N(30), N(30), N(30), N(33), N(30), N(33), N(28), N(30)],
          bassVol: 0.27,
          chords: [
            { beat: 0, freqs: [N(42), N(49), N(54)], dur: 2.0 },
            { beat: 8, freqs: [N(40), N(47), N(52)], dur: 2.0 },
          ],
          chordVol: 0.06,
          kickPattern: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
          snarePattern: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
          hihatPattern: [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0],
          reverbAmt: true,
          detuneAmt: 15,
        },
        // ── ALIEN: C# minor, 112 BPM, industrial dissonant ───────────────
        alien: {
          bpm: 112,
          arpNotes: [
            [N(61), N(64), N(61), N(68), N(64), N(61), N(64), N(66)],
            [N(59), N(61), N(64), N(59), N(66), N(64), N(61), N(68)],
            [N(61), N(64), N(68), N(64), N(61), N(59), N(61), N(64)],
            [N(64), N(61), N(59), N(61), N(64), N(68), N(66), N(64)],
          ],
          arpType: "sawtooth",
          arpVol: 0.08,
          arpFilter: 1200,
          bassNotes: [N(37), N(37), N(37), N(40), N(37), N(37), N(42), N(37)],
          bassVol: 0.31,
          chords: [
            { beat: 0, freqs: [N(49), N(56), N(61)], dur: 1.4 },
            { beat: 6, freqs: [N(47), N(54), N(59)], dur: 1.4 },
            { beat: 12, freqs: [N(44), N(51), N(56)], dur: 1.4 },
          ],
          chordVol: 0.07,
          kickPattern: [1, 0, 0, 0, 1, 0, 1, 0, 1, 0, 0, 0, 1, 0, 1, 0],
          snarePattern: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
          hihatPattern: [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0],
          reverbAmt: true,
          detuneAmt: 0,
        },
        // ── MIRROR: A minor, 100 BPM, fractured echo, slight detune ─────
        mirror: {
          bpm: 100,
          arpNotes: [
            [N(69), N(72), N(69), N(76), N(72), N(69), N(72), N(74)],
            [N(67), N(69), N(72), N(67), N(74), N(72), N(69), N(76)],
            [N(69), N(76), N(74), N(69), N(67), N(69), N(72), N(69)],
            [N(72), N(69), N(67), N(69), N(72), N(76), N(74), N(72)],
          ],
          arpType: "sawtooth",
          arpVol: 0.065,
          arpFilter: 1000,
          bassNotes: [N(33), N(33), N(0), N(36), N(33), N(0), N(31), N(33)],
          bassVol: 0.27,
          chords: [
            { beat: 0, freqs: [N(45), N(52), N(57)], dur: 2.4 },
            { beat: 10, freqs: [N(43), N(50), N(55)], dur: 2.0 },
          ],
          chordVol: 0.06,
          kickPattern: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
          snarePattern: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
          hihatPattern: [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0],
          reverbAmt: true,
          detuneAmt: 8,
        },
        // ── SPACE: D minor, 90 BPM, most minimal cosmic ──────────────────
        space: {
          bpm: 90,
          arpNotes: [
            [N(62), N(65), N(0), N(62), N(69), N(0), N(65), N(62)],
            [N(60), N(62), N(0), N(65), N(0), N(62), N(60), N(0)],
            [N(62), N(0), N(65), N(0), N(69), N(65), N(0), N(62)],
            [N(65), N(62), N(0), N(60), N(0), N(62), N(65), N(0)],
          ],
          arpType: "sawtooth",
          arpVol: 0.055,
          arpFilter: 750,
          bassNotes: [N(38), N(0), N(0), N(0), N(36), N(0), N(0), N(0)],
          bassVol: 0.28,
          chords: [
            { beat: 0, freqs: [N(50), N(57), N(62)], dur: 3.5 },
            { beat: 12, freqs: [N(48), N(55), N(60)], dur: 3.0 },
          ],
          chordVol: 0.06,
          kickPattern: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
          snarePattern: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
          hihatPattern: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
          reverbAmt: true,
          detuneAmt: 0,
        },
        // ── BEYOND: B minor, 115 BPM, maximum tension, fastest darkest ──
        beyond: {
          bpm: 115,
          arpNotes: [
            [N(71), N(74), N(71), N(78), N(74), N(71), N(74), N(76)],
            [N(69), N(71), N(74), N(69), N(76), N(74), N(71), N(78)],
            [N(71), N(78), N(76), N(71), N(69), N(71), N(74), N(71)],
            [N(74), N(71), N(69), N(71), N(74), N(78), N(76), N(74)],
          ],
          arpType: "sawtooth",
          arpVol: 0.085,
          arpFilter: 1300,
          bassNotes: [N(35), N(35), N(38), N(35), N(33), N(35), N(38), N(35)],
          bassVol: 0.33,
          chords: [
            { beat: 0, freqs: [N(47), N(54), N(59)], dur: 1.5 },
            { beat: 6, freqs: [N(45), N(52), N(57)], dur: 1.5 },
            { beat: 12, freqs: [N(43), N(50), N(55)], dur: 1.5 },
          ],
          chordVol: 0.075,
          kickPattern: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
          snarePattern: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
          hihatPattern: [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0],
          reverbAmt: true,
          detuneAmt: 0,
        },
      };

      const def = defs[zone];
      const bps = 60 / def.bpm; // seconds per beat
      const step = bps / 4; // seconds per 16th note
      let barIndex = 0;

      const playBar = () => {
        if (!loopActiveRef.current || currentZoneRef.current !== zone) return;
        const t0 = ctx.currentTime + 0.04;
        const arpBar = def.arpNotes[barIndex % def.arpNotes.length];
        barIndex++;

        // ─ Arp ──────────────────────────────────────────────────────────────────
        for (let i = 0; i < arpBar.length; i++) {
          const f = arpBar[i];
          if (f <= 0) continue;
          // For dreaming zone, randomly skip some notes for glitch effect
          if (zone === "dreaming" && Math.random() < 0.2) continue;
          const t = t0 + i * step * 2; // 8 notes per bar = 8th notes
          sched(
            f,
            def.arpType,
            t,
            step * 1.7,
            def.arpVol,
            def.arpFilter,
            def.detuneAmt,
            def.reverbAmt,
          );
        }

        // ─ Bass ─ cold analog sawtooth with heavy low-pass (Drive-style) ─
        for (let i = 0; i < def.bassNotes.length; i++) {
          const f = def.bassNotes[i];
          if (!f) continue;
          const t = t0 + i * bps;
          // Heavy low-pass filter at 380Hz for cold analog bass character
          sched(f, "sawtooth", t, bps * 0.82, def.bassVol, 380);
          // Sub bass sine layer for physical weight
          sched(f * 0.5, "sine", t, bps * 0.95, def.bassVol * 0.45, 180);
        }

        // ─ Chord stabs ───────────────────────────────────────────────────────
        for (const ch of def.chords) {
          const t = t0 + ch.beat * bps;
          for (const f of ch.freqs) {
            sched(
              f,
              "sawtooth",
              t,
              ch.dur * bps,
              def.chordVol,
              1200,
              0,
              def.reverbAmt,
            );
          }
        }

        // ─ Drums ───────────────────────────────────────────────────────────────
        for (let i = 0; i < 16; i++) {
          const t = t0 + i * step;
          if (def.kickPattern[i])
            kick(t, zone === "storm" ? 0.65 : zone === "beyond" ? 0.7 : 0.55);
          if (def.snarePattern[i]) snare(t, zone === "storm" ? 0.28 : 0.22);
          if (def.hihatPattern[i])
            hihat(
              t,
              zone === "space" || zone === "ice" || zone === "beyond"
                ? 0.03
                : zone === "storm" || zone === "alien"
                  ? 0.045
                  : 0.04,
            );
        }

        // Schedule next bar
        const barDur = 16 * step * 1000;
        schedulerRef.current = setTimeout(playBar, barDur - 40);
      };

      playBar();
    },
    [stopMusic, getCtx, sched, kick, snare, hihat],
  );

  const setMuted = useCallback((muted: boolean) => {
    setIsMuted(muted);
    const master = masterGainRef.current;
    if (master) {
      master.gain.setValueAtTime(
        muted ? 0 : 1,
        ctxRef.current?.currentTime ?? 0,
      );
    }
  }, []);

  // Cleanup AudioContext on unmount to prevent memory leak
  useEffect(() => {
    return () => {
      if (schedulerRef.current) clearTimeout(schedulerRef.current);
      loopActiveRef.current = false;
      ctxRef.current?.close().catch(() => {});
    };
  }, []);

  return {
    playJump,
    playLand,
    playCoin,
    playPowerUp,
    playHit,
    playDeath,
    playCombo,
    playZoneTransition,
    startMusic,
    stopMusic,
    setMuted,
    isMuted,
  };
}
