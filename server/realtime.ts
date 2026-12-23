import {withoutVisitCodes} from './services/responsePolicy.ts';
import { sessionActor } from './middleware/rbac.ts';
import { isAllowedOrigin } from './config.ts';
import type { IncomingMessage } from 'http';
import type { Duplex } from 'stream';
import { WebSocket, WebSocketServer } from 'ws';
import { queryOne, withConnection } from './db.ts';

const WS_PATHS = new Set(['/api/ws/events', '/ws/events', '/ws/bookings']);

interface ClientSubscription {
  ws: WebSocket;
  token: string;
  role: string;
  userId: string | null;
  providerId: string | null;
  bookingIds: Set<string>;
  delivery: Promise<void>;
  lastPongAt: number;
  pendingEvents:number;messageWindow:number;messages:number;
}

async function allowed(token: string, role: string, id: string, offer = false) {
  const actor = await sessionActor(token);
  if (!actor || actor.role !== role || !id) return false;
  if (role === 'patient')
    return !!(await withConnection((c) =>
      queryOne(
        c,
        'SELECT b.id FROM bookings b JOIN patients p ON p.id=b.patient_id WHERE b.id=? AND p.user_id=?',
        [id, actor.uid],
      ),
    ));
  if (role !== 'provider' || !actor.providerId) return false;
  return !!(await withConnection((c) =>
    queryOne(
      c,
      offer
        ? "SELECT id FROM visit_dispatch_attempts WHERE visit_id=? AND provider_id=? AND outcome='pending' AND expires_at>NOW()"
        : 'SELECT id FROM bookings WHERE id=? AND provider_id=?',
      [id, actor.providerId],
    ),
  ));
}

class ConnectionManager {
  private readonly connections = new Map<WebSocket, ClientSubscription>();
  private readonly wss = new WebSocketServer({ noServer: true,maxPayload:65536 });
  private heartbeatTimer: NodeJS.Timeout | null = null;

  startHeartbeat(): void {
    if (this.heartbeatTimer) return;
    this.heartbeatTimer = setInterval(() => {
      this.sweepAndPingOnce(55_000);
    }, 20_000);
    this.heartbeatTimer.unref?.();
  }

  stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    for (const ws of this.connections.keys()) {
      try {
        ws.close(1001, 'Server shutting down');
      } catch {
        // ignore
      }
    }
    this.connections.clear();
  }

  shouldHandlePath(urlString: string | undefined): boolean {
    if (!urlString) return false;
    const pathname = urlString.split('?')[0];
    return WS_PATHS.has(pathname);
  }

  handleUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer): void {
    const parsed = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    const role = parsed.searchParams.get('role') || 'patient';
    const origin = request.headers.origin;
    if (origin && !isAllowedOrigin(origin)) {
      socket.destroy();
      return;
    }
    const cookie = request.headers.cookie
      ?.split(';')
      .map((x) => x.trim())
      .find((x) => x.startsWith('m2m_token='));
    const token =
      request.headers.authorization?.replace(/^Bearer /i, '') ||
      cookie?.slice('m2m_token='.length) ||
      '';
    if (!token || (!request.headers.authorization && !origin)) {
      socket.destroy();
      return;
    }
    this.wss.handleUpgrade(request, socket, head, async (ws) => {
      ws.on('error', () => this.connections.delete(ws));
      const actor = await sessionActor(token).catch(() => null);
      if (!actor || actor.role !== role || role === 'admin' || ws.readyState !== WebSocket.OPEN) {
        ws.close(1008, 'Unauthorized');
        return;
      }
      const bookingIds = new Set(
        (parsed.searchParams.get('bookingIds') || '').split(',').filter(Boolean).slice(0, 50),
      );
      const sub: ClientSubscription = {
        ws,
        token,
        role,
        userId: actor.uid,
        providerId: actor.providerId || null,
        bookingIds,
        delivery: Promise.resolve(),pendingEvents:0,messageWindow:Date.now(),messages:0,
        lastPongAt: Date.now(),
      };
      this.connections.set(ws, sub);

      ws.on('pong', () => {
        const cur = this.connections.get(ws);
        if (cur) cur.lastPongAt = Date.now();
      });

      ws.on('message', (raw) => {
        const session=this.connections.get(ws);
        if(!session)return;
        if(Date.now()-session.messageWindow>10000){session.messageWindow=Date.now();session.messages=0;}
        if(++session.messages>100){ws.close(1008,'Message rate exceeded');return;}
        const cur = this.connections.get(ws);
        if (cur) cur.lastPongAt = Date.now();
        const text = raw.toString();
        if (text === 'ping') {
          try {
            ws.send('pong');
          } catch {
            // ignore
          }
          return;
        }
        if (text === 'pong') return;
        let data: any = null;
        try {
          data = JSON.parse(text);
        } catch {
          return;
        }
        if (data && typeof data === 'object') {
          const msgType = String(data.type || '')
            .trim()
            .toLowerCase();
          if (msgType === 'ping') {
            try {
              ws.send(JSON.stringify({ type: 'pong', ts: new Date().toISOString() }));
            } catch {
              // ignore
            }
          } else {
            this.updateSubscription(ws, data);
          }
        }
      });

      ws.on('close', () => {
        this.connections.delete(ws);
      });

      ws.on('error', () => {
        this.connections.delete(ws);
      });

      try {
        ws.send(
          JSON.stringify({
            type: 'connected',
            role: sub.role,
            userId: sub.userId,
            providerId: sub.providerId,
            bookingIds: Array.from(sub.bookingIds).sort(),
            timestamp: new Date().toISOString(),
          }),
        );
      } catch {
        this.connections.delete(ws);
      }
    });
  }

  private updateSubscription(ws: WebSocket, payload: Record<string, any>): void {
    const sub = this.connections.get(ws);
    if (!sub) return;
    const msgType = String(payload.type || '')
      .trim()
      .toLowerCase();
    if (msgType === 'pong') {
      sub.lastPongAt = Date.now();
      return;
    }
    if (msgType === 'subscribe') {
      if (Array.isArray(payload.bookingIds)) {
        for (const bid of payload.bookingIds) {
          const s = String(bid || '').trim();
          if (s && sub.bookingIds.size < 50) sub.bookingIds.add(s);
        }
      }
      if (payload.bookingId) {
        const s = String(payload.bookingId).trim();
        if (s && sub.bookingIds.size < 50) sub.bookingIds.add(s);
      }
    } else if (msgType === 'unsubscribe') {
      if (Array.isArray(payload.bookingIds)) {
        for (const bid of payload.bookingIds) {
          sub.bookingIds.delete(String(bid || '').trim());
        }
      }
    }
  }

  private async deliver(sub: ClientSubscription, event: Record<string, any>) {
    const id = String(event.bookingId || event.booking?.id || '');
    if (!id) return;
    const offer = event.type === 'dispatch_offer';
    if (
      sub.role === 'provider' &&
      offer &&
      (event.targetProviderId || event.providerId) !== sub.providerId
    )
      return;
    if (!(await allowed(sub.token, sub.role, id, offer))) return;
    if (sub.ws.readyState !== WebSocket.OPEN) return;
    const payload = this.sanitizeForSubscription(sub, event);
    if (sub.role === 'provider') {
      if (offer) delete payload.booking;
      for (const target of [payload, payload.booking])
        if (target) {
          for (const key of Object.keys(target)) if (/otp/i.test(key)) delete target[key];
        }
    }
    sub.ws.send(JSON.stringify(sub.role==='patient'?payload:withoutVisitCodes(payload)));
  }

  private sanitizeForSubscription(
    sub: ClientSubscription,
    event: Record<string, any>,
  ): Record<string, any> {
    const payload = structuredClone(event);
    if (sub.role !== 'patient') return payload;

    const evType = String(payload.type || '');
    const mode = String(payload.assignmentMode || 'AUTO').toUpperCase();
    if (
      ['dispatch_offer', 'dispatch_rerouted', 'dispatch_expired'].includes(evType) &&
      mode !== 'MANUAL'
    ) {
      delete payload.providerId;
      delete payload.targetProviderId;
      delete payload.providerName;
      delete payload.providerPhone;
      delete payload.selectedProviderId;
      if (payload.booking && typeof payload.booking === 'object') {
        const st = String(payload.booking.status || '').toLowerCase();
        if (
          [
            'requested',
            'searching',
            'assigning',
            'awaiting_provider_approval',
            'reassigning',
            'provider_cancelled',
            'no_provider_available',
            'pending',
          ].includes(st)
        ) {
          payload.booking.providerId = null;
          payload.booking.providerName = null;
          payload.booking.providerPhone = null;
        }
      }
    }
    return payload;
  }

  broadcastEvent(event: Record<string, any>): void {
    const enriched = { ...event, timestamp: event.timestamp || new Date().toISOString() };
    for (const sub of this.connections.values()) {
      if(sub.pendingEvents>=100||sub.ws.bufferedAmount>1024*1024){sub.ws.close(1013,'Consumer too slow');continue;}
      sub.pendingEvents++;
      sub.delivery = sub.delivery
        .then(() => this.deliver(sub, enriched))
        .catch(() => sub.ws.close(1011, 'Stream unavailable')).finally(()=>{sub.pendingEvents--});
    }
  }

  private sweepAndPingOnce(timeoutMs = 55_000): void {
    const now = Date.now();
    const dead: WebSocket[] = [];
    for (const [ws, sub] of this.connections.entries()) {
      if (now - sub.lastPongAt > timeoutMs || ws.readyState !== WebSocket.OPEN) {
        dead.push(ws);
        continue;
      }
      try {
        ws.send(JSON.stringify({ type: 'ping', ts: new Date().toISOString() }));
      } catch {
        dead.push(ws);
      }
    }
    for (const ws of dead) {
      this.connections.delete(ws);
      try {
        ws.close(1001, 'Heartbeat timeout');
      } catch {
        // ignore
      }
    }
  }
}

export const realtimeManager = new ConnectionManager();

export function emitRealtimeEvent(eventType: string, fields: Record<string, any> = {}): void {
  const payload: Record<string, any> = { type: eventType };
  for (const [k, v] of Object.entries(fields)) {
    if (v !== undefined && v !== null) {
      payload[k] = v;
    }
  }
  realtimeManager.broadcastEvent(payload);
}
