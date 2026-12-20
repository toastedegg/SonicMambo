import { existsSync, createReadStream } from 'node:fs';

import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// The private track never enters Vite's module graph or public assets. Only a
// same-origin fetch on the loopback interface can request the configured M4A.
function privateRecording(path?: string): Plugin {
  const serve: Connect.NextHandleFunction = (req, res) => {
    const host = req.headers.host ?? '';
    const ip = req.socket.remoteAddress;
    const allowed = /^((127\.0\.0\.1|localhost)|\[::1\])(:\d+)?$/.test(host)
      && (ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1')
      && req.headers['sec-fetch-site'] === 'same-origin'
      && req.headers['x-sonic-local'] === '1'
      && (req.method === 'GET' || req.method === 'HEAD');
    res.setHeader('Cache-Control','private, no-store');
    res.setHeader('Cross-Origin-Resource-Policy','same-origin');
    if (!allowed || !path?.toLowerCase().endsWith('.m4a') || !existsSync(path)) {
      res.writeHead(204).end();
      return;
    }
    res.setHeader('Content-Type','audio/mp4');
    if(req.method==='HEAD') {res.end();return;}
    const file=createReadStream(path);
    file.on('error',()=>{res.destroy();});
    res.on('close',()=>file.destroy());
    file.pipe(res);
  };
  const mount = (server: {middlewares: Connect.Server}) => {
    server.middlewares.use('/__sonicmambo/local-track',serve);
  };
  return {name:'private-recording',configureServer:mount,configurePreviewServer:mount};
}

export default defineConfig(({mode})=>({
  plugins: [react(), privateRecording(loadEnv(mode,process.cwd(),'SONIC_LOCAL_').SONIC_LOCAL_RECORDING)],
}));
