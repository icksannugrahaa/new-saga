import type { ClientMessage, ServerMessage } from "@san-saga/shared";

export type NetClientCallbacks = {
  onOpen?: () => void;
  onClose?: () => void;
  onError?: (err: string) => void;
  onMessage?: (msg: ServerMessage) => void;
  onPing?: (rttMs: number) => void;
};

export class NetClient {
  private ws: WebSocket | null = null;
  private callbacks: NetClientCallbacks;
  private pingTimer: number | null = null;
  private simulatedLatencyMs = 0;
  private pendingTimers = new Set<number>();

  constructor(callbacks: NetClientCallbacks) {
    this.callbacks = callbacks;
  }

  setSimulatedLatency(ms: number): void {
    this.simulatedLatencyMs = Math.max(0, Math.min(300, ms));
  }

  getSimulatedLatency(): number {
    return this.simulatedLatencyMs;
  }

  isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN;
  }

  connect(url: string): void {
    this.disconnect();
    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.callbacks.onOpen?.();
        this.startPingLoop();
      };

      ws.onmessage = (event) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(String(event.data)) as ServerMessage;
        } catch {
          return;
        }

        if (msg.type === "pong") {
          this.callbacks.onPing?.(Math.max(0, Math.round(performance.now() - msg.clientTime)));
          return;
        }

        if (this.simulatedLatencyMs > 0) {
          const id = window.setTimeout(() => {
            this.pendingTimers.delete(id);
            this.callbacks.onMessage?.(msg);
          }, this.simulatedLatencyMs / 2);
          this.pendingTimers.add(id);
        } else {
          this.callbacks.onMessage?.(msg);
        }
      };

      ws.onerror = () => {
        this.callbacks.onError?.("Failed to connect to game server");
      };

      ws.onclose = () => {
        this.stopPingLoop();
        this.ws = null;
        this.callbacks.onClose?.();
      };
    } catch {
      this.callbacks.onError?.("Invalid WebSocket server URL");
    }
  }

  send(msg: ClientMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const payload = JSON.stringify(msg);
    if (this.simulatedLatencyMs > 0 && msg.type === "input") {
      const id = window.setTimeout(() => {
        this.pendingTimers.delete(id);
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(payload);
        }
      }, this.simulatedLatencyMs / 2);
      this.pendingTimers.add(id);
    } else {
      this.ws.send(payload);
    }
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.pingTimer = window.setInterval(() => {
      if (this.isConnected()) {
        this.send({ type: "ping", clientTime: performance.now() });
      }
    }, 2000);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  disconnect(): void {
    this.stopPingLoop();
    for (const id of this.pendingTimers) {
      window.clearTimeout(id);
    }
    this.pendingTimers.clear();
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      old.onopen = null;
      old.onmessage = null;
      old.onerror = null;
      old.onclose = null;
      old.close();
    }
  }
}
