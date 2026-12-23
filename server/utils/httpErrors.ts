import { isMysqlDisconnectError } from '../db.ts';
import type { Response } from 'express';
import { NO_STORE_HEADERS } from '../config.ts';

function setNoStore(res: Response): void {
  for (const [k, v] of Object.entries(NO_STORE_HEADERS)) {
    res.setHeader(k, v);
  }
}

export function sendDbUnavailable(res: Response, err: unknown, contextLabel?: string) {
  setNoStore(res);
  const code = (err as { code?: string })?.code;
  const status =
    code === 'ER_DUP_ENTRY'
      ? 409
      : isMysqlDisconnectError(err) || code === 'ER_CON_COUNT_ERROR'
        ? 503
        : 500;
  const error =
    status === 409 ? 'Record conflict' : status === 503 ? 'Database unavailable' : 'Request failed';
  const requestId = res.getHeader('X-Request-ID');
  console.error({ requestId, status, contextLabel });
  return res.status(status).json({ success: false, error, requestId, code:status===503?'DATABASE_UNAVAILABLE':status===409?'CONFLICT':'REQUEST_FAILED' });
}
