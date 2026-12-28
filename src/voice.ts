export interface VoiceSignalPayload {
  kind: 'offer' | 'answer' | 'ice' | 'state';
  sdp?: RTCSessionDescriptionInit;
  candidate?: RTCIceCandidateInit;
  micOn?: boolean;
  speaking?: boolean;
}

export interface VoiceStateSnapshot {
  supported: boolean;
  connected: boolean;
  micOn: boolean;
  localSpeaking: boolean;
  remoteMicOn: boolean;
  remoteSpeaking: boolean;
  statusText: string;
}

export interface VoiceCallbacks {
  sendSignal: (payload: VoiceSignalPayload) => void;
  onStateChange: (state: VoiceStateSnapshot) => void;
  onToast?: (msg: string, isError?: boolean) => void;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

/**
 * Real-time peer-to-peer WebRTC voice chat signaled over CarromNetworkClient.
 * Handles microphone permissions on explicit user click, mute/unmute, speaking VAD,
 * remote audio playback, and full resource teardown on match end.
 */
export class CarromVoiceChat {
  private callbacks: VoiceCallbacks;
  private pc: RTCPeerConnection | null = null;
  private localStream: MediaStream | null = null;
  private remoteStream: MediaStream | null = null;
  private remoteAudioEl: HTMLAudioElement | null = null;

  private audioCtx: AudioContext | null = null;
  private localAnalyser: AnalyserNode | null = null;
  private remoteAnalyser: AnalyserNode | null = null;
  private vadInterval: number | null = null;
  private pendingCandidates: RTCIceCandidateInit[] = [];

  private active = false;
  private micOn = false;
  private localSpeaking = false;
  private remoteMicOn = false;
  private remoteSpeaking = false;
  private connected = false;
  private statusText = 'Voice Off';
  private isInitiator = false;

  constructor(callbacks: VoiceCallbacks) {
    this.callbacks = callbacks;
  }

  public isSupported(): boolean {
    return (
      typeof window !== 'undefined' &&
      typeof RTCPeerConnection !== 'undefined' &&
      Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)
    );
  }

  public getSnapshot(): VoiceStateSnapshot {
    return {
      supported: this.isSupported(),
      connected: this.connected,
      micOn: this.micOn,
      localSpeaking: this.localSpeaking,
      remoteMicOn: this.remoteMicOn,
      remoteSpeaking: this.remoteSpeaking,
      statusText: this.statusText,
    };
  }

  private emitState(): void {
    this.callbacks.onStateChange(this.getSnapshot());
  }

  /** Enable voice session for an active human multiplayer room/match */
  public setSessionActive(active: boolean, isInitiator = true): void {
    if (!active) {
      this.stop();
      return;
    }
    this.active = true;
    this.isInitiator = isInitiator;
    this.statusText = this.micOn ? 'Mic Live' : 'Voice Ready';
    this.emitState();
  }

