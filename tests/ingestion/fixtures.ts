import http from 'node:http';import sharp from 'sharp';
export async function fixture(kind:'medical'|'restaurant'|'tech'){
 const labels={medical:'Nha khoa demo',restaurant:'Nhà hàng demo',tech:'Công nghệ demo'};const colors={medical:'#127A6B',restaurant:'#834721',tech:'#2744AA'};
 const png=await sharp({create:{width:24,height:24,channels:3,background:colors[kind]}}).png().toBuffer();
 const requests:string[]=[];
 const server=http.createServer((req,res)=>{const path=new URL(req.url||'/','http://localhost').pathname;requests.push(path);if(path==='/blocked'){res.writeHead(403).end('Denied');return;}if(path==='/logo.png'){res.writeHead(200,{'Content-Type':'image/png'}).end(png);return;}
 const main='<section style="background:'+colors[kind]+';min-height:300px;color:white"><h1>'+labels[kind]+'</h1><p>Nội dung thực tế</p><img src="/logo.png" alt="Ảnh"><a href="/services">Dịch vụ</a></section><section style="min-height:250px;background:#fff"><h2>Giới thiệu</h2><p>Thông tin</p></section>';
 const body=kind==='tech'?'<main id="app"></main><script>setTimeout(()=>{document.querySelector("#app").innerHTML='+JSON.stringify(main)+'},350)</script>':'<main>'+main+'</main>';
 res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end('<!doctype html><html><head><meta charset="utf-8"><title>'+labels[kind]+'</title><style>body{margin:0;font-family:Arial,sans-serif}header,footer{padding:20px;background:#eee}section{padding:20px;box-sizing:border-box}nav a{margin-right:10px}</style></head><body><header><img src="/logo.png" alt="logo" width="20" height="20"><nav><a href="/">Home</a><a href="/services">Dịch vụ</a><a href="/login">Login</a><a href="https://example.org/">External</a></nav></header>'+body+'<footer><a href="/contact">Liên hệ</a></footer></body></html>');});
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const addr=server.address();if(!addr||typeof addr==='string')throw Error('fixture failed');return {origin:'http://127.0.0.1:'+addr.port,requests,color:colors[kind],close:()=>new Promise<void>(r=>server.close(()=>r()))};
}
