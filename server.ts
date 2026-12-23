import {backgroundCycle,stopBackground} from './server/services/background.ts';
import {withoutVisitCodes} from './server/services/responsePolicy.ts';
import './server/config.ts';
import {validateProductionConfig} from './server/productionConfig.ts';
import {mockMode,assertMockEnabled} from './server/services/mockGateway.ts';
validateProductionConfig();
if(mockMode())assertMockEnabled();
import {createHash,randomUUID} from 'node:crypto';
import {requireAuth,type AuthRequest} from './server/middleware/rbac.ts';
import {readDocument} from './server/services/documentStorage.ts';
import {canReadFile} from './server/services/privateFiles.ts';
import {writeAdminAuditLog,requirePermission} from './server/services/adminAuth.ts';


import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';

import {
  isAllowedOrigin,
  UPLOADS_ROOT,
  NO_STORE_HEADERS,
  PROJECT_ROOT,
} from './server/config.ts';
import { withConnection,closePool, isMysqlDisconnectError, warmUpPool } from './server/db.ts';
import { realtimeManager } from './server/realtime.ts';
import adminRouter from './server/routes/admin.ts';
import authRouter from './server/routes/auth.ts';
import bookingsRouter from './server/routes/bookings.ts';
import catalogRouter from './server/routes/catalog.ts';
import dispatchRouter from './server/routes/dispatch.ts';
import teleconsultRouter from './server/routes/teleconsult.ts';
import workspaceRouter from './server/routes/workspace.ts';
import { HttpError } from './server/services/adminAuth.ts';
import { BookingDispatchError } from './server/services/bookingService.ts';
import { NotFoundError } from './server/services/catalogService.ts';
import * as dispatchService from './server/services/dispatchService.ts';

const PORT = Number.parseInt(String(process.env.PORT || '3000'), 10) || 3000;
const IS_PROD =
  process.argv.includes('--prod') ||
  process.env.MAP2MEDIC_PROD === '1' ||
  String(process.env.NODE_ENV || '').trim().toLowerCase() === 'production';

const app = express();
app.set('trust proxy', 1);

// Reject unknown browser origins before any route can process a mutation.
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && !isAllowedOrigin(origin) && origin !== `${req.protocol}://${req.get('host')}`)
    return res.status(403).json({ error: 'Origin not allowed' });
  next();
});
app.use(cors({ origin: true, credentials: true }));

