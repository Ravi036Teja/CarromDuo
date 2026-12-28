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

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun3.l.google.com:19302' },
  { urls: 'stun:stun4.l.google.com:19302' },
];

function getRtcConfig(): RTCConfiguration {
  const custom =
    typeof window !== 'undefined' && Array.isArray(window.CARROM_ICE_SERVERS)
      ? window.CARROM_ICE_SERVERS
      : [];
  return {
    iceServers: [...custom, ...DEFAULT_ICE_SERVERS],
    iceCandidatePoolSize: 4,
  };
}

/**
 * Production-ready peer-to-peer WebRTC voice chat signaled over CarromNetworkClient.
 * Implements W3C Perfect Negotiation (glare-free), ICE restart on failure,
 * mobile browser autoplay unlock on user gesture, VAD indicators, and full teardown.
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

  // Perfect Negotiation state
  private makingOffer = false;
  private ignoreOffer = false;
  private iceRestartAttempted = false;

  // Mobile autoplay unlock listener
  private unlockBound: (() => void) | null = null;
  private needsPlaybackUnlock = false;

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
    this.iceRestartAttempted = false;
    this.statusText = this.micOn ? (this.connected ? 'Voice Live' : 'Mic On') : 'Voice Ready';
    this.emitState();
  }

  /** Toggle local microphone on/off (requests permission on first activation) */
  public async toggleMic(): Promise<boolean> {
    if (!this.active) {
      this.callbacks.onToast?.('Voice chat is available in Live Rooms with a friend.');
      return false;
    }

    if (typeof window !== 'undefined' && window.isSecureContext === false) {
      this.statusText = 'HTTPS Needed';
      this.emitState();
      this.callbacks.onToast?.('Microphone access requires HTTPS or localhost.', true);
      return false;
    }

    if (!this.isSupported()) {
      this.statusText = 'Voice Unsupported';
      this.emitState();
      this.callbacks.onToast?.('Voice chat is not supported in this browser.', true);
      return false;
    }

    // Resume remote audio playback on this user gesture if mobile autoplay was blocked
    this.tryResumeRemotePlayback();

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
        stream.getTracks().forEach((t) => t.stop());
        return false;
      }

      this.localStream = stream;
      this.micOn = true;
      this.setupLocalAnalyser(stream);
      this.ensurePeerConnection();

      if (this.pc) {
        const senders = this.pc.getSenders();
        for (const track of stream.getAudioTracks()) {
          track.enabled = true;
          const alreadySending = senders.some((s) => s.track && s.track.kind === 'audio');
          if (alreadySending) {
            const audioSender = senders.find((s) => s.track && s.track.kind === 'audio');
            await audioSender?.replaceTrack(track);
          } else {
            this.pc.addTrack(track, stream);
          }
        }
        // Trigger negotiation if onnegotiationneeded did not already start an offer
        if (!this.makingOffer && this.pc.signalingState === 'stable') {
          await this.createAndSendOffer(false);
        }
      }

      this.statusText = this.connected ? 'Voice Live' : 'Connecting...';
      this.callbacks.sendSignal({ kind: 'state', micOn: true, speaking: false });
      this.emitState();
      return true;
    } catch (err) {
      this.micOn = false;
      const errName = err instanceof DOMException ? err.name : '';
      let msg = 'Microphone permission denied or unavailable.';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        msg = 'Microphone permission denied. Allow mic access in browser settings.';
        this.statusText = 'Mic Denied';
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        msg = 'No microphone detected on this device.';
        this.statusText = 'No Mic';
      } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
        msg = 'Microphone is currently in use by another app.';
        this.statusText = 'Mic Busy';
      } else {
        this.statusText = 'Mic Error';
      }
      this.emitState();
      this.callbacks.onToast?.(msg, true);
      return false;
    }
  }

  /** Handle incoming WebRTC signal from CarromNetworkClient using Perfect Negotiation */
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
      this.ensurePeerConnection();
      if (!this.pc) return;

      const polite = !this.isInitiator;

      if (payload.kind === 'offer' && payload.sdp) {
        const offerCollision =
          this.makingOffer || this.pc.signalingState !== 'stable';
        this.ignoreOffer = !polite && offerCollision;
        if (this.ignoreOffer) {
          return;
        }

        if (offerCollision && this.pc.signalingState !== 'stable') {
          await this.pc.setLocalDescription({ type: 'rollback' });
        }

        await this.pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
        await this.flushPendingCandidates();

        // If we already have local mic tracks not yet added, attach them before answering
        if (this.localStream) {
          const senders = this.pc.getSenders();
          for (const track of this.localStream.getAudioTracks()) {
            if (!senders.some((s) => s.track === track)) {
              this.pc.addTrack(track, this.localStream);
            }
          }
        }

        const answer = await this.pc.createAnswer();
        await this.pc.setLocalDescription(answer);
        this.callbacks.sendSignal({
          kind: 'answer',
          sdp: this.pc.localDescription?.toJSON() || answer,
        });
      } else if (payload.kind === 'answer' && payload.sdp) {
        if (this.pc.signalingState === 'have-local-offer') {
          await this.pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
          await this.flushPendingCandidates();
        }
      } else if (payload.kind === 'ice' && payload.candidate) {
        try {
          if (this.pc.remoteDescription && this.pc.remoteDescription.type) {
            await this.pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
          } else {
            this.pendingCandidates.push(payload.candidate);
          }
        } catch {
          if (!this.ignoreOffer) {
            // ignore transient candidate race
          }
        }
      }
    } catch {
      // Ignore transient signaling errors cleanly
    }
  }

  private ensurePeerConnection(): void {
    if (this.pc || typeof RTCPeerConnection === 'undefined') return;

    const pc = new RTCPeerConnection(getRtcConfig());
    this.pc = pc;

    pc.onnegotiationneeded = async () => {
      if (!this.active || !this.pc || this.makingOffer) return;
      await this.createAndSendOffer(false);
    };

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.callbacks.sendSignal({
          kind: 'ice',
          candidate: ev.candidate.toJSON(),
        });
      }
    };

    pc.oniceconnectionstatechange = () => {
      const iceState = pc.iceConnectionState;
      if (iceState === 'connected' || iceState === 'completed') {
        this.connected = true;
        this.iceRestartAttempted = false;
        this.statusText = this.micOn ? 'Voice Live' : 'Listening';
        this.emitState();
      } else if (iceState === 'failed' && this.active && !this.iceRestartAttempted) {
        this.iceRestartAttempted = true;
        this.statusText = 'Reconnecting...';
        this.emitState();
        if (this.isInitiator) {
          this.createAndSendOffer(true).catch(() => {});
        }
      }
    };

    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      this.connected = st === 'connected';
      if (st === 'connected') {
        this.statusText = this.micOn ? 'Voice Live' : 'Listening';
        this.tryResumeRemotePlayback();
      } else if (st === 'connecting') {
        this.statusText = 'Connecting...';
      } else if (st === 'failed') {
        this.connected = false;
        this.remoteSpeaking = false;
        if (!this.iceRestartAttempted && this.isInitiator && this.active) {
          this.iceRestartAttempted = true;
          this.statusText = 'Reconnecting...';
          this.createAndSendOffer(true).catch(() => {});
        } else {
          this.statusText = 'Voice Failed';
        }
      } else if (st === 'disconnected' || st === 'closed') {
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

  private async createAndSendOffer(iceRestart = false): Promise<void> {
    if (!this.pc || !this.active) return;
    try {
      this.makingOffer = true;
      const offer = await this.pc.createOffer({
        offerToReceiveAudio: true,
        iceRestart,
      });
      if (this.pc.signalingState !== 'stable') return;
      await this.pc.setLocalDescription(offer);
      this.callbacks.sendSignal({
        kind: 'offer',
        sdp: this.pc.localDescription?.toJSON() || offer,
      });
    } catch {
      // ignore
    } finally {
      this.makingOffer = false;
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
      audio.setAttribute('webkit-playsinline', 'true');
      audio.volume = 1.0;
      audio.style.display = 'none';
      document.body.appendChild(audio);
      this.remoteAudioEl = audio;
    }
    this.remoteAudioEl.srcObject = stream;
    this.remoteAudioEl.play().catch(() => {
      this.needsPlaybackUnlock = true;
      this.bindPlaybackUnlock();
      this.callbacks.onToast?.("Tap anywhere to hear your friend's voice!");
    });
  }

  private bindPlaybackUnlock(): void {
    if (this.unlockBound) return;
    this.unlockBound = () => {
      this.tryResumeRemotePlayback();
    };
    document.addEventListener('pointerdown', this.unlockBound, { passive: true });
    document.addEventListener('touchstart', this.unlockBound, { passive: true });
    document.addEventListener('click', this.unlockBound, { passive: true });
  }

  private unbindPlaybackUnlock(): void {
    if (!this.unlockBound) return;
    document.removeEventListener('pointerdown', this.unlockBound);
    document.removeEventListener('touchstart', this.unlockBound);
    document.removeEventListener('click', this.unlockBound);
    this.unlockBound = null;
  }

  private tryResumeRemotePlayback(): void {
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
    if (this.remoteAudioEl && this.remoteAudioEl.srcObject) {
      this.remoteAudioEl
        .play()
        .then(() => {
          this.needsPlaybackUnlock = false;
          this.unbindPlaybackUnlock();
        })
        .catch(() => {
          this.needsPlaybackUnlock = true;
        });
    }
  }

  private ensureAudioCtx(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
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
      if (this.needsPlaybackUnlock && this.remoteAudioEl && !this.remoteAudioEl.paused) {
        this.needsPlaybackUnlock = false;
        this.unbindPlaybackUnlock();
      }
      const nextLocal = this.micOn && this.measureRms(this.localAnalyser) > 0.03;
      const nextRemote = this.remoteAnalyser
        ? this.measureRms(this.remoteAnalyser) > 0.022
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
    this.makingOffer = false;
    this.ignoreOffer = false;
    this.iceRestartAttempted = false;
    this.needsPlaybackUnlock = false;
    this.unbindPlaybackUnlock();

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
        this.pc.onnegotiationneeded = null;
        this.pc.ontrack = null;
        this.pc.onicecandidate = null;
        this.pc.oniceconnectionstatechange = null;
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
