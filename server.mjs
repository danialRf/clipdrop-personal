import http from 'node:http'
import https from 'node:https'
import fs from 'node:fs'
import os from 'node:os'
import {randomBytes,createHmac} from 'node:crypto'
import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
process.env.PATH='/usr/local/bin:/opt/homebrew/bin:'+process.env.PATH
const key=()=>randomBytes(24).toString('hex')
const secret=process.env.ACCESS_KEY
if(!secret||secret.length<24)throw Error('Set ACCESS_KEY to at least 24 random characters')
const sign=value=>createHmac('sha256',secret).update(value).digest('hex')
const jobs=new Map(), queue=[]
const tmp=fs.mkdtempSync(os.tmpdir()+'/clipdrop-'), MB=1024**2
const remove=j=>{jobs.delete(j.id);fs.rmSync(j.dir,{recursive:true,force:true})}
let active
function videoURL(s){
 const u=new URL(/^https?:\/\//i.test(s)?s:'https://'+s)
 const host=u.hostname.replace(/^(www|m|music)\./,'')
 if(u.username||u.password||u.port)throw Error()
 if(['x.com','twitter.com','mobile.twitter.com','mobile.x.com'].includes(host)){
   const broadcast=u.pathname.match(/^\/i\/broadcasts\/([A-Za-z0-9]{13})\/?$/)
   if(broadcast)return 'https://x.com/i/broadcasts/'+broadcast[1]
   const post=u.pathname.match(/^\/(?:[A-Za-z0-9_]{1,15}|i\/web)\/status(?:es)?\/(\d{1,20})(?:\/video\/([1-4]))?\/?$/)
   if(!post)throw Error()
   return 'https://x.com/i/status/'+post[1]+(post[2]?'/video/'+post[2]:'')
 }
 const [,kind,v]=u.pathname.split('/')
 const id=host==='youtu.be'?kind:host==='youtube.com'?(kind==='watch'?u.searchParams.get('v'):['shorts','embed','live'].includes(kind)?v:''):''
 if(!/^[a-zA-Z0-9_-]{11}$/.test(id||''))throw Error()
 return 'https://www.youtube.com/watch?v='+id
}
const qualities = new Set(['best','2160','1440','1080','720','480','360','240','144'])
function formatFor(job, isX) {
 if (job.ext === 'mp3') return ['-f','ba/b','-x','--audio-format','mp3','--audio-quality','192K']
 if(isX)return ['-f','b[ext=mp4][protocol=https]/bv[ext=mp4]+ba/b[ext=mp4]','--merge-output-format','mp4']
 const quality = job.quality
 const resolution = quality === 'best' ? 'res' : 'res:'+quality
 const selector = 'bv*[ext=mp4]+ba[ext=m4a]/b[ext=mp4]'
 return ['-f',selector,'-S',resolution+',proto:https,fps,vcodec:h264','--merge-output-format','mp4']
}
function run(){
 if(active||!queue.length)return
 const j=queue.shift()
 j.status='Preparing…'
 const isX=j.video.startsWith('https://x.com/')
 const format=formatFor(j,isX)
 const sourceOptions=isX?['--use-extractors','twitter,twitter:broadcast','--playlist-items','1']:['--extractor-args','youtube:player_client=default,web_safari,android_vr']
 const p=active=spawn('yt-dlp',['--ignore-config','--no-cache-dir','--js-runtimes','node','--no-playlist','--match-filter','!is_live & duration <=? 10800','--max-filesize','500M','--retries','2','--socket-timeout','20','--newline','--no-simulate','--print','before_dl:%(title)j','--print','before_dl:dimensions=%(width)sx%(height)s','--progress','--progress-template','download:%(progress._percent_str)s',...sourceOptions,...format,'-o',j.dir+'/media.%(ext)s',j.video],{detached:true,env:{PATH:process.env.PATH,HOME:tmp,LANG:"C.UTF-8"}})
 let err=''
 p.on('error',()=>{err='start failed'})
 p.stderr.on('data',d=>err=(err+d).slice(-4096))
 p.stdout.on('data',d=>{
 for(const line of String(d).trim().split('\n')){
 const dimensions=line.match(/^dimensions=(\d+)x(\d+)$/)
 if(dimensions && j.ext==='mp4') j.resolution=dimensions[1]+'×'+dimensions[2]
 if(line.startsWith('"'))try{j.title=JSON.parse(line)}catch{}
 if(/^\s*[\d.]+%$/.test(line))j.status='Preparing '+line.trim()
 }})
 let ticks=0
 const timer=setInterval(()=>{
 let size=0
 for(const f of fs.readdirSync(j.dir))size+=fs.statSync(j.dir+'/'+f,{throwIfNoEntry:false})?.size||0
 if(++ticks>900||size>1200*MB){j.error='Time or size limit exceeded.';try{process.kill(-p.pid,'SIGKILL')}catch{}}
 },1000)
 p.on('close',code=>{
 clearInterval(timer)
 const size=fs.statSync(j.file,{throwIfNoEntry:false})?.size
 if(!code&&size&&size<=500*MB&&!j.error){j.status='Ready';j.size=size}
 else {if(size>500*MB||/max.filesize|larger than|File is larger/i.test(err))j.error='Over 500 MB. Choose a lower quality.'
 j.error||=/confirm.*bot|not a bot/i.test(err)?'YouTube requires verification from this server. This download is unavailable.':/sign in|login required/i.test(err)?'This video requires sign-in.':/unavailable|private/i.test(err)?'This video is unavailable.':isX?'Could not load this X video. Check that the post contains a public video.':'Could not prepare this format. Try a shorter public video or another format.'
 fs.rmSync(j.dir,{force:true,recursive:true})}
 j.expires=Date.now()+900000
 active=null;run()
 })
}
setInterval(()=>{for(const j of jobs.values())if(Date.now()>j.expires)remove(j)},30000)
const server=http.createServer(async(req,res)=>{
 res.setHeader('Cache-Control','private, no-store')
 res.setHeader('Referrer-Policy','no-referrer')
 res.setHeader('X-Content-Type-Options','nosniff')
 res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'")
 const send=(data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data))}
 if(req.url==='/health')return send({ok:true})
 if(req.url==='/login'&&req.method==='POST'&&req.headers['content-type']==='text/plain'){
  try{
   let input=''
   for await(const data of req){input+=data;if(input.length>256)return send({},400)}
   if(input!==secret)return send({},403)
   const expires=String(Date.now()+2592000000)
   res.setHeader('Set-Cookie','__Host-clip='+expires+'.'+sign(expires)+'; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax')
   return send({ok:true})
  }catch{return send({},400)}
 }
 const [,expiry,mac]=(req.headers.cookie||'').match(/(?:^|; *)__Host-clip=([0-9]+)[.]([a-f0-9]{64})(?:;|$)/)||[]
 const authorized=Number(expiry)>Date.now()&&mac===sign(expiry)
 if(!authorized&&req.url==='/'&&req.method==='GET'){
  res.setHeader('Content-Type','text/html; charset=utf-8')
  return res.end(`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>Clipdrop</title><style>body{background:#f7f8f4;font:16px system-ui;color:#191e1c;display:grid;place-items:center;min-height:90vh}form{background:white;border:1px solid #ddd;border-radius:20px;padding:28px;width:min(320px,74vw)}input,button{box-sizing:border-box;width:100%;padding:14px;border:1px solid #ccc;border-radius:10px;font:inherit;margin-top:12px}button{background:#191e1c;color:#bef363;cursor:pointer}</style><form><h1>Clipdrop</h1><label>Personal access key<input type="password" required autocomplete="current-password"></label><button>Open downloader</button><p role="alert"></p></form><script>document.querySelector('form').onsubmit=async e=>{e.preventDefault();try{if((await fetch('/login',{method:'POST',headers:{'Content-Type':'text/plain'},body:document.querySelector('input').value.trim()})).ok)location.replace('/');else document.querySelector('p').textContent='Check your access key.'}catch{document.querySelector('p').textContent='Try again shortly.'}}</script>`)
 }
 if(!authorized)return send({error:'Please sign in again.'},401)
 const path=req.url.slice(1)
 if(path==='health')return send({service:'clipdrop'})
 if(req.method==='GET'&&!path){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(fs.readFileSync('index.html'))}
 if(req.method==='POST'&&path==='jobs'){
 try{
 if(req.headers['content-type']!=='application/json')throw Error()
 let body=''
 for await(const d of req){body+=d;if(body.length>8192)throw Error()}
 const {links,ext,quality='1080'}=JSON.parse(body)
 if(!qualities.has(quality))return send({error:'Choose a supported video quality.'},400)
 if(!Array.isArray(links)||!links.length||links.length>5||!['mp4','mp3'].includes(ext))throw Error()
 const videos=[...new Set(links.map(videoURL))]
 if(jobs.size+videos.length>8||queue.length+videos.length>6)return send({error:'Queue full. Try again after earlier downloads expire.'},429)
 const ids=videos.map(video=>{
 const id=key(),dir=tmp+'/'+id
 fs.mkdirSync(dir)
 const j={id,video,dir,ext,quality,file:dir+'/media.'+ext,title:video,status:'Queued'}
 jobs.set(id,j);queue.push(j);return id
 })
 run();return send({ids})
 }catch{return send({error:'Enter up to five YouTube video or X post links.'},400)}
 }
 const [type,id]=path.split('/'),j=jobs.get(id)
 if(req.method!=='GET'||!j||Date.now()>j.expires)return send({error:'Link expired.'},404)
 if(type==='status'){const {title,status,size,ext,resolution,error,expires}=j;return send({title,status,size,ext,resolution,error,expires})}
 if(type!=='download'||!j.size)return send({},404)
 const name=encodeURIComponent(Array.from(j.title.replace(/[\\/\x00-\x1f]/g,'_')).slice(0,100).join('')).replace(/'/g,'%27')
 res.writeHead(200,{'Content-Type':j.ext==='mp4'?'video/mp4':'audio/mpeg','Content-Disposition':"attachment; filename*=UTF-8''"+name+'.'+j.ext,'Content-Length':j.size})
 const stream=fs.createReadStream(j.file);stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res)
})
server.listen(Number(process.env.PORT||10000),'0.0.0.0')
function stop(){
 try{if(active)process.kill(-active.pid,'SIGKILL')}catch{}
 fs.rmSync(tmp,{recursive:true,force:true})
 process.exit()
}
process.on('SIGTERM',stop)
process.on('SIGINT',stop)