  /** Toggle local microphone on/off (requests permission on first activation) */
  public async toggleMic(): Promise<boolean> {
    if (!this.active) {
      this.callbacks.onToast?.('Voice chat is available in Online & Friend Rooms.');
      return false;
    }
    if (!this.isSupported()) {
      this.statusText = 'Voice Unsupported';
      this.emitState();
      this.callbacks.onToast?.('Voice chat is not supported in this browser.', true);
      return false;
    }

    // If we already have a local stream, simply toggle track enabled
    if (this.localStream) {
      this.micOn = !this.micOn;
      for (const track of this.localStream.getAudioTracks()) {
        track.enabled = this.micOn;
      }
      if (!this.micOn) this.localSpeaking = false;
      this.statusText = this.micOn ? (this.connected ? 'Voice Live' : 'Mic On') : 'Mic Muted';
      this.callbacks.sendSignal({ kind: 'state', micOn: this.micOn, speaking: false });
      this.emitState();
      return this.micOn;
    }

    // First-time microphone permission request
    this.statusText = 'Requesting Mic...';
    this.emitState();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });

      if (!this.active) {
        // Session ended while permission prompt was open
        stream.getTracks().forEach((t) => t.stop());
        return false;
      }

      this.localStream = stream;
      this.micOn = true;
      this.setupLocalAnalyser(stream);
      this.ensurePeerConnection();

      if (this.pc) {
        for (const track of stream.getAudioTracks()) {
          track.enabled = true;
          this.pc.addTrack(track, stream);
        }
        await this.createAndSendOffer();
      }

      this.statusText = this.connected ? 'Voice Live' : 'Mic On';
      this.callbacks.sendSignal({ kind: 'state', micOn: true, speaking: false });
      this.emitState();
      return true;
    } catch {
      this.micOn = false;
      this.statusText = 'Mic Denied';
      this.emitState();
      this.callbacks.onToast?.('Microphone permission denied or unavailable.', true);
      return false;
    }
  }

  /** Handle incoming WebRTC signal from CarromNetworkClient */
  public async handleSignal(payload: VoiceSignalPayload): Promise<void> {
    if (!this.active || !payload) return;

    if (payload.kind === 'state') {
      if (typeof payload.micOn === 'boolean') this.remoteMicOn = payload.micOn;
      if (typeof payload.speaking === 'boolean') this.remoteSpeaking = payload.speaking;
      if (!this.remoteMicOn) this.remoteSpeaking = false;
      this.emitState();
      return;
    }

    if (typeof RTCPeerConnection === 'undefined') return;

    try {
      if (payload.kind === 'offer' && payload.sdp) {
        this.ensurePeerConnection();
        if (!this.pc) return;

        // Avoid glare if both sides offered simultaneously
        if (this.pc.signalingState !== 'stable') {
          if (this.isInitiator) return;
          await this.pc.setLocalDescription({ type: 'rollback' });
        }

        await this.pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        await this.flushPendingCandidates();

        const answer = await this.pc.createAnswer();
        await this.pc.setLocalDescription(answer);
        this.callbacks.sendSignal({
          kind: 'answer',
          sdp: this.pc.localDescription?.toJSON() || answer,
        });
      } else if (payload.kind === 'answer' && payload.sdp && this.pc) {
        if (this.pc.signalingState === 'have-local-offer') {
          await this.pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
          await this.flushPendingCandidates();
        }
      } else if (payload.kind === 'ice' && payload.candidate) {
        if (this.pc && this.pc.remoteDescription) {
          await this.pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
        } else {
          this.pendingCandidates.push(payload.candidate);
        }
      }
    } catch {
      // Ignore transient signaling errors cleanly
    }
  }

  private ensurePeerConnection(): void {
    if (this.pc || typeof RTCPeerConnection === 'undefined') return;

    const pc = new RTCPeerConnection(RTC_CONFIG);
    this.pc = pc;

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.callbacks.sendSignal({
          kind: 'ice',
          candidate: ev.candidate.toJSON(),
        });
      }
    };

    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      this.connected = st === 'connected';
      if (st === 'connected') {
        this.statusText = this.micOn ? 'Voice Live' : 'Listening';
      } else if (st === 'connecting') {
        this.statusText = 'Connecting...';
      } else if (st === 'disconnected' || st === 'failed' || st === 'closed') {
        this.connected = false;
        this.remoteSpeaking = false;
        this.statusText = this.micOn ? 'Mic On' : 'Voice Ready';
      }
      this.emitState();
    };

    pc.ontrack = (ev) => {
      const stream = ev.streams[0] || new MediaStream([ev.track]);
      this.remoteStream = stream;
      this.attachRemoteAudio(stream);
      this.setupRemoteAnalyser(stream);
      this.remoteMicOn = true;
      this.emitState();
    };

    this.startVadLoop();
  }

  private async createAndSendOffer(): Promise<void> {
    if (!this.pc) return;
    try {
      const offer = await this.pc.createOffer({ offerToReceiveAudio: true });
      await this.pc.setLocalDescription(offer);
      this.callbacks.sendSignal({
        kind: 'offer',
        sdp: this.pc.localDescription?.toJSON() || offer,
      });
    } catch {
      // ignore
    }
  }

  private async flushPendingCandidates(): Promise<void> {
    if (!this.pc || !this.pc.remoteDescription) return;
    const queued = this.pendingCandidates.splice(0);
    for (const c of queued) {
      try {
        await this.pc.addIceCandidate(new RTCIceCandidate(c));
      } catch {
        // ignore stale ICE candidate
      }
    }
  }

  private attachRemoteAudio(stream: MediaStream): void {
    if (!this.remoteAudioEl) {
      const audio = document.createElement('audio');
      audio.autoplay = true;
      audio.setAttribute('playsinline', 'true');
      audio.volume = 0.9;
      audio.style.display = 'none';
      document.body.appendChild(audio);
      this.remoteAudioEl = audio;
    }
    this.remoteAudioEl.srcObject = stream;
    this.remoteAudioEl.play().catch(() => {
      // Autoplay will resume on next user gesture
    });
  }

  private ensureAudioCtx(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!this.audioCtx) {
      try {
        this.audioCtx = new Ctor();
      } catch {
        return null;
      }
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  private setupLocalAnalyser(stream: MediaStream): void {
    const ctx = this.ensureAudioCtx();
    if (!ctx) return;
    try {
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      this.localAnalyser = analyser;
    } catch {
      this.localAnalyser = null;
    }
  }

  private setupRemoteAnalyser(stream: MediaStream): void {
    const ctx = this.ensureAudioCtx();
    if (!ctx) return;
    try {
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      this.remoteAnalyser = analyser;
    } catch {
      this.remoteAnalyser = null;
    }
  }

  private measureRms(analyser: AnalyserNode | null): number {
    if (!analyser) return 0;
    const data = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteTimeDomainData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i++) {
      const v = (data[i] - 128) / 128;
      sum += v * v;
    }
    return Math.sqrt(sum / data.length);
  }

  private startVadLoop(): void {
    if (this.vadInterval !== null) return;
    this.vadInterval = window.setInterval(() => {
      if (!this.active) return;
      const nextLocal = this.micOn && this.measureRms(this.localAnalyser) > 0.032;
      const nextRemote = this.remoteAnalyser
        ? this.measureRms(this.remoteAnalyser) > 0.025
        : this.remoteSpeaking;

      if (nextLocal !== this.localSpeaking || nextRemote !== this.remoteSpeaking) {
        const localChanged = nextLocal !== this.localSpeaking;
        this.localSpeaking = nextLocal;
        this.remoteSpeaking = nextRemote;
        if (localChanged) {
          this.callbacks.sendSignal({
            kind: 'state',
            micOn: this.micOn,
            speaking: this.localSpeaking,
          });
        }
        this.emitState();
      }
    }, 140);
  }

  /** Cleanly close WebRTC, release mic tracks, and reset state */
  public stop(): void {
    this.active = false;
    this.connected = false;
    this.micOn = false;
    this.localSpeaking = false;
    this.remoteMicOn = false;
    this.remoteSpeaking = false;
    this.statusText = 'Voice Off';
    this.pendingCandidates = [];

    if (this.vadInterval !== null) {
      window.clearInterval(this.vadInterval);
      this.vadInterval = null;
    }

    if (this.localStream) {
      for (const t of this.localStream.getTracks()) {
        try {
          t.stop();
        } catch {
          // ignore
        }
      }
      this.localStream = null;
    }

    if (this.remoteStream) {
      for (const t of this.remoteStream.getTracks()) {
        try {
          t.stop();
        } catch {
          // ignore
        }
      }
      this.remoteStream = null;
    }

    if (this.remoteAudioEl) {
      this.remoteAudioEl.pause();
      this.remoteAudioEl.srcObject = null;
      this.remoteAudioEl.remove();
      this.remoteAudioEl = null;
    }

    if (this.pc) {
      try {
        this.pc.ontrack = null;
        this.pc.onicecandidate = null;
        this.pc.onconnectionstatechange = null;
        this.pc.close();
      } catch {
        // ignore
      }
      this.pc = null;
    }

    this.localAnalyser = null;
    this.remoteAnalyser = null;
    if (this.audioCtx) {
      this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }

    this.emitState();
  }
}
