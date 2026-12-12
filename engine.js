// Web Audio synth voices + global filter. Params are knob values 0-9.
(function (root) {
  const n01 = (v) => v / 9;
  const exp = (x, lo, hi) => lo * Math.pow(hi / lo, x);
  const lin = (x, lo, hi) => lo + (hi - lo) * x;
  const HAT_FREQS = [205.3, 304.4, 369.6, 522.7, 540, 800]; // 808-style metallic partials

  class Engine {
    constructor() {
      const ctx = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.filter = ctx.createBiquadFilter();
      this.filter.type = 'lowpass';
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -10; comp.ratio.value = 4;
      this.bus = ctx.createGain();
      this.bus.connect(this.filter).connect(comp).connect(ctx.destination);
      const len = ctx.sampleRate;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.openGain = null;
      this.setFilter(9, 0);
    }

    resume() { if (this.ctx.state !== 'running') this.ctx.resume(); }

    setFilter(cut, res) {
      const t = this.ctx.currentTime;
      const c = cut >= 9 ? 20000 : exp(n01(cut), 120, 14000);
      this.filter.frequency.setTargetAtTime(c, t, 0.02);
      this.filter.Q.setTargetAtTime(lin(n01(res), 0.7, 14), t, 0.02);
    }

    env(g, t, peak, dur) {
      g.gain.setValueAtTime(peak, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    }
    noiseSrc(t, dur) {
      const s = this.ctx.createBufferSource();
      s.buffer = this.noise; s.start(t, Math.random() * 0.5); s.stop(t + dur);
      return s;
    }

    // idx: 0 kick, 1 snare, 2 closed hat, 3 open hat
    trigger(idx, p, vol, t) {
      const g = n01(vol) ** 2;
      if (g === 0) return;
      [this.kick, this.snare, this.hat, this.hat][idx].call(this, p, g, t, idx === 3);
    }

    kick(p, vol, t) {
      const ctx = this.ctx, [tune, decay, bright, sweep] = p.map(n01);
      const base = exp(tune, 38, 75);
      const dur = lin(decay, 0.18, 0.9);
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(base * (1 + sweep * 6), t);
      o.frequency.exponentialRampToValueAtTime(base, t + lin(sweep, 0.03, 0.12));
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
      lp.frequency.value = exp(bright, 150, 12000);
      const a = ctx.createGain(); this.env(a, t, vol, dur);
      o.connect(lp).connect(a).connect(this.bus);
      o.start(t); o.stop(t + dur + 0.05);
      // short click so brightness is audible
      const ck = this.noiseSrc(t, 0.01), cg = ctx.createGain();
      this.env(cg, t, vol * bright * 0.35, 0.008);
      ck.connect(cg).connect(this.bus);
    }

    snare(p, vol, t) {
      const ctx = this.ctx, [tune, decay, bright, noise] = p.map(n01);
      const dur = lin(decay, 0.1, 0.5);
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
      lp.frequency.value = exp(bright, 1500, 14000);
      lp.connect(this.bus);
      const f = exp(tune, 120, 260);
      const o = ctx.createOscillator(); o.type = 'triangle';
      o.frequency.setValueAtTime(f * 1.6, t);
      o.frequency.exponentialRampToValueAtTime(f, t + 0.04);
      const og = ctx.createGain(); this.env(og, t, vol * lin(noise, 0.9, 0.15), Math.min(dur, 0.15));
      o.connect(og).connect(lp); o.start(t); o.stop(t + 0.2);
      const ns = this.noiseSrc(t, dur + 0.05), hp = ctx.createBiquadFilter();
      hp.type = 'highpass'; hp.frequency.value = 900;
      const ng = ctx.createGain(); this.env(ng, t, vol * lin(noise, 0.2, 0.9), dur);
      ns.connect(hp).connect(ng).connect(lp);
    }

    hat(p, vol, t, open) {
      const ctx = this.ctx, [tune, decay, bright, spread] = p.map(n01);
      const dur = open ? lin(decay, 0.15, 1.0) : lin(decay, 0.02, 0.14);
      if (!open && this.openGain) { // closed hat chokes the open hat
        this.openGain.gain.cancelScheduledValues(t);
        this.openGain.gain.setTargetAtTime(0, t, 0.005);
      }
      const mean = 457, scale = exp(tune, 0.7, 1.6), power = lin(spread, 0.15, 1.3);
      const a = ctx.createGain(); this.env(a, t, vol * 0.5, dur);
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 7000;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = exp(bright, 4500, 18000);
      hp.connect(lp).connect(a).connect(this.bus);
      for (const hf of HAT_FREQS) {
        const o = ctx.createOscillator(); o.type = 'square';
        o.frequency.value = mean * Math.pow(hf / mean, power) * scale;
        o.connect(hp); o.start(t); o.stop(t + dur + 0.05);
      }
      if (open) this.openGain = a;
    }
  }

  root.DM = Object.assign(root.DM || {}, { Engine });
})(window);