app.use((req,res,next)=>{
  const requestId=randomUUID(),started=Date.now();
  res.setHeader('X-Request-ID',requestId);
  res.once('finish',()=>{
    if(res.statusCode>=500 || process.env.REQUEST_LOGS==='1')
      console.log(JSON.stringify({event:'http',requestId,method:req.method,status:res.statusCode,
        durationMs:Date.now()-started,route:req.route?.path ?? 'unmatched'}));
  });
  next();
});
app.use(cookieParser());
app.use((req: AuthRequest, res, next) => {
  const send = res.json.bind(res);
  res.json = body => send(req.user?.role === 'patient' ? body : withoutVisitCodes(body));
  next();
});
app.post(['/api/payments/webhook','/api/v1/payments/webhook'], express.raw({type:'application/json',limit:'256kb',inflate:false}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

const uploadsRoot = UPLOADS_ROOT;
fs.mkdirSync(path.join(uploadsRoot, 'prescriptions'), { recursive: true });
app.get('/uploads/:group/:file',requireAuth(),async (req:AuthRequest,res,next)=>{
  const group=String(req.params.group), file=String(req.params.file);
  if (!['credentials','prescriptions'].includes(group)||!/^\w[\w.-]*\.(pdf|png|webp|jpe?g)$/i.test(file)) return res.sendStatus(404);
  const send=async ()=>{
    try {
      // Authorizations are audited before streaming. Do not store the file name or URL.
      await withConnection(c=>writeAdminAuditLog(c,{admin:null,actorUserId:req.user!.uid,
        actorRole:req.user!.role,action:'DOCUMENT_READ_AUTHORIZED',targetType:group,
        targetId:createHash('sha256').update(group+'/'+file).digest('hex')}));
    } catch(err) { return next(err); }
    res.set({'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"});
    try{
      const bytes=await readDocument(path.join(uploadsRoot,group,file));
      res.type(path.extname(file));
      res.once('finish',()=>{void withConnection(c=>writeAdminAuditLog(c,{admin:null,actorUserId:req.user!.uid,
        actorRole:req.user!.role,action:'DOCUMENT_READ_COMPLETED',targetType:group,
        targetId:createHash('sha256').update(group+'/'+file).digest('hex')})).catch(()=>console.warn('Document access audit deferred'));});
      res.send(bytes);
    }catch(error){return next(error)}
  };
  if(group==='credentials' && req.user?.role==='admin')
    return requirePermission('providers','verify')(req,res,e=>e?next(e):send());
  if (!await canReadFile(req.user!,group,'/uploads/'+group+'/'+file)) return res.sendStatus(404);
  send();
});
app.use('/uploads',(_req,res)=>{res.sendStatus(404)});

// Reject retired public downloads even when upgrading a host with stale static files.
app.use('/downloads', (_req,res)=>{res.sendStatus(404)});

// Mount API routes
app.use('/api/admin', adminRouter);
app.use(workspaceRouter);
app.use(authRouter);
app.use(dispatchRouter);
app.use(catalogRouter);
app.use(bookingsRouter);
app.use(teleconsultRouter);

// Unmatched /api/* routes return JSON 404 rather than HTML SPA fallback
app.use('/api', (_req, res) => {
  res.setHeader('Cache-Control', NO_STORE_HEADERS['Cache-Control']);
  res.status(404).json({ success: false, error: 'API endpoint not found' });
});

// Central error middleware
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  res.setHeader('Cache-Control', NO_STORE_HEADERS['Cache-Control']);

  if (err instanceof HttpError) {
    res.status(err.statusCode).json({
      success: false,
      detail: err.message,
      error: err.message,
    });
    return;
  }
  if (err instanceof BookingDispatchError) {
    res.status(err.statusCode).json({
      success: false,
      error: err.message,
      ...(err.detail || {}),
    });
    return;
  }
  if (err instanceof NotFoundError) {
    res.status(404).json({ success: false, error: err.message });
    return;
  }
  if (err instanceof multer.MulterError) {
    const msg =
      err.code === 'LIMIT_FILE_SIZE' ? 'File size exceeds 10 MB limit.' : err.message;
    res.status(400).json({ success: false, error: msg });
    return;
  }
  if (isMysqlDisconnectError(err)) {
    res.status(503).json({
      success: false,
      error: 'Database Connection Error / Service Unavailable',
      detail: 'Database connection unavailable',
    });
    return;
  }

  console.error('Request failed', res.getHeader('X-Request-ID'));
  res.status(500).json({
    success: false,
    error: 'Internal server error',
  });
});

const httpServer = http.createServer(app);

httpServer.on('upgrade', (request, socket, head) => {
  try {
    const rawUrl = request.url || '/';
    const pathname = rawUrl.split('?')[0];
    if (
      pathname === '/api/ws/events' ||
      pathname === '/ws/events' ||
      pathname === '/ws/bookings'
    ) {
      realtimeManager.handleUpgrade(request, socket, head);
      return;
    }
    if (IS_PROD) {
      socket.destroy();
    }
  } catch {
    socket.destroy();
  }
});

function resolveServerDir(): string {
  if (typeof __dirname !== 'undefined') {
    return __dirname;
  }
  try {
    if (import.meta.url) {
      return path.dirname(fileURLToPath(import.meta.url));
    }
  } catch {
    // ignore
  }
  return PROJECT_ROOT;
}

function resolveDistDir(): string {
  const serverDir = resolveServerDir();
  const candidates = [
    path.join(PROJECT_ROOT, 'frontend', 'dist'),
    path.join(PROJECT_ROOT, 'dist'),
    path.join(PROJECT_ROOT, 'build'),
    path.join(process.cwd(), 'frontend', 'dist'),
    path.join(process.cwd(), 'dist'),
    path.join(serverDir, '..', 'frontend', 'dist'),
    path.join(serverDir, '..', 'dist'),
    path.join(serverDir, 'frontend', 'dist'),
    path.join(serverDir, 'dist'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, 'index.html'))) {
      return c;
    }
  }

  throw new Error('Missing compiled frontend. Build the release before starting.');
}

function isAdminPath(reqPath: string): boolean {
  return (
    reqPath === '/admin' ||
    reqPath === '/admin/' ||
    reqPath.startsWith('/admin/') ||
    reqPath === '/admin.html'
  );
}

