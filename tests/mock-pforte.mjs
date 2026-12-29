/**
 * Ersatz-Pforte für Tests: stellt echte, signierte Zugänge aus wie login.040labs.de, nur ohne Passkey und Datenbank.
 * In den Testordner des Projekts kopieren und mit einchecken. Braucht dort `jose` als Entwicklungspaket.
 *
 *   MOCK_PFORTE_APP=http://localhost:5174 MOCK_PFORTE_SLUG=<kuerzel> node mock-pforte.mjs
 *   App dazu starten mit PFORTE_URL=http://localhost:3998 und ohne PFORTE_TEST_USER.
 *
 * GET /login?return=…   anmelden ohne Passkey und zurück
 * GET /mode?access=0    nicht freigeschaltet          GET /mode?role=admin|user   Rolle
 * GET /mode?down=1      /api/token antwortet mit 503  GET /mode                   alles zurück auf Anfang
 *
 * Zugang abgelaufen: Cookie `040labs_token` löschen. Sitzung zu Ende: zusätzlich `mock_session` löschen.
 * App und Ersatz-Pforte beide über `localhost` ansprechen, nicht über 127.0.0.1.
 */
import { createServer } from 'node:http';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';

const PORT = Number(process.env.MOCK_PFORTE_PORT || 3998);
const APP = process.env.MOCK_PFORTE_APP;
const SLUG = process.env.MOCK_PFORTE_SLUG;
if (!APP || !SLUG) throw new Error('MOCK_PFORTE_APP und MOCK_PFORTE_SLUG setzen');

const ISSUER = `http://localhost:${PORT}`;
const { publicKey, privateKey } = await generateKeyPair('ES256');
const jwks = { keys: [{ ...(await exportJWK(publicKey)), kid: 'test', alg: 'ES256', use: 'sig' }] };
const START = { access: true, role: 'admin', down: false };
let mode = { ...START };

const cookie = (name, value, maxAge) => `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax`;
const token = () =>
  new SignJWT({ name: 'Test', apps: mode.access ? { [SLUG]: mode.role } : {} })
    .setProtectedHeader({ alg: 'ES256', kid: 'test' })
    .setIssuer(ISSUER)
    .setAudience('040labs')
    .setSubject('test-1')
    .setIssuedAt()
    .setExpirationTime('1h')
    .sign(privateKey);

createServer(async (req, res) => {
  const url = new URL(req.url, ISSUER);
  const hasSession = /(?:^|; )mock_session=1/.test(req.headers.cookie ?? '');
  if (req.headers.origin === APP) {
    res.setHeader('Access-Control-Allow-Origin', APP);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
  }
  const end = (status, headers = {}, body = '') => res.writeHead(status, headers).end(body);

  switch (`${req.method} ${url.pathname}`) {
    case 'GET /mode':
      mode = {
        access: url.searchParams.get('access') !== '0',
        role: url.searchParams.get('role') === 'user' ? 'user' : START.role,
        down: url.searchParams.get('down') === '1',
      };
      return end(200);
    case 'GET /.well-known/jwks.json':
      return end(200, { 'content-type': 'application/json' }, JSON.stringify(jwks));
    case 'POST /api/token':
      // Wie die echte Pforte: nur eingetragene Apps.
      if (req.headers.origin !== APP) return end(403);
      if (mode.down) return end(503);
      if (!hasSession) return end(401);
      return end(204, { 'set-cookie': cookie('040labs_token', await token(), 3600) });
    case 'POST /api/logout':
      if (req.headers.origin !== APP) return end(403);
      return end(204, { 'set-cookie': [cookie('040labs_token', '', 0), cookie('mock_session', '', 0)] });
    case 'GET /': {
      const to = encodeURIComponent(url.searchParams.get('return') ?? '');
      return end(200, { 'content-type': 'text/html; charset=utf-8' }, `<h1>Pforte</h1><a href="/login?return=${to}">Anmelden</a>`);
    }
    case 'GET /login':
      return end(302, {
        location: url.searchParams.get('return') || '/',
        'set-cookie': [cookie('040labs_token', await token(), 3600), cookie('mock_session', '1', 3600)],
      });
    default:
      return end(404);
  }
}).listen(PORT, () => console.log(`Ersatz-Pforte auf Port ${PORT}`));
