// Einzelinstanz über einen lokalen TCP-Port. Stürzt der Prozess ab, gibt Windows den Port sofort frei.
import net from 'node:net';
import { DIENST } from './config.mjs';

/** Belegt den Port. Gibt `{ release }` zurück oder `null`, wenn schon eine Instanz läuft. */
export function acquireLock(port, host = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    const srv = net.createServer(sock => { sock.end(`${DIENST} pid ${process.pid}\n`); });
    srv.once('error', e => {
      if (e.code === 'EADDRINUSE') resolve(null);
      else reject(new Error(`Port ${port} nicht nutzbar (${e.code || e.message})`));
    });
    srv.listen({ port, host, exclusive: true }, () => {
      srv.unref(); // hält den Prozess nicht allein am Leben
      resolve({
        port,
        release: () => new Promise(r => srv.close(() => r())),
      });
    });
  });
}

/**
 * Fragt das Banner auf dem Port ab. Unser Dienst antwortet sofort mit „app-sync v1 pid …“.
 * Kein Banner (Zeitlimit, fremdes Programm, Verbindungsfehler) → null.
 */
export function probeBanner(port, host = '127.0.0.1', timeoutMs = 800) {
  return new Promise(resolve => {
    let data = '', done = false;
    const sock = net.connect({ port, host });
    const fin = v => { if (done) return; done = true; clearTimeout(t); sock.destroy(); resolve(v); };
    const t = setTimeout(() => fin(data || null), timeoutMs);
    sock.setEncoding('utf8');
    sock.on('data', c => { data += c; if (data.includes('\n')) fin(data); });
    sock.on('end', () => fin(data || null));
    sock.on('error', () => fin(null));
  });
}
