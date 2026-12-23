export interface RealtimeEvent {
  type: string;
  bookingId?: string;
  patientId?: string;
  providerId?: string;
  previousProviderId?: string;
  requestId?: string;
  attemptNumber?: number;
  passNumber?: number;
  remainingSeconds?: number;
  expiresInSeconds?: number;
  expiresAt?: string;
  assignmentMode?: 'AUTO' | 'MANUAL' | string;
  status?: string;
  bookingStatus?: string;
  serviceName?: string;
  patientName?: string;
  deliveryAddress?: string;
  totalAmount?: number;
  bookingItems?: any[];
  vitalsRecorded?: any;
  itemId?: string;
  actor?: string;
  provider?: any;
  booking?: any;
  message?: string;
  timestamp?: string;
  [key: string]: any;
}

export interface RealtimeConnectionParams {
  role: 'patient' | 'provider' | 'admin';
  userId?: string;
  providerId?: string;
  bookingIds?: string[];
  onEvent: (event: RealtimeEvent) => void;
  onStatusChange?: (connected: boolean) => void;
  onReconnect?: () => void;
}

export class RealtimeEventClient {
  private ws: WebSocket | null = null;
  private params: RealtimeConnectionParams | null = null;
  private reconnectAttempt = 0;
  private reconnectTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private closedByCaller = false;
  private hasConnectedBefore = false;
  private visibilityListener: (() => void) | null = null;
  private onlineListener: (() => void) | null = null;

  public connect(params: RealtimeConnectionParams): void {
    this.disconnect();
    this.closedByCaller = false;
    this.params = params;
    this.bindLifecycleListeners();
    this.openSocket();
  }

  public updateBookingsSubscription(bookingIds: string[]): void {
    if (this.params) {
      this.params.bookingIds = bookingIds;
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(
          JSON.stringify({
            type: 'subscribe',
            bookingIds,
          })
        );
      } catch {
        // Ignore transient send errors while closing
      }
    }
  }

  public disconnect(): void {
    this.closedByCaller = true;
    this.clearTimers();
    this.unbindLifecycleListeners();
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      sock.onopen = null;
      sock.onmessage = null;
      sock.onerror = null;
      sock.onclose = null;
      try {
        sock.close(1000, 'Client disconnect');
      } catch {}
    }
    this.params?.onStatusChange?.(false);
  }

  private buildWsUrl(): string {
    const p = this.params!;
    const qs = new URLSearchParams();
    qs.set('role', p.role);
    if (p.userId) qs.set('userId', p.userId);
    if (p.providerId) qs.set('providerId', p.providerId);
    if (p.bookingIds && p.bookingIds.length > 0) {
      qs.set('bookingIds', p.bookingIds.join(','));
    }

    const rawApiBase = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
    if (rawApiBase.startsWith('http://') || rawApiBase.startsWith('https://')) {
      const apiUrl = new URL(rawApiBase);
      const wsProto = apiUrl.protocol === 'https:' ? 'wss:' : 'ws:';
      const basePath = apiUrl.pathname.replace(/\/+$/, '');
      const apiPrefix = basePath.endsWith('/api') ? basePath : `${basePath}/api`;
      return `${wsProto}//${apiUrl.host}${apiPrefix}/ws/events?${qs.toString()}`;
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/api/ws/events?${qs.toString()}`;
  }

  private openSocket(): void {
    if (this.closedByCaller || !this.params || typeof window === 'undefined') {
      return;
    }
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    let socket: WebSocket;
    try {
      socket = new WebSocket(this.buildWsUrl());
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.ws = socket;

    socket.onopen = () => {
      if (this.closedByCaller || this.ws !== socket) return;
      const isReconnect = this.hasConnectedBefore;
      this.hasConnectedBefore = true;
      this.reconnectAttempt = 0;
      this.startHeartbeat();
      this.params?.onStatusChange?.(true);
      if (isReconnect) {
        this.params?.onReconnect?.();
      }
    };

    socket.onmessage = (msgEvent) => {
      if (this.closedByCaller || this.ws !== socket) return;
      if (msgEvent.data === 'ping') {
        try {
          socket.send('pong');
        } catch {}
        return;
      }
      if (msgEvent.data === 'pong') {
        return;
      }
      try {
        const parsed = JSON.parse(msgEvent.data) as RealtimeEvent;
        if (!parsed || typeof parsed !== 'object') return;
        if (parsed.type === 'ping') {
          try {
            socket.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
          } catch {}
          return;
        }
        if (parsed.type === 'pong' || parsed.type === 'connected') {
          return;
        }
        this.params?.onEvent(parsed);
      } catch {
        // Ignore malformed non-JSON frames
      }
    };

    socket.onerror = () => {
      // onclose handles reconnect backoff
    };

    socket.onclose = () => {
      if (this.ws === socket) {
        this.ws = null;
      }
      this.clearHeartbeat();
      this.params?.onStatusChange?.(false);
      if (!this.closedByCaller) {
        this.scheduleReconnect();
      }
    };
  }

  private scheduleReconnect(): void {
    if (this.closedByCaller || this.reconnectTimer !== null) return;
    const baseMs = Math.min(15000, 1000 * Math.pow(2, this.reconnectAttempt));
    const jitterMs = Math.floor(Math.random() * 350);
    this.reconnectAttempt = Math.min(this.reconnectAttempt + 1, 6);
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.openSocket();
    }, baseMs + jitterMs);
  }

  private startHeartbeat(): void {
    this.clearHeartbeat();
    this.heartbeatTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
        } catch {}
      }
    }, 25000);
  }

  private clearHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private clearTimers(): void {
    this.clearHeartbeat();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private bindLifecycleListeners(): void {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    this.visibilityListener = () => {
      if (document.visibilityState !== 'visible' || this.closedByCaller) return;
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        if (this.reconnectTimer !== null) {
          window.clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
        }
        this.reconnectAttempt = 0;
        this.openSocket();
        this.params?.onReconnect?.();
      }
    };
    this.onlineListener = () => {
      if (this.closedByCaller) return;
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        if (this.reconnectTimer !== null) {
          window.clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
        }
        this.reconnectAttempt = 0;
        this.openSocket();
      }
    };
    document.addEventListener('visibilitychange', this.visibilityListener);
    window.addEventListener('online', this.onlineListener);
  }

  private unbindLifecycleListeners(): void {
    if (typeof document !== 'undefined' && this.visibilityListener) {
      document.removeEventListener('visibilitychange', this.visibilityListener);
      this.visibilityListener = null;
    }
    if (typeof window !== 'undefined' && this.onlineListener) {
      window.removeEventListener('online', this.onlineListener);
      this.onlineListener = null;
    }
  }
}
