import { bus } from '../core/EventBus.js';
import { clamp } from '../core/MathUtils.js';
import { PlayerState } from '../player/Player.js';

/**
 * All sound in the game, synthesised at runtime with the Web Audio API.
 *
 * There are no audio files. Every engine, rotor, wave and footstep is built
 * from oscillators and filtered noise, which means the project ships with no
 * binary assets, nothing to license or attribute, and nothing to download —
 * and each sound can be driven continuously from game state rather than being
 * a fixed recording that has to be crossfaded.
 *
 * The context is created lazily on the first user gesture, because browsers
 * refuse to start audio before one. Everything degrades silently: if the Web
 * Audio API is missing or the context cannot start, the game plays on without
 * sound rather than failing.
 */

/** A looping voice: a source, a filter and a gain the game can steer. */
class Voice {
  constructor(ctx, destination, node, gainValue = 0) {
    this.ctx = ctx;
    this.node = node;
    this.gain = ctx.createGain();
    this.gain.gain.value = gainValue;
    node.connect(this.gain);
    this.gain.connect(destination);
  }

  /** Eases the level, so nothing ever clicks on or off. */
  setLevel(value, time = 0.12) {
    const now = this.ctx.currentTime;
    this.gain.gain.setTargetAtTime(clamp(value, 0, 1), now, Math.max(0.01, time));
  }
}

export class AudioSystem {
  constructor(settings) {
    this.settings = settings;
    this.ctx = null;
    this.ready = false;
    this.failed = false;
    this.voices = {};
    this._noiseBuffer = null;
    this._lastFootstep = 0;

    this._bind();
  }

  _bind() {
    bus.on('player:footstep', (e) => this.footstep(e));
    bus.on('player:jump', () => this.blip(210, 0.07, 0.16));
    bus.on('player:landed', (e) => this.thud(e && e.hard ? 0.5 : 0.25));
    bus.on('player:splash', () => this.splash());
    bus.on('player:parachute-open', () => this.canopy());
    bus.on('vehicle:impact', (e) => this.thud(clamp(e.impact / 30, 0.2, 0.9)));
    bus.on('jet:touchdown', (e) => this.thud(clamp(e.impact / 12, 0.2, 0.8)));
    bus.on('heli:landed', (e) => this.thud(clamp(e.impact / 10, 0.15, 0.7)));
    bus.on('interaction', () => this.blip(720, 0.05, 0.09));
    bus.on('train:arrived', () => this.blip(480, 0.35, 0.1));
  }

