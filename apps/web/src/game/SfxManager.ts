import type { PlayerState } from "@san-saga/shared";

type Sounds = {
  actions: Record<string, [number, string][]>;
  hits: Record<string, string>;
  blocks: Record<string, string>;
};

export class SfxManager {
  private clips = new Map<string, AudioBuffer>();
  private timelines = new Map<string, { sequence: number; frame: number }>();
  private sounds?: Sounds;
  private loading = false;
  private playing = new Set<AudioBufferSourceNode>();

  private async load(ctx: AudioContext) {
    this.loading = true;
    const base = "/assets/origin/heroes/";
    try {
      const response = await fetch(base + "sounds.json");
      if (!response.ok) return;
      const pack: Sounds = await response.json();
      if (this.ctx !== ctx) return;
      this.sounds = pack;
      const files = new Set([
        ...Object.values(pack.actions).flatMap(list => list.map(([, file]) => file)),
        ...Object.values(pack.hits), ...Object.values(pack.blocks),
      ]);
      await Promise.allSettled([...files].map(async file => {
        const response = await fetch(base + "sounds/" + file.replaceAll("/", "_"));
        if (!response.ok || this.ctx !== ctx) return;
        const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
        if (this.ctx === ctx) this.clips.set(file, buffer);
      }));
    } catch {
      // Keep the oscillator fallback when the optional origin pack is absent.
    }
  }

  private playClip(file: string, volume: number) {
    const buffer = this.clips.get(file);
    if (!buffer || this.muted || !this.ctx) return false;
    const source = this.ctx.createBufferSource();
    const gain = this.ctx.createGain();
    source.buffer = buffer;
    gain.gain.value = volume;
    source.connect(gain).connect(this.ctx.destination);
    source.onended = () => this.playing.delete(source);
    this.playing.add(source);
    source.start();
    return true;
  }

  hasAction(id: string) {
    return this.sounds?.actions[id]?.some(([,file]) => this.clips.has(file)) ?? false;
  }

  // Only cross each ANI cue once, even on hitstop or prediction corrections.
  syncAction(p: Pick<PlayerState, "id" | "activeMoveId" | "moveHitId" | "stateFrame">) {
    const cues = p.activeMoveId && this.sounds?.actions[p.activeMoveId];
    if (!cues) return;
    const last = this.timelines.get(p.id);
    const prev = last?.sequence === p.moveHitId ? last.frame : -1;
    if (prev >= p.stateFrame) return;
    for (const [at, file] of cues) {
      if (at > prev && at <= p.stateFrame) this.playClip(file, 0.25);
    }
    this.timelines.set(p.id, { sequence: p.moveHitId, frame: p.stateFrame });
  }

  playContact(kind: "hits" | "blocks", id: string) {
    const file = this.sounds?.[kind][id];
    return file && this.playClip(file, 0.32);
  }

  resetActions() {
    this.timelines.clear();
    for (const source of this.playing) source.stop();
    this.playing.clear();
  }

  private ctx: AudioContext | null = null;
  private muted = false;

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) this.resetActions();
    else this.unlock();
  }

  isMuted(): boolean {
    return this.muted;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== "undefined") {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && !this.loading) void this.load(ctx);
  }

  private tone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    volume: number
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(25, freqEnd), now + duration);

    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  private noiseBurst(duration: number, filterFreq: number, volume: number): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(filterFreq, ctx.currentTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start();
    noise.stop(ctx.currentTime + duration);
  }

  playSwing(): void {
    this.noiseBurst(0.09, 950, 0.08);
    this.tone(360, 140, 0.08, "triangle", 0.05);
  }

  playShot(): void {
    this.noiseBurst(0.11, 2600, 0.065);
    this.tone(820, 205, 0.1, "triangle", 0.055);
  }

  playHit(heavy: boolean): void {
    if (heavy) {
      this.tone(170, 48, 0.16, "sawtooth", 0.16);
      this.noiseBurst(0.11, 520, 0.14);
    } else {
      this.tone(280, 90, 0.09, "square", 0.09);
      this.noiseBurst(0.06, 1200, 0.09);
    }
  }

  playBlock(): void {
    this.tone(720, 520, 0.09, "triangle", 0.11);
    this.tone(1180, 900, 0.07, "sine", 0.06);
  }

  playGuardBreak(): void {
    this.noiseBurst(0.24, 1800, 0.18);
    this.tone(520, 95, 0.28, "sawtooth", 0.16);
  }

  playJump(): void {
    this.tone(180, 420, 0.11, "sine", 0.08);
  }

  playDash(): void {
    this.noiseBurst(0.12, 1600, 0.1);
    this.tone(240, 480, 0.08, "triangle", 0.05);
  }

  playSkill(): void {
    this.tone(320, 880, 0.16, "sawtooth", 0.1);
    this.tone(640, 1220, 0.18, "sine", 0.08);
  }

  playSwap(): void {
    this.tone(380, 760, 0.1, "sine", 0.09);
    this.tone(570, 1140, 0.14, "triangle", 0.07);
  }

  playDropOut(): void {
    this.tone(380, 65, 0.42, "sawtooth", 0.14);
    this.noiseBurst(0.3, 400, 0.12);
  }

  playKo(): void {
    this.tone(260, 52, 0.45, "sawtooth", 0.18);
    this.tone(130, 38, 0.52, "square", 0.12);
    this.noiseBurst(0.35, 650, 0.16);
  }

  playGearDrop(): void {
    this.tone(620, 180, 0.24, "sawtooth", 0.13);
    this.tone(940, 320, 0.22, "triangle", 0.1);
  }

  playGearPickup(): void {
    this.tone(440, 880, 0.14, "sine", 0.11);
    this.tone(660, 1320, 0.18, "triangle", 0.08);
  }

  playFaint(): void {
    this.tone(720, 420, 0.16, "sine", 0.1);
    this.tone(540, 320, 0.2, "triangle", 0.08);
  }

  playGroundBounce(): void {
    this.tone(140, 55, 0.18, "sawtooth", 0.15);
    this.noiseBurst(0.1, 360, 0.12);
  }

  playGuardCounter(): void {
    this.tone(520, 1280, 0.18, "sawtooth", 0.14);
    this.tone(1040, 1560, 0.14, "sine", 0.1);
  }

  playChargeReady(): void {
    this.tone(480, 760, 0.12, "triangle", 0.09);
  }

  playJumpPad(): void {
    this.tone(240, 920, 0.2, "sine", 0.12);
    this.tone(360, 1280, 0.18, "triangle", 0.07);
  }

  playRailingBreak(): void {
    this.noiseBurst(0.28, 1100, 0.18);
    this.tone(220, 62, 0.26, "sawtooth", 0.15);
  }

  dispose(): void {
    this.resetActions();
    this.clips.clear();
    this.loading = false;
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
