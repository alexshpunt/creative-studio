// Plays the mix and the tracks of a piece in step. While nothing is muted it plays the mix, which is the finished sound; otherwise the
// single tracks, which lack the master.

const SOFT = 0.01; // seconds of the fade when something starts, stops or is muted: no click

export class Player {
  // 48000 as in core/signal.js: then the browser plays the samples of the file as they are.
  context = new AudioContext({ sampleRate: 48000 });
  buffers = {}; // name → AudioBuffer; the mix has the name ''
  loop = false;
  part = null; // { from, to } in seconds, or the whole sound
  heard = null; // null: the mix; otherwise a Set of the names of the tracks
  playing = false;
  #gains = {};
  #sources = [];
  #startedAt = 0; // of the context
  #from = 0; // of the sound

  decode = async (url) => {
    const answer = await fetch(url);
    if (!answer.ok) throw new Error(await answer.text());
    return this.context.decodeAudioData(await answer.arrayBuffer());
  };

  get seconds() { return this.buffers['']?.duration ?? 0; }
  get #range() { return this.part ?? { from: 0, to: this.seconds }; }

  /** Seconds in the sound. */
  get time() {
    if (!this.playing) return this.#from;
    const { from, to } = this.#range, now = this.#from + Math.max(0, this.context.currentTime - this.#startedAt);
    if (now < to) return now;
    return this.loop ? from + ((now - from) % (to - from)) : to;
  }

  /** Other sounds, at the same place. */
  load(buffers) {
    const time = Math.min(this.time, buffers[''].duration);
    this.buffers = buffers;
    if (this.playing) this.#start(time); else this.#from = time;
  }

  play() {
    const { from, to } = this.#range, time = this.time;
    this.context.resume();
    this.playing = true;
    this.#start(time < from || time >= to - 0.005 ? from : time);
  }

  pause() {
    this.#from = this.time;
    this.playing = false;
    this.#stop();
  }

  seek(time) {
    this.#from = Math.min(this.seconds, Math.max(0, time));
    if (this.playing) this.#start(this.#from);
  }

  /** Changes `loop` or `part` without a break in the sound where it can. */
  set(change) {
    const time = this.time;
    Object.assign(this, change);
    const { from, to } = this.#range;
    if (this.playing) this.#start(time < from || time >= to ? from : time);
    else if (this.part) this.#from = from;
  }

  hear(names) {
    this.heard = names;
    for (const [name, gain] of Object.entries(this.#gains)) gain.gain.setTargetAtTime(this.#level(name), this.context.currentTime, SOFT / 3);
  }

  #level(name) { return Number(this.heard ? this.heard.has(name) : name === ''); }

  #stop() {
    const now = this.context.currentTime;
    for (const gain of Object.values(this.#gains)) gain.gain.setTargetAtTime(0, now, SOFT / 3);
    for (const source of this.#sources) source.stop(now + SOFT * 2);
    this.#gains = {};
    this.#sources = [];
  }

  #start(time) {
    this.#stop();
    const { from, to } = this.#range, at = this.context.currentTime + SOFT;
    for (const [name, buffer] of Object.entries(this.buffers)) {
      const source = new AudioBufferSourceNode(this.context, { buffer, loop: this.loop, loopStart: from, loopEnd: to });
      const gain = new GainNode(this.context, { gain: 0 });
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(this.#level(name), at + (time ? SOFT : 0.0005)); // the attack at the very start stays sharp
      source.connect(gain).connect(this.context.destination);
      source.start(at, time);
      if (!this.loop) source.stop(at + to - time);
      this.#gains[name] = gain;
      this.#sources.push(source);
    }
    this.#startedAt = at;
    this.#from = time;
  }
}