  /**
   * Creates the audio graph. Must be called from a user gesture handler.
   * Safe to call repeatedly.
   */
  start() {
    if (this.ready || this.failed) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) {
      this.failed = true;
      console.warn('[Audio] Web Audio API unavailable — running silently.');
      return;
    }
    try {
      this.ctx = new Ctx();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0;
      // A gentle limiter stops layered engine tones from clipping.
      this.limiter = this.ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -12;
      this.limiter.knee.value = 12;
      this.limiter.ratio.value = 8;
      this.master.connect(this.limiter);
      this.limiter.connect(this.ctx.destination);

      this._buildNoise();
      this._buildVoices();
      this.ready = true;
      this.applySettings(this.settings);
    } catch (err) {
      this.failed = true;
      console.warn('[Audio] failed to initialise — running silently:', err);
    }
  }

  _buildNoise() {
    const ctx = this.ctx;
    const length = Math.floor(ctx.sampleRate * 2);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Slightly smoothed white noise: a touch closer to pink, and less harsh.
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.035 * white) / 1.035;
      data[i] = last * 3.2;
    }
    this._noiseBuffer = buffer;
  }

  _noiseSource(loop = true) {
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer;
    src.loop = loop;
    return src;
  }

  /** A filtered noise bed, used for wind, water, jets and rumble. */
  _noiseVoice(type, frequency, q = 0.7) {
    const src = this._noiseSource();
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    src.connect(filter);
    src.start();
    const voice = new Voice(this.ctx, this.master, filter);
    voice.filter = filter;
    voice.source = src;
    return voice;
  }

  /** A tonal engine voice: stacked saw oscillators through a low-pass. */
  _engineVoice(baseFrequency, partials = [1, 2.02, 3.01]) {
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    filter.Q.value = 1.1;

    const oscillators = [];
    for (const ratio of partials) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = baseFrequency * ratio;
      const oscGain = this.ctx.createGain();
      oscGain.gain.value = 1 / partials.length;
      osc.connect(oscGain);
      oscGain.connect(filter);
      osc.start();
      oscillators.push(osc);
    }

    const voice = new Voice(this.ctx, this.master, filter);
    voice.oscillators = oscillators;
    voice.filter = filter;
    voice.base = baseFrequency;
    voice.setFrequency = (f) => {
      const now = this.ctx.currentTime;
      for (let i = 0; i < oscillators.length; i++) {
        oscillators[i].frequency.setTargetAtTime(f * partials[i], now, 0.06);
      }
    };
    return voice;
  }

  _buildVoices() {
    // Ambience.
    this.voices.wind = this._noiseVoice('bandpass', 480, 0.5);
    this.voices.ocean = this._noiseVoice('lowpass', 420, 0.9);
    this.voices.interior = this._noiseVoice('lowpass', 180, 0.6);

    // Vehicles.
    this.voices.car = this._engineVoice(46, [1, 2.01, 3.03, 4.06]);
    this.voices.jet = this._noiseVoice('bandpass', 900, 1.4);
    this.voices.jetWhine = this._engineVoice(320, [1, 1.51]);
    this.voices.rotorWash = this._noiseVoice('lowpass', 700, 0.8);
    this.voices.boat = this._engineVoice(38, [1, 2.02]);
    this.voices.train = this._noiseVoice('lowpass', 260, 0.7);

    // Rotor thump: a low oscillator whose amplitude is modulated to a beat.
    const thump = this.ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.value = 28;
    const thumpGain = this.ctx.createGain();
    thumpGain.gain.value = 0;
    thump.connect(thumpGain);
    thump.start();
    const lfo = this.ctx.createOscillator();
    lfo.type = 'sawtooth';
    lfo.frequency.value = 12;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 0.85;
    lfo.connect(lfoGain);
    lfoGain.connect(thumpGain.gain);
    lfo.start();
    this.voices.rotor = new Voice(this.ctx, this.master, thumpGain);
    this.voices.rotor.lfo = lfo;
    this.voices.rotor.osc = thump;
  }

  applySettings(settings) {
    this.settings = settings;
    if (!this.ready) return;
    const target = settings.muted ? 0 : clamp(settings.masterVolume ?? 0.7, 0, 1) * 0.85;
    this.master.gain.setTargetAtTime(target, this.ctx.currentTime, 0.15);
  }

  // ------------------------------------------------------------- one-shots

  _envelope(node, peak, attack, decay) {
    const now = this.ctx.currentTime;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(peak, now + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + attack + decay);
    node.connect(gain);
    gain.connect(this.master);
    return { gain, stopAt: now + attack + decay + 0.05 };
  }

  footstep(info) {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    if (now - this._lastFootstep < 0.12) return;
    this._lastFootstep = now;

    const src = this._noiseSource(false);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    // Different surfaces get a different centre frequency and brightness.
    const kind = (info && info.kind) || 'grass';
    const tuning = {
      grass: [420, 1.2],
      sand: [300, 0.9],
      asphalt: [900, 2.4],
      gravel: [1300, 1.8],
      snow: [260, 1.0],
      carpet: [220, 1.0],
      interior: [520, 1.6],
      deck: [700, 1.9],
      panel: [640, 1.8],
    }[kind] || [500, 1.4];
    filter.frequency.value = tuning[0] * (0.85 + Math.random() * 0.3);
    filter.Q.value = tuning[1];
    src.connect(filter);

    const env = this._envelope(filter, info && info.running ? 0.11 : 0.07, 0.005, 0.08);
    src.start(now);
    src.stop(env.stopAt);
  }

  blip(frequency, duration, peak) {
    if (!this.ready) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.value = frequency;
    const env = this._envelope(osc, peak, 0.01, duration);
    osc.start();
    osc.stop(env.stopAt);
  }

  thud(strength) {
    if (!this.ready) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    const now = this.ctx.currentTime;
    osc.frequency.setValueAtTime(120, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.22);
    const env = this._envelope(osc, clamp(strength, 0, 1) * 0.5, 0.006, 0.26);
    osc.start();
    osc.stop(env.stopAt);

    const src = this._noiseSource(false);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    src.connect(filter);
    const nEnv = this._envelope(filter, clamp(strength, 0, 1) * 0.3, 0.004, 0.18);
    src.start(now);
    src.stop(nEnv.stopAt);
  }

  splash() {
    if (!this.ready) return;
    const src = this._noiseSource(false);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const now = this.ctx.currentTime;
    filter.frequency.setValueAtTime(1800, now);
    filter.frequency.exponentialRampToValueAtTime(400, now + 0.4);
    filter.Q.value = 0.8;
    src.connect(filter);
    const env = this._envelope(filter, 0.34, 0.01, 0.45);
    src.start(now);
    src.stop(env.stopAt);
  }

  canopy() {
    if (!this.ready) return;
    const src = this._noiseSource(false);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const now = this.ctx.currentTime;
    filter.frequency.setValueAtTime(320, now);
    filter.frequency.exponentialRampToValueAtTime(1400, now + 0.28);
    filter.Q.value = 1.4;
    src.connect(filter);
    const env = this._envelope(filter, 0.42, 0.02, 0.5);
    src.start(now);
    src.stop(env.stopAt);
  }

  // ---------------------------------------------------------------- update

  /**
   * Steers every continuous voice from the current game state. Called once a
   * frame; all changes go through `setTargetAtTime` so nothing steps.
   */
  update(dt, game) {
    if (!this.ready) return;
    const player = game.player;
    const vehicle = game.vehicles ? game.vehicles.currentVehicle(player) : null;
    const inside = !!player.frame;
    const speed = player.speed;

    // --- ambience --------------------------------------------------------
    const altitude = Math.max(0, player.worldPosition.y);
    const freefall = player.state === PlayerState.FREEFALL;
    const canopy = player.state === PlayerState.PARACHUTE;

    let windLevel = clamp(0.02 + altitude / 6000, 0, 0.16);
    if (freefall) windLevel = 0.5;
    else if (canopy) windLevel = 0.2;
    else if (vehicle && vehicle.type === 'jet' && !inside) windLevel += 0.1;
    if (inside) windLevel *= 0.25;
    this.voices.wind.setLevel(windLevel);
    this.voices.wind.filter.frequency.setTargetAtTime(
      freefall ? 900 : 420 + clamp(speed * 6, 0, 500),
      this.ctx.currentTime,
      0.2
    );

    // Ocean: audible near the shore and out at sea, muffled indoors.
    const world = player.worldPosition;
    const seabed = game.field.height(world.x, world.z);
    const nearWater = clamp(1 - Math.max(0, seabed) / 40, 0, 1);
    this.voices.ocean.setLevel(nearWater * (inside ? 0.06 : 0.2));

    // Interior rumble whenever the player is inside something.
    this.voices.interior.setLevel(inside ? 0.12 : 0);

    // --- vehicles --------------------------------------------------------
    const car = game.vehicles ? game.vehicles.get('continental') : null;
    const heli = game.helicopter;
    const jet = game.jet;
    const yacht = game.yacht;
    const train = game.train;

    const audibility = (v, radius) => {
      if (!v) return 0;
      const d = v.root.position.distanceTo(world);
      return clamp(1 - d / radius, 0, 1);
    };

    if (car) {
      const near = vehicle === car ? 1 : audibility(car, 90);
      const rpm = 0.18 + Math.abs(car.forward) / 60;
      this.voices.car.setFrequency(46 + rpm * 78);
      this.voices.car.filter.frequency.setTargetAtTime(500 + rpm * 1600, this.ctx.currentTime, 0.12);
      this.voices.car.setLevel(near * (car.operator ? 0.16 : 0.05) * (Math.abs(car.forward) > 0.4 ? 1 : 0.35));
    }

    if (heli) {
      const near = vehicle === heli ? 1 : audibility(heli, 320);
      const spin = heli.rotorSpeed;
      this.voices.rotor.setLevel(near * spin * 0.34);
      this.voices.rotor.lfo.frequency.setTargetAtTime(6 + spin * 12, this.ctx.currentTime, 0.2);
      this.voices.rotorWash.setLevel(near * spin * 0.16);
    }

    if (jet) {
      const near = vehicle === jet ? 1 : audibility(jet, 900);
      const power = jet.throttle;
      this.voices.jet.setLevel(near * (0.05 + power * 0.22) * (inside && vehicle === jet ? 0.6 : 1));
      this.voices.jet.filter.frequency.setTargetAtTime(700 + power * 1500, this.ctx.currentTime, 0.25);
      this.voices.jetWhine.setFrequency(280 + power * 460);
      this.voices.jetWhine.setLevel(near * power * 0.07);
    }

    if (yacht) {
      const near = vehicle === yacht ? 1 : audibility(yacht, 200);
      const power = clamp(Math.abs(yacht.forward) / 18, 0, 1);
      this.voices.boat.setFrequency(38 + power * 46);
      this.voices.boat.setLevel(near * (0.04 + power * 0.14));
    }

    if (train) {
      let near = 0;
      for (const trainCar of train.cars) {
        near = Math.max(near, clamp(1 - trainCar.root.position.distanceTo(world) / 260, 0, 1));
      }
      if (vehicle && vehicle.type === 'traincar') near = 1;
      const rolling = clamp(train.speed / 28, 0, 1);
      this.voices.train.setLevel(near * rolling * 0.2);
      this.voices.train.filter.frequency.setTargetAtTime(160 + rolling * 420, this.ctx.currentTime, 0.3);
    }
  }

  suspend() {
    if (this.ready && this.ctx.state === 'running') this.ctx.suspend().catch(() => {});
  }

  resume() {
    if (this.ready && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }
}
