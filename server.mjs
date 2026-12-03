import http from 'node:http';
import { readFile } from 'node:fs/promises';
const files = new Map(Object.entries({
  'index.html':'text/html', 'app.js':'text/javascript', 'model.js':'text/javascript', 'storage.js':'text/javascript',
  'cloud.js':'text/javascript','cloud-config.js':'text/javascript','sync-model.js':'text/javascript',
  'style.css':'text/css','sw.js':'text/javascript','manifest.webmanifest':'application/manifest+json','icon.svg':'image/svg+xml',
  'icon-192.png':'image/png','icon-512.png':'image/png'
}));
const port = Number(process.env.QUESTFLOW_PORT || 4177);
http.createServer(async (req,res) => {
  const name = req.url.split('?')[0].slice(1) || 'index.html';
  if(!files.has(name)) { res.writeHead(404).end(); return; }
  try {
    const body=await readFile(new URL(name,import.meta.url));
    res.writeHead(200,{'Content-Type':files.get(name)+(name.endsWith('.png')?'':'; charset=utf-8')}).end(body);
  } catch { res.writeHead(500).end(); }
}).listen(port,'127.0.0.1',()=>console.log('QuestFlow preview http://127.0.0.1:'+port));