function setupProductionStaticServing(): void {
  const distDir = resolveDistDir();
  app.use(
    express.static(distDir, {
      index: false,
      setHeaders(res, filePath) {
        const lower = filePath.toLowerCase();
        if (
          lower.endsWith('sw.js') ||
          lower.endsWith('index.html') ||
          lower.endsWith('admin.html') ||
          lower.endsWith('manifest.webmanifest')
        ) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        } else if (
          filePath.includes(`${path.sep}assets${path.sep}generated${path.sep}`) ||
          filePath.includes(`${path.sep}assets${path.sep}services${path.sep}`) ||
          filePath.includes(`${path.sep}assets${path.sep}ui${path.sep}`)
        ) {
          res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
        } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    })
  );

  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }
    const reqPath = req.path || '/';
    if (reqPath.startsWith('/api') || reqPath.startsWith('/uploads')) {
      next();
      return;
    }
    const ext = path.extname(reqPath);
    if (ext && ext !== '.html') {
      res.status(404).end('Not found');
      return;
    }

    const htmlName = isAdminPath(reqPath) ? 'admin.html' : 'index.html';
    let targetFile = path.join(distDir, htmlName);
    if (!fs.existsSync(targetFile)) {
      const freshDist = resolveDistDir();
      targetFile = path.join(freshDist, htmlName);
    }
    if (!fs.existsSync(targetFile)) {
      res
        .status(503)
        .set({
          'Cache-Control': 'no-cache, no-store, must-revalidate',
          'Content-Type': 'text/html; charset=utf-8',
        })
        .send(`
          <!DOCTYPE html>
          <html lang="en">
            <head>
              <meta charset="utf-8">
              <title>Map2Medic - Build Required</title>
              <meta name="viewport" content="width=device-width, initial-scale=1">
              <style>
                body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 20px; box-sizing: border-box; }
                .card { background: #1e293b; border: 1px solid #334155; border-radius: 16px; max-width: 580px; width: 100%; padding: 32px; box-shadow: 0 25px 50px -12px rgba(0,0,0,0.5); }
                h1 { color: #14b8a6; font-size: 22px; margin-top: 0; }
                p { color: #94a3b8; font-size: 14px; line-height: 1.6; }
                .code-box { background: #090d16; border: 1px solid #334155; border-radius: 8px; padding: 12px 16px; font-family: monospace; font-size: 13px; color: #38bdf8; margin: 16px 0; word-break: break-all; }
                ol { color: #cbd5e1; font-size: 13px; line-height: 1.8; padding-left: 20px; }
                .btn { display: inline-block; background: #0d9488; color: #fff; text-decoration: none; padding: 10px 20px; border-radius: 8px; font-size: 14px; font-weight: 600; margin-top: 16px; cursor: pointer; }
                .btn:hover { background: #0f766e; }
              </style>
            </head>
            <body>
              <div class="card">
                <h1>Frontend Build Required</h1>
                <p>The Map2Medic Node.js backend and MySQL database are running, but the frontend static assets have not been compiled into <code>frontend/dist</code> yet.</p>
                <div class="code-box">npm run build</div>
                <p><strong>To resolve on Hostinger:</strong></p>
                <ol>
                  <li>Open <strong>Hostinger hPanel &rarr; Advanced &rarr; SSH / Terminal</strong>.</li>
                  <li>Run: <code>npm run build</code></li>
                  <li>Click <strong>Restart</strong> on your Node.js application in Hostinger.</li>
                </ol>
                <a class="btn" href="javascript:location.reload()">Reload Page</a>
              </div>
            </body>
          </html>
        `);
      return;
    }
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.sendFile(targetFile);
  });
}

async function setupViteDevServing(): Promise<void> {
  try {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      configFile: path.join(PROJECT_ROOT, 'frontend', 'vite.config.ts'),
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: hmrDisabled ? false : true,
        ws: hmrDisabled ? false : { server: httpServer },
        watch: hmrDisabled ? null : {},
      },
      appType: 'custom',
    });

    if (hmrDisabled) {
      app.get('/@vite/client', (_req, res) => {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.end(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style && style.parentNode) {
    style.parentNode.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    accept() {}, prune() {}, dispose() {}, decline() {}, invalidate() {},
    on() {}, off() {}, send() {}, data: {}
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`);
      });
    }

    app.use(vite.middlewares);

    app.use(async (req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      const reqPath = req.path || '/';
      if (reqPath.startsWith('/api') || reqPath.startsWith('/uploads')) {
        next();
        return;
      }
      const ext = path.extname(reqPath);
      if (ext && ext !== '.html') {
        next();
        return;
      }

      try {
        const htmlFile = isAdminPath(reqPath) ? 'admin.html' : 'index.html';
        const templatePath = path.join(PROJECT_ROOT, 'frontend', htmlFile);
        const rawHtml = await fs.promises.readFile(templatePath, 'utf-8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        res
          .status(200)
          .set({
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-cache, no-store, must-revalidate',
          })
          .end(transformed);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });
  } catch (err) {
    console.warn('Vite dev middleware unavailable, falling back to static bundle:', err);
    setupProductionStaticServing();
  }
}

let dispatchTimer: NodeJS.Timeout | null = null;

async function startServer(): Promise<void> {
  if (IS_PROD) {
    setupProductionStaticServing();
  } else {
    await setupViteDevServing();
  }

  const bindHost = process.env.M2M_LOCAL_DB === '1' || process.env.BIND_HOST === '127.0.0.1' ? '127.0.0.1' : '0.0.0.0';
  httpServer.listen(PORT, bindHost, () => {
    console.log(
      `Map2Medic full-stack server running on http://${bindHost}:${PORT} (${IS_PROD ? 'production' : 'development'})`
    );
  });

  // Non-blocking startup tasks so Hostinger health checks answer immediately
  warmUpPool(2)
    .then(async (warmed) => {
      if (warmed > 0) {
        console.log(`MySQL pool ready (${warmed} warm connections).`);
      }
    })
    .catch(() => {
      console.warn('Database warmup unavailable');
    });

  realtimeManager.startHeartbeat();
  dispatchTimer = setInterval(() => {
    void backgroundCycle();
  }, 3000);
}

async function shutdown(signal: string): Promise<void> {
  console.log(`Shutting down Map2Medic server (${signal})...`);
  if (dispatchTimer) clearInterval(dispatchTimer);
  realtimeManager.stopHeartbeat();
  httpServer.close(async () => {
    await stopBackground();
    await closePool();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 20000).unref();
}

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});
process.on('SIGINT', () => {
  void shutdown('SIGINT');
});

void startServer();
