import type { AuraParams } from './params';

export interface MeterData {
  corr: number[];
  rms: number[];
  gCorr: number;
}

export type SourceKind = 'none' | 'file' | 'demo' | 'mic';

export interface EngineState {
  ready: boolean;
  playing: boolean;
  sampleRate: number;
  latencyMs: number;
  sourceKind: SourceKind;
  sourceName: string;
  hasSidechain: boolean;
}

export interface Tap {
  L: AnalyserNode;
  R: AnalyserNode;
  M: AnalyserNode;
  S: AnalyserNode;
  nodes: AudioNode[];
}

function makeAnalyser(ctx: AudioContext): AnalyserNode {
  const a = ctx.createAnalyser();
  a.fftSize = 4096;
  a.smoothingTimeConstant = 0.82;
  a.minDecibels = -100;
  a.maxDecibels = 0;
  return a;
}

function makeTap(ctx: AudioContext, src: AudioNode): Tap {
  const split = ctx.createChannelSplitter(2);
  src.connect(split);
  const L = makeAnalyser(ctx);
  const R = makeAnalyser(ctx);
  const M = makeAnalyser(ctx);
  const S = makeAnalyser(ctx);
  split.connect(L, 0);
  split.connect(R, 1);

  const gLm = ctx.createGain();
  gLm.gain.value = 0.5;
  const gRm = ctx.createGain();
  gRm.gain.value = 0.5;
  split.connect(gLm, 0);
  split.connect(gRm, 1);
  const midMix = ctx.createGain();
  midMix.gain.value = 1;
  gLm.connect(midMix);
  gRm.connect(midMix);
  midMix.connect(M);

  const gLs = ctx.createGain();
  gLs.gain.value = 0.5;
  const gRs = ctx.createGain();
  gRs.gain.value = -0.5;
  split.connect(gLs, 0);
  split.connect(gRs, 1);
  const sideMix = ctx.createGain();
  sideMix.gain.value = 1;
  gLs.connect(sideMix);
  gRs.connect(sideMix);
  sideMix.connect(S);

  return {
    L,
    R,
    M,
    S,
    nodes: [split, gLm, gRm, midMix, gLs, gRs, sideMix, L, R, M, S],
  };
}

function disposeTap(tap: Tap | null) {
  if (!tap) return;
  for (const n of tap.nodes) {
    try {
      n.disconnect();
    } catch {
      /* already disconnected */
    }
  }
}

export class AuraEngine {
  ctx: AudioContext | null = null;
  node: AudioWorkletNode | null = null;
  post: Tap | null = null;
  pre: Tap | null = null;
  buffer: AudioBuffer | null = null;
  sideBuffer: AudioBuffer | null = null;
  bufferName = '';
  kind: SourceKind = 'none';
  playing = false;
  latencyMs = 0;

  params: AuraParams | null = null;
  onMeters: ((m: MeterData) => void) | null = null;
  onState: ((s: EngineState) => void) | null = null;

  private bufferSrc: AudioBufferSourceNode | null = null;
  private sideSrc: AudioBufferSourceNode | null = null;
  private micStream: MediaStream | null = null;
  private micNode: MediaStreamAudioSourceNode | null = null;
  private preSink: GainNode | null = null;
  private initPromise: Promise<void> | null = null;

  state(): EngineState {
    return {
      ready: !!this.ctx,
      playing: this.playing,
      sampleRate: this.ctx ? this.ctx.sampleRate : 0,
      latencyMs: this.latencyMs,
      sourceKind: this.kind,
      sourceName: this.bufferName,
      hasSidechain: !!this.sideBuffer,
    };
  }

  private emit() {
    this.onState && this.onState(this.state());
  }

  async init(): Promise<void> {
    if (this.ctx) return;
    if (this.initPromise) return this.initPromise;
    this.initPromise = (async () => {
      const Ctor: typeof AudioContext =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctor({ latencyHint: 'interactive' });
      await ctx.audioWorklet.addModule('/worklet/aura-worklet.js');
      const node = new AudioWorkletNode(ctx, 'aura-processor', {
        numberOfInputs: 2,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        channelCount: 2,
        channelCountMode: 'explicit',
        channelInterpretation: 'speakers',
      });
      node.port.onmessage = (ev: MessageEvent) => {
        const d = ev.data;
        if (!d) return;
        if (d.type === 'meters') {
          if (this.onMeters) {
            this.onMeters({
              corr: Array.from(d.corr as Float32Array),
              rms: Array.from(d.rms as Float32Array),
              gCorr: d.gCorr as number,
            });
          }
        } else if (d.type === 'status') {
          this.latencyMs = d.latencyMs as number;
          this.emit();
        }
      };
      node.connect(ctx.destination);
      this.ctx = ctx;
      this.node = node;
      this.post = makeTap(ctx, node);
      if (this.params) node.port.postMessage({ type: 'params', params: this.params });
      this.emit();
    })();
    return this.initPromise;
  }

