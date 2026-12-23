import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { createHandler } from './core.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const publicDir = path.join(rootDir, 'public');
const dataDir = process.env.DATA_DIR || path.join(rootDir, 'data');
const dataFile = path.join(dataDir, 'profils.json');

function createPostgresStore(connectionString) {
  const needsSsl =
    !/localhost|127\.0\.0\.1/i.test(connectionString) &&
    !/sslmode=disable/i.test(connectionString);

  const pool = new pg.Pool({
    connectionString,
    ssl: needsSsl ? { rejectUnauthorized: false } : false
  });

  let initPromise = null;
  function ensureTable() {
    if (!initPromise) {
      initPromise = pool
        .query(`
          CREATE TABLE IF NOT EXISTS top_profils_kv (
            key TEXT PRIMARY KEY,
            data JSONB NOT NULL,
            etag TEXT NOT NULL,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          )
        `)
        .catch(err => {
          initPromise = null;
          throw err;
        });
    }
    return initPromise;
  }

  return {
    async getWithMetadata(key) {
      await ensureTable();
      const res = await pool.query(
        'SELECT data, etag FROM top_profils_kv WHERE key = $1',
        [key]
      );
      if (!res.rows.length) return null;
      return { data: res.rows[0].data, etag: res.rows[0].etag };
    },
    async setJSON(key, data, options = {}) {
      await ensureTable();
      const serialized = JSON.stringify(data);
      const nextEtag = createHash('sha256').update(serialized).digest('hex');

      if (options.onlyIfNew) {
        const res = await pool.query(
          `INSERT INTO top_profils_kv (key, data, etag, updated_at)
           VALUES ($1, $2::jsonb, $3, NOW())
           ON CONFLICT (key) DO NOTHING
           RETURNING etag`,
          [key, serialized, nextEtag]
        );
        if (!res.rows.length) return { modified: false };
        return { modified: true, etag: res.rows[0].etag };
      }

      if (options.onlyIfMatch) {
        const res = await pool.query(
          `UPDATE top_profils_kv
           SET data = $2::jsonb, etag = $3, updated_at = NOW()
           WHERE key = $1 AND etag = $4
           RETURNING etag`,
          [key, serialized, nextEtag, options.onlyIfMatch]
        );
        if (!res.rows.length) return { modified: false };
        return { modified: true, etag: res.rows[0].etag };
      }

      const res = await pool.query(
        `INSERT INTO top_profils_kv (key, data, etag, updated_at)
         VALUES ($1, $2::jsonb, $3, NOW())
         ON CONFLICT (key) DO UPDATE
         SET data = EXCLUDED.data, etag = EXCLUDED.etag, updated_at = NOW()
         RETURNING etag`,
        [key, serialized, nextEtag]
      );
      return { modified: true, etag: res.rows[0].etag };
    }
  };
}

function createFileStore(filePath) {
  let writeLock = Promise.resolve();

  async function readCurrent() {
    try {
      const raw = await fs.readFile(filePath, 'utf8');
      const etag = createHash('sha256').update(raw).digest('hex');
      return { data: JSON.parse(raw), etag };
    } catch (err) {
      if (err.code === 'ENOENT') return null;
      throw err;
    }
  }

  return {
    async getWithMetadata() {
      return readCurrent();
    },
    async setJSON(_key, data, options = {}) {
      const run = async () => {
        const current = await readCurrent();
        if (options.onlyIfNew && current) return { modified: false };
        if (options.onlyIfMatch && current?.etag !== options.onlyIfMatch) {
          return { modified: false };
        }
        await fs.mkdir(path.dirname(filePath), { recursive: true });
        const serialized = JSON.stringify(data, null, 2);
        const tmpFile = `${filePath}.${process.pid}.tmp`;
        await fs.writeFile(tmpFile, serialized, 'utf8');
        await fs.rename(tmpFile, filePath);
        const etag = createHash('sha256').update(serialized).digest('hex');
        return { modified: true, etag };
      };
      const task = writeLock.then(run, run);
      writeLock = task.catch(() => {});
      return task;
    }
  };
}

const usePostgres = Boolean(process.env.DATABASE_URL);
const hasDisk = Boolean(process.env.DATA_DIR);
const storagePersistent = usePostgres || hasDisk;
const storageLabel = usePostgres
  ? 'PostgreSQL externe (permanent)'
  : hasDisk
    ? `Disque persistant (${process.env.DATA_DIR})`
    : 'Fichier local temporaire';

const store = usePostgres
  ? createPostgresStore(process.env.DATABASE_URL)
  : createFileStore(dataFile);

const runtimeEnv = {
  ...process.env,
  _STORAGE_PERSISTENT: storagePersistent ? '1' : '',
  _STORAGE_LABEL: storageLabel
};

const appHandler = createHandler(store, runtimeEnv);

const mimeTypes = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8'
};

function buildPublicUrl(req) {
  const proto = req.headers['x-forwarded-proto'] || 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000';
  return `${proto}://${host}${req.url || '/'}`;
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 9_000_000) throw Object.assign(new Error('Too large'), { code: 'TOO_LARGE' });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const server = http.createServer(async (req, res) => {
  try {
    const fullUrl = buildPublicUrl(req);
    const parsedUrl = new URL(fullUrl);

    if (parsedUrl.pathname.startsWith('/api/')) {
      const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
      const body = hasBody ? await readBody(req) : undefined;
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : String(v));
      }

      const webReq = new Request(fullUrl, {
        method: req.method,
        headers,
        body
      });

      const webRes = await appHandler(webReq);
      res.statusCode = webRes.status;
      webRes.headers.forEach((value, key) => {
        if (key.toLowerCase() === 'set-cookie') {
          const existing = res.getHeader('Set-Cookie');
          const next = existing ? [...(Array.isArray(existing) ? existing : [existing]), value] : [value];
          res.setHeader('Set-Cookie', next);
        } else {
          res.setHeader(key, value);
        }
      });
      const arrBuf = await webRes.arrayBuffer();
      res.end(Buffer.from(arrBuf));
      return;
    }

    const relPath = parsedUrl.pathname === '/' ? '/index.html' : parsedUrl.pathname;
    const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
    const filePath = path.join(publicDir, safePath);

    if (!filePath.startsWith(publicDir)) {
      res.statusCode = 403;
      res.end('Forbidden');
      return;
    }

    const content = await fs.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    res.setHeader('Content-Type', mimeTypes[ext] || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' https://cdn.jsdelivr.net; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
    );
    res.end(content);
  } catch (err) {
    if (err.code === 'TOO_LARGE') {
      res.statusCode = 413;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Fichier trop volumineux.' }));
      return;
    }
    if (err.code === 'ENOENT') {
      res.statusCode = 404;
      res.end('Not Found');
      return;
    }
    res.statusCode = 500;
    res.end('Internal Server Error');
  }
});

const port = Number(process.env.PORT || 3000);
server.listen(port, '0.0.0.0', () => {
  console.log(`Serveur Top Profils démarré sur le port ${port} (stockage : ${storageLabel})`);
});
