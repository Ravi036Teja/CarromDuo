/**
 * Lightweight, zero-dependency MQTT 3.1.1 over WebSocket (WSS) client.
 * Enables zero-config cross-device multiplayer, private rooms, presence,
 * friend requests, and WebRTC voice signaling on static hosts (e.g. Vercel).
 */

export const DEFAULT_MQTT_BROKERS: readonly string[] = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
];

export interface MqttRelayCallbacks {
  onConnect?: (brokerUrl: string) => void;
  onDisconnect?: () => void;
  onMessage?: (topic: string, payload: string, retain: boolean) => void;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function encodeRemainingLength(len: number): number[] {
  const bytes: number[] = [];
  let x = len;
  do {
    let encoded = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) encoded |= 0x80;
    bytes.push(encoded);
  } while (x > 0);
  return bytes;
}

function encodeUtf8String(str: string): Uint8Array {
  const bytes = encoder.encode(str);
  const out = new Uint8Array(2 + bytes.length);
  out[0] = (bytes.length >> 8) & 0xff;
  out[1] = bytes.length & 0xff;
  out.set(bytes, 2);
  return out;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

function buildPacket(firstByte: number, bodyParts: Uint8Array[]): Uint8Array {
  const body = concatBytes(bodyParts);
  const remLen = encodeRemainingLength(body.length);
  const out = new Uint8Array(1 + remLen.length + body.length);
  out[0] = firstByte;
  for (let i = 0; i < remLen.length; i++) {
    out[1 + i] = remLen[i];
  }
  out.set(body, 1 + remLen.length);
  return out;
}

export class MqttRelayClient {
  private brokers: readonly string[];
  private callbacks: MqttRelayCallbacks;
  private ws: WebSocket | null = null;
  private connected = false;
  private connecting = false;
  private stopped = true;
  private brokerIndex = 0;
  private failedInRound = 0;
  private roundRetries = 0;
  private packetId = 1;

  private subscriptions = new Set<string>();
  private rxBuf = new Uint8Array(0);
  private connectTimeout: number | null = null;
  private pingInterval: number | null = null;
  private reconnectTimer: number | null = null;
  private activeBrokerUrl = '';

  constructor(callbacks: MqttRelayCallbacks, brokers: readonly string[] = DEFAULT_MQTT_BROKERS) {
    this.callbacks = callbacks;
    this.brokers = brokers.length > 0 ? brokers : DEFAULT_MQTT_BROKERS;
  }

  public isConnected(): boolean {
    return this.connected && this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  public isConnecting(): boolean {
    return this.connecting;
  }

  public getBrokerUrl(): string {
    return this.connected ? this.activeBrokerUrl : '';
  }

  public connect(): void {
    if (typeof WebSocket === 'undefined') return;
    if (!this.stopped && (this.connected || this.connecting)) return;
    this.stopped = false;
    this.failedInRound = 0;
    this.roundRetries = 0;
    this.attemptNextBroker();
  }

  public disconnect(): void {
    this.stopped = true;
    this.clearTimers();
    const wasConnected = this.connected;
    this.connected = false;
    this.connecting = false;
    this.activeBrokerUrl = '';
    this.rxBuf = new Uint8Array(0);

    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      try {
        sock.onopen = null;
        sock.onmessage = null;
        sock.onclose = null;
        sock.onerror = null;
        if (sock.readyState === WebSocket.OPEN) {
          sock.send(new Uint8Array([0xe0, 0x00])); // MQTT DISCONNECT
        }
        sock.close();
      } catch {
        // ignore
      }
    }

    if (wasConnected) {
      this.callbacks.onDisconnect?.();
    }
  }

  public subscribe(topicFilter: string): void {
    if (!topicFilter) return;
    const isNew = !this.subscriptions.has(topicFilter);
    this.subscriptions.add(topicFilter);
    if (isNew && this.isConnected()) {
      this.sendSubscribe(topicFilter);
    }
  }

  public unsubscribe(topicFilter: string): void {
    if (!topicFilter) return;
    const existed = this.subscriptions.delete(topicFilter);
    if (existed && this.isConnected()) {
      this.sendUnsubscribe(topicFilter);
    }
  }

  public publish(topic: string, payload: string, retain = false): boolean {
    if (!this.isConnected() || !this.ws) return false;
    try {
      const firstByte = 0x30 | (retain ? 0x01 : 0x00); // PUBLISH QoS 0
      const topicBytes = encodeUtf8String(topic);
      const payloadBytes = encoder.encode(payload);
      const pkt = buildPacket(firstByte, [topicBytes, payloadBytes]);
      this.ws.send(pkt);
      return true;
    } catch {
      return false;
    }
  }

  private clearTimers(): void {
    if (this.connectTimeout !== null) {
      window.clearTimeout(this.connectTimeout);
      this.connectTimeout = null;
    }
    if (this.pingInterval !== null) {
      window.clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private nextPacketId(): number {
    this.packetId = (this.packetId % 65535) + 1;
    return this.packetId;
  }

  private attemptNextBroker(): void {
    if (this.stopped || typeof WebSocket === 'undefined') return;
    this.clearTimers();
    this.rxBuf = new Uint8Array(0);
    this.connected = false;
    this.connecting = true;

    const url = this.brokers[this.brokerIndex % this.brokers.length];
    this.activeBrokerUrl = url;

    let sock: WebSocket;
    try {
      sock = new WebSocket(url, ['mqtt']);
      sock.binaryType = 'arraybuffer';
    } catch {
      this.handleBrokerFailure();
      return;
    }

    this.ws = sock;

    // Fail over quickly if broker is unreachable or slow
    this.connectTimeout = window.setTimeout(() => {
      if (this.ws === sock && !this.connected) {
        try {
          sock.onopen = null;
          sock.onmessage = null;
          sock.onclose = null;
          sock.onerror = null;
          sock.close();
        } catch {
          // ignore
        }
        this.ws = null;
        this.handleBrokerFailure();
      }
    }, 5500);

    sock.onopen = () => {
      if (this.ws !== sock || this.stopped) return;
      this.sendConnectPacket(sock);
    };

    sock.onmessage = (ev) => {
      if (this.ws !== sock || this.stopped) return;
      if (ev.data instanceof ArrayBuffer) {
        this.ingestBytes(new Uint8Array(ev.data));
      } else if (typeof Blob !== 'undefined' && ev.data instanceof Blob) {
        ev.data
          .arrayBuffer()
          .then((buf) => {
            if (this.ws === sock && !this.stopped) {
              this.ingestBytes(new Uint8Array(buf));
            }
          })
          .catch(() => {});
      }
    };

    sock.onerror = () => {
      // onclose will handle cleanup/failover
    };

    sock.onclose = () => {
      if (this.ws !== sock) return;
      this.ws = null;
      const wasConnected = this.connected;
      this.connected = false;
      this.connecting = false;
      this.clearTimers();

      if (this.stopped) return;

      if (wasConnected) {
        this.callbacks.onDisconnect?.();
        this.failedInRound = 0;
        this.reconnectTimer = window.setTimeout(() => {
          this.attemptNextBroker();
        }, 1800);
      } else {
        this.handleBrokerFailure();
      }
    };
  }

  private handleBrokerFailure(): void {
    this.connected = false;
    this.connecting = false;
    this.brokerIndex = (this.brokerIndex + 1) % this.brokers.length;
    this.failedInRound++;

    if (this.failedInRound < this.brokers.length) {
      // Immediately try the next broker in the failover list
      this.reconnectTimer = window.setTimeout(() => {
        this.attemptNextBroker();
      }, 250);
    } else {
      // All brokers in this round failed — notify offline/local-tab fallback and retry gently
      this.failedInRound = 0;
      this.callbacks.onDisconnect?.();
      const delay = Math.min(30000, 5000 * Math.pow(1.6, this.roundRetries));
      this.roundRetries++;
      this.reconnectTimer = window.setTimeout(() => {
        this.attemptNextBroker();
      }, delay);
    }
  }

  private sendConnectPacket(sock: WebSocket): void {
    const rand = Math.random().toString(36).slice(2, 10);
    const stamp = Date.now().toString(36).slice(-4);
    const clientId = `cd_${rand}${stamp}`; // <= 15 chars, alphanumeric + underscore

    const varHeader = new Uint8Array([
      0x00, 0x04, 0x4d, 0x51, 0x54, 0x54, // Protocol Name "MQTT"
      0x04, // Protocol Level 4 (MQTT 3.1.1)
      0x02, // Clean Session = 1
      0x00, 0x3c, // Keep Alive = 60s
    ]);
    const payload = encodeUtf8String(clientId);
    const pkt = buildPacket(0x10, [varHeader, payload]);

    try {
      sock.send(pkt);
    } catch {
      this.handleBrokerFailure();
    }
  }

  private sendSubscribe(topicFilter: string): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const pid = this.nextPacketId();
    const pidBytes = new Uint8Array([(pid >> 8) & 0xff, pid & 0xff]);
    const topicBytes = encodeUtf8String(topicFilter);
    const qosByte = new Uint8Array([0x00]); // QoS 0
    const pkt = buildPacket(0x82, [pidBytes, topicBytes, qosByte]);
    try {
      this.ws.send(pkt);
    } catch {
      // ignore
    }
  }

  private sendUnsubscribe(topicFilter: string): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const pid = this.nextPacketId();
    const pidBytes = new Uint8Array([(pid >> 8) & 0xff, pid & 0xff]);
    const topicBytes = encodeUtf8String(topicFilter);
    const pkt = buildPacket(0xa2, [pidBytes, topicBytes]);
    try {
      this.ws.send(pkt);
    } catch {
      // ignore
    }
  }

  private ingestBytes(chunk: Uint8Array): void {
    if (chunk.length === 0) return;
    const merged = new Uint8Array(this.rxBuf.length + chunk.length);
    merged.set(this.rxBuf, 0);
    merged.set(chunk, this.rxBuf.length);
    this.rxBuf = merged;

    while (this.rxBuf.length >= 2) {
      // Decode Remaining Length varint
      let multiplier = 1;
      let remLen = 0;
      let idx = 1;
      let encodedByte = 0;
      let completeVarint = false;

      while (idx < this.rxBuf.length && idx <= 4) {
        encodedByte = this.rxBuf[idx++];
        remLen += (encodedByte & 0x7f) * multiplier;
        if ((encodedByte & 0x80) === 0) {
          completeVarint = true;
          break;
        }
        multiplier *= 128;
      }

      if (!completeVarint) return; // Need more bytes
      const totalLen = idx + remLen;
      if (this.rxBuf.length < totalLen) return; // Wait for full packet

      const firstByte = this.rxBuf[0];
      const body = this.rxBuf.subarray(idx, totalLen);
      this.rxBuf = this.rxBuf.subarray(totalLen);

      this.handlePacket(firstByte, body);
    }
  }

  private handlePacket(firstByte: number, body: Uint8Array): void {
    const packetType = firstByte >> 4;

    if (packetType === 2) {
      // CONNACK
      const returnCode = body.length >= 2 ? body[1] : 1;
      if (returnCode === 0) {
        if (this.connectTimeout !== null) {
          window.clearTimeout(this.connectTimeout);
          this.connectTimeout = null;
        }
        this.connected = true;
        this.connecting = false;
        this.failedInRound = 0;
        this.roundRetries = 0;

        // Resubscribe all active filters
        for (const filter of this.subscriptions) {
          this.sendSubscribe(filter);
        }

        // Start 25s keepalive PINGREQ
        if (this.pingInterval !== null) window.clearInterval(this.pingInterval);
        this.pingInterval = window.setInterval(() => {
          if (this.ws && this.connected && this.ws.readyState === WebSocket.OPEN) {
            try {
              this.ws.send(new Uint8Array([0xc0, 0x00])); // PINGREQ
            } catch {
              // ignore
            }
          }
        }, 25000);

        this.callbacks.onConnect?.(this.activeBrokerUrl);
      } else {
        // Connection refused — try next broker
        try {
          this.ws?.close();
        } catch {
          // ignore
        }
      }
      return;
    }

    if (packetType === 3) {
      // PUBLISH
      if (body.length < 2) return;
      const qos = (firstByte >> 1) & 0x03;
      const retain = (firstByte & 0x01) !== 0;
      const topicLen = (body[0] << 8) | body[1];
      let pos = 2 + topicLen;
      if (pos > body.length) return;
      const topic = decoder.decode(body.subarray(2, pos));
      if (qos > 0) {
        if (pos + 2 > body.length) return;
        pos += 2; // Skip Packet Identifier
      }
      const payload = decoder.decode(body.subarray(pos));
      this.callbacks.onMessage?.(topic, payload, retain);
      return;
    }

    // SUBACK (9), UNSUBACK (11), PINGRESP (13) require no action
  }
}