  setParams(p: AuraParams) {
    this.params = p;
    if (this.node) this.node.port.postMessage({ type: 'params', params: p });
  }

  private buildPreTap(src: AudioNode): Tap {
    const ctx = this.ctx!;
    const tap = makeTap(ctx, src);
    const sink = ctx.createGain();
    sink.gain.value = 0;
    sink.connect(ctx.destination);
    for (const n of [tap.L, tap.R, tap.M, tap.S]) n.connect(sink);
    tap.nodes.push(sink);
    this.preSink = sink;
    return tap;
  }

  private stopSources() {
    if (this.bufferSrc) {
      try {
        this.bufferSrc.stop();
      } catch {
        /* not started */
      }
      this.bufferSrc.disconnect();
      this.bufferSrc = null;
    }
    if (this.sideSrc) {
      try {
        this.sideSrc.stop();
      } catch {
        /* not started */
      }
      this.sideSrc.disconnect();
      this.sideSrc = null;
    }
    if (this.micNode) {
      this.micNode.disconnect();
      this.micNode = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    if (this.pre) {
      disposeTap(this.pre);
      this.pre = null;
    }
    if (this.preSink) {
      this.preSink.disconnect();
      this.preSink = null;
    }
  }

  private startSidechain() {
    if (!this.ctx || !this.node || !this.sideSrc) {
      // nothing to replace
    }
    if (!this.ctx || !this.node || !this.sideBuffer) return;
    const s = this.ctx.createBufferSource();
    s.buffer = this.sideBuffer;
    s.loop = true;
    s.connect(this.node, 0, 1);
    s.start();
    this.sideSrc = s;
  }

  /** Load and start a decoded buffer (first input). */
  async playBuffer(buffer: AudioBuffer, name: string, kind: 'file' | 'demo') {
    await this.init();
    const ctx = this.ctx!;
    this.stopSources();
    this.buffer = buffer;
    this.bufferName = name;
    this.kind = kind;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    this.pre = this.buildPreTap(src);
    src.connect(this.node!, 0, 0);
    await ctx.resume();
    src.start();
    this.bufferSrc = src;
    this.startSidechain();
    this.playing = true;
    this.emit();
  }

  async enableMic() {
    await this.init();
    const ctx = this.ctx!;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    this.stopSources();
    const src = ctx.createMediaStreamSource(stream);
    this.pre = this.buildPreTap(src);
    src.connect(this.node!, 0, 0);
    await ctx.resume();
    this.micStream = stream;
    this.micNode = src;
    this.kind = 'mic';
    this.playing = true;
    this.buffer = null;
    this.bufferName = 'Microphone';
    this.startSidechain();
    this.emit();
  }

  async togglePlayback() {
    if (!this.ctx || this.kind === 'none') return;
    if (this.ctx.state === 'running') await this.ctx.suspend();
    else await this.ctx.resume();
    this.playing = this.ctx.state === 'running';
    this.emit();
  }

  setSidechain(buf: AudioBuffer | null) {
    this.sideBuffer = buf;
    if (this.sideSrc) {
      try {
        this.sideSrc.stop();
      } catch {
        /* not started */
      }
      this.sideSrc.disconnect();
      this.sideSrc = null;
    }
    if (buf && this.node && (this.bufferSrc || this.micNode)) {
      this.startSidechain();
    }
    this.emit();
  }

  /** Stop audio and release the context (used on unmount). */
  async dispose() {
    this.stopSources();
    if (this.node) {
      this.node.disconnect();
      this.node.port.onmessage = null;
      this.node = null;
    }
    disposeTap(this.post);
    this.post = null;
    if (this.ctx) {
      try {
        await this.ctx.close();
      } catch {
        /* already closed */
      }
      this.ctx = null;
    }
    this.playing = false;
  }
}
