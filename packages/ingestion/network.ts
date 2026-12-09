import http from 'node:http';
import net from 'node:net';
import {lookup} from 'node:dns/promises';
import ipaddr from 'ipaddr.js';
import type {CrawlConfig} from '../../schemas/ingestion.schema';

export function normalizeUrl(input:string):URL{
 const u=new URL(input);
 if(!['http:','https:'].includes(u.protocol)||u.username||u.password)throw Error('Only HTTP(S) URLs without credentials are supported');
 u.hash='';return u;
}
export function hostKey(u:URL){return u.hostname.toLowerCase().replace(/^www\./,'').replace(/\.$/,'');}
export function sameSite(a:URL,b:URL){return hostKey(a)===hostKey(b);}
export function publicAddress(value:string):boolean{
 try{
 const p=ipaddr.process(value);
 if(p.range()!=='unicast')return false;
 if(p.kind()==='ipv6'&&!(p as ipaddr.IPv6).match(ipaddr.parse('2000::') as ipaddr.IPv6,3))return false;
 return true;
 }catch{return false;}
}
const stripBrackets=(v:string)=>v.replace(/^\[|\]$/g,'');
export async function target(u:URL,testOrigin?:string){
 const host=stripBrackets(u.hostname);
 const port=Number(u.port||(u.protocol==='https:'?443:80));
 // Only the integration-test harness supplies a trusted loopback origin; CLI never passes it.
 if(testOrigin&&u.origin===testOrigin&&host==='127.0.0.1')return {address:host,port};
 if(port!==80&&port!==443)throw Error('Destination port blocked');
 if(host==='localhost'||host.endsWith('.localhost')||host.endsWith('.local')||host.endsWith('.internal'))throw Error('Local destination blocked');
 const answers=net.isIP(host)?[{address:host}]:await lookup(host,{all:true,verbatim:true});
 if(!answers.length||answers.some(x=>!publicAddress(x.address)))throw Error('Non-public destination blocked');
 return {address:answers.find(x=>net.isIP(x.address)===4)?.address||answers[0].address,port};
}
// Pin each TCP connection to the resolved, validated address. HTTPS stays end-to-end TLS.
export async function startProxy(cfg:CrawlConfig,testOrigin?:string){
 const sockets=new Set<net.Socket>();
 const track=(s:net.Socket)=>{sockets.add(s);s.once('close',()=>sockets.delete(s));s.on('error',()=>{});};
 let requests=0;
 const budget=()=>{if(++requests>cfg.maxRequests)throw Error('Request budget exceeded');};
 const server=http.createServer(async(req,res)=>{
 try{budget();if(!['GET','HEAD'].includes(req.method||''))throw Error('Method blocked');
 const u=normalizeUrl(req.url||'');const dst=await target(u,testOrigin);
 if(u.protocol!=='http:')throw Error('HTTP proxy expected absolute HTTP URL');
 const headers:http.OutgoingHttpHeaders={...req.headers,host:u.host};delete headers['proxy-authorization'];delete headers['proxy-connection'];
 const out=http.request({hostname:dst.address,port:dst.port,path:u.pathname+u.search,method:req.method,headers,timeout:cfg.proxyTimeoutMs},r=>{
 let bytes=0;res.writeHead(r.statusCode||502,r.headers);
 r.on('data',chunk=>{bytes+=chunk.length;if(bytes>cfg.maxRequestBytes){r.destroy();res.destroy();}});r.pipe(res);
 });
 out.on('socket',track);out.on('timeout',()=>out.destroy());out.on('error',()=>{if(!res.headersSent)res.writeHead(502);res.end();});req.on('aborted',()=>out.destroy());out.end();
 }catch{if(!res.headersSent)res.writeHead(403,{'Content-Type':'text/plain'});res.end('Blocked destination');}
 });
 server.on('connection',track);
 server.on('connect',async(req,client,head)=>{
 const socket=client as net.Socket;try{budget();const u=normalizeUrl('https://'+req.url);if(u.pathname!=='/'||u.search)throw Error('Invalid CONNECT');
 const dst=await target(u,testOrigin);const upstream=net.connect(dst.port,dst.address);track(upstream);
 upstream.setTimeout(cfg.proxyTimeoutMs,()=>upstream.destroy());socket.setTimeout(cfg.proxyTimeoutMs,()=>socket.destroy());
 upstream.once('connect',()=>{socket.write('HTTP/1.1 200 Connection Established\r\n\r\n');if(head.length)upstream.write(head);upstream.pipe(socket);socket.pipe(upstream);});
 upstream.on('error',()=>socket.destroy());socket.on('error',()=>upstream.destroy());socket.on('close',()=>upstream.destroy());upstream.on('close',()=>socket.destroy());
 }catch{socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');}
 });
 await new Promise<void>((ok,bad)=>{server.once('error',bad);server.listen(0,'127.0.0.1',ok);});
 const addr=server.address();if(!addr||typeof addr==='string')throw Error('Proxy failed');
 return {url:'http://127.0.0.1:'+addr.port,close:async()=>{for(const s of sockets)s.destroy();await new Promise<void>(r=>server.close(()=>r()));}};
}
