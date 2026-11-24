// Renders the episodes to MP4: narration with macOS `say`, each frame drawn by the page at time t (window.seek) and
// captured by headless Chromium, then joined with the narration by ffmpeg. Deterministic: picture and voice stay in step.
//   node media/render.mjs [ep1 ep2 …] [--fps 25] [--preview]
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, writeFileSync, existsSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
import { episodes } from "./episodes.mjs";

const require = createRequire(join(process.env.HOME, "Documents/GitHub/tool-harness/agent/package.json"));
const { chromium } = require("playwright-core");
const OUT = new URL("./out/", import.meta.url).pathname;
const args = process.argv.slice(2);
const FPS = Number(args[args.indexOf("--fps") + 1]) || 25;
const PREVIEW = args.includes("--preview");
const pick = args.filter((a) => /^ep\d$/.test(a));
const VOICE = process.env.VOICE ?? "Rishi", RATE = process.env.RATE ?? "168";
const LEAD = 0.6, TAIL = 0.9;

const dur = (f) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString().trim());

function page(ep, scenes, total) {
  const S = scenes.map((s) => ({ start: s.start, dur: s.dur, kind: s.kind ?? "", data: s.data ?? null }));
  return `<!doctype html><html><head><meta charset="utf-8">
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Space+Grotesk:wght@500;600;700&display=block" rel="stylesheet">
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css">
<script src="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js"></script>
<style>
:root{--bg:#fbf7f1;--surface:#fff;--fg:#2a1d14;--muted:#7a6656;--line:#eadfd3;--cocoa:#6a3d25;--cocoa-soft:#f3e7dc;--leaf:#2d6a3e;--leaf-soft:#e3efe5;--warn:#9a5b00;--warn-soft:#fbefd9;--err:#b42318;--c0:#c2410c;--c1:#2d6a3e}
*{box-sizing:border-box}html,body{margin:0;background:var(--bg);color:var(--fg);font:20px/1.45 Inter,system-ui,sans-serif;overflow:hidden}
#stage{position:relative;width:1280px;height:720px;overflow:hidden;background:radial-gradient(1200px 600px at 100% 0%,#f6e9da 0,transparent 60%),var(--bg)}
.scene{position:absolute;inset:0;padding:56px 72px 64px;visibility:hidden}
.top{position:absolute;left:72px;right:72px;top:20px;display:flex;justify-content:space-between;font:600 13px Inter;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);z-index:5}
.top b{color:var(--cocoa)}
.prog{position:absolute;left:0;bottom:0;height:5px;background:var(--cocoa);z-index:5}
.eyebrow{font:600 14px Inter;letter-spacing:.1em;text-transform:uppercase;color:var(--leaf);margin:14px 0 8px}
.tag{display:inline-block;margin-left:10px;padding:2px 10px;border-radius:99px;background:var(--warn-soft);color:var(--warn);letter-spacing:.04em;text-transform:none;font-weight:600}
h1,h2{font-family:"Space Grotesk",sans-serif;margin:0;letter-spacing:-.01em}
h2{font-size:44px;line-height:1.1;margin-bottom:26px}
.titlecard{height:100%;display:flex;flex-direction:column;justify-content:center}
.brandmark{font:700 22px "Space Grotesk";color:var(--cocoa);letter-spacing:.02em}
.epno{margin-top:26px;font:600 16px Inter;letter-spacing:.12em;text-transform:uppercase;color:var(--leaf)}
.titlecard h1{font-size:76px;line-height:1.02;margin:10px 0 18px;max-width:1000px}
.sub{font-size:26px;color:var(--muted);max-width:900px;margin:0}
blockquote{margin:0 0 26px;font:500 30px/1.4 "Space Grotesk";color:var(--cocoa);border-left:5px solid var(--cocoa);padding-left:26px;max-width:1040px}
.chips{display:flex;flex-wrap:wrap;gap:12px}.chip{background:var(--leaf-soft);color:var(--leaf);padding:9px 18px;border-radius:99px;font-weight:600;font-size:18px}
.bul{margin:0;padding:0;list-style:none;display:grid;gap:16px;max-width:1100px}.bul li{padding:14px 20px 14px 52px;background:var(--surface);border:1px solid var(--line);border-radius:14px;position:relative;font-size:23px}
.bul li:before{content:"";position:absolute;left:22px;top:24px;width:12px;height:12px;border-radius:50%;background:var(--cocoa)}
.grid6{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}.grid3{display:grid;grid-template-columns:repeat(3,1fr);gap:20px}
.card{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:18px 20px;position:relative}
.card b{display:block;font:600 22px/1.25 "Space Grotesk";margin:4px 0 6px}.card .sku{font:600 12px Inter;color:var(--muted);letter-spacing:.08em}
.card .meta{color:var(--muted);font-size:16px}.card .price{position:absolute;right:18px;top:16px;font:700 22px "Space Grotesk";color:var(--cocoa)}
.card.big{padding:26px}.card.big b{font-size:26px;margin-bottom:16px;padding-right:70px}.millets{display:flex;gap:8px;flex-wrap:wrap}.millets span{background:var(--cocoa-soft);color:var(--cocoa);padding:5px 12px;border-radius:99px;font-weight:600;font-size:16px}
.foot{position:absolute;left:72px;bottom:40px;color:var(--muted);font-size:18px;margin:0}
.bars{display:grid;gap:14px;max-width:1100px}.bar{display:grid;grid-template-columns:330px 1fr 90px;gap:16px;align-items:center;font-size:20px}
.bt{height:26px;background:var(--cocoa-soft);border-radius:8px;overflow:hidden}.bt i{display:block;height:100%;background:linear-gradient(90deg,#8a4b2a,var(--cocoa));border-radius:8px;width:0}.bv{font:600 20px "Space Grotesk";color:var(--cocoa)}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:18px;margin-top:20px}.stat{background:var(--surface);border:1px solid var(--line);border-radius:18px;padding:26px 22px;min-height:210px}
.stat .n{font:700 64px/1 "Space Grotesk";color:var(--cocoa);display:inline}.stat .u.pre{margin:0 4px 0 0}.stat .u{display:inline;font:600 30px "Space Grotesk";color:var(--cocoa);margin-left:4px}.stat .l{margin-top:14px;color:var(--muted);font-size:19px}
.tbl{border-collapse:collapse;width:100%;background:var(--surface);border:1px solid var(--line);border-radius:14px;overflow:hidden;font-size:19px}
.tbl th{text-align:left;font:600 13px Inter;letter-spacing:.08em;text-transform:uppercase;color:var(--muted);background:#f7efe6;padding:12px 16px}.tbl td{padding:11px 16px;border-top:1px solid var(--line)}
.tbl.sm{font-size:17px}.tbl.sm td{padding:7px 14px}.tbl.sm th{padding:9px 14px}.tbl tr.hl td{background:var(--warn-soft)}.pend{color:var(--warn);font-weight:600}.ok{color:var(--leaf)}
.flow{display:flex;align-items:stretch;gap:10px;margin-top:40px}.step{flex:1;background:var(--surface);border:1px solid var(--line);border-top:5px solid var(--cocoa);border-radius:14px;padding:20px 16px;min-height:150px}
.step b{display:block;font:600 23px "Space Grotesk";margin-bottom:8px}.step span{color:var(--muted);font-size:17px}.arrow{align-self:center;font-size:30px;color:var(--cocoa)}
.term{background:#21170f;color:#f3e7dc;border-radius:16px;padding:26px 30px;font:18px/1.55 "SF Mono",Menlo,monospace;margin:0;min-height:330px;white-space:pre-wrap}
.ln.cmd{color:#e9b98f}.ln.cmd:before{content:"$ ";color:#8a6f5a}.ln.ok{color:#9fd6a8}.ln.err{color:#ff9b8f}
.chat{display:flex;flex-direction:column;gap:12px;max-width:1000px}.msg{max-width:700px;padding:13px 18px;border-radius:18px;font-size:21px}
.msg.user{align-self:flex-end;background:var(--cocoa);color:#fff;border-bottom-right-radius:4px}.msg.bot{background:var(--surface);border:1px solid var(--line);border-bottom-left-radius:4px}
.msg.tool{background:#21170f;color:#e9b98f;font:16px "SF Mono",Menlo,monospace;max-width:1000px}.msg.ok{background:var(--leaf-soft);color:var(--leaf);font-weight:600}
.upi{display:flex;gap:40px;align-items:center}.qr{text-align:center;color:var(--muted);font-size:17px}.qrbox{display:grid;grid-template-columns:repeat(9,22px);gap:2px;padding:14px;background:#fff;border:1px solid var(--line);border-radius:12px;margin-bottom:8px}
.qrbox i{width:22px;height:22px;background:#f1e8de}.qrbox i.on{background:var(--fg)}.parts{display:grid;grid-template-columns:1fr 1fr;gap:14px;flex:1}
.part{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:16px 18px}.part code{font:600 15px Menlo;background:var(--cocoa-soft);color:var(--cocoa);padding:2px 8px;border-radius:6px}.part b{display:block;font:600 22px "Space Grotesk";margin:8px 0 2px;word-break:break-all}.part span{color:var(--muted);font-size:16px}
.auction{display:grid;grid-template-columns:1.35fr 1fr;gap:20px}.chart{position:relative;background:var(--surface);border:1px solid var(--line);border-radius:16px;height:430px;padding:20px}
.chart svg{width:100%;height:100%}.pline{fill:none;stroke:var(--cocoa);stroke-width:4;vector-effect:non-scaling-stroke}.best{position:absolute;right:22px;top:16px;font-size:20px;color:var(--muted)}.best b{font:700 40px "Space Grotesk";color:var(--cocoa)}
.clock{position:absolute;left:22px;top:20px;font:600 18px Menlo;color:var(--leaf)}.feed{display:flex;flex-direction:column;gap:9px}
.bid{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:10px 14px;font-size:17px;display:flex;justify-content:space-between;gap:10px}.bid b{font:600 20px "Space Grotesk";color:var(--cocoa)}.bid.no{border-color:#f3c4bd;background:#fdf1ef}.bid.no b{color:var(--err);text-decoration:line-through}.bid .x{color:var(--muted);font-size:14px}.bid.win{border:2px solid var(--leaf);background:var(--leaf-soft)}
.mapwrap{display:grid;grid-template-columns:1fr 330px;gap:18px;height:470px}.map{border-radius:16px;border:1px solid var(--line);overflow:hidden;height:100%}
.legend{display:flex;flex-direction:column;gap:12px;font-size:17px}.legend i{display:inline-block;width:26px;height:6px;border-radius:3px;margin-right:10px;vertical-align:middle}.legend .c0{background:var(--c0)}.legend .c1{background:var(--c1)}
.legend .sum{margin-top:8px;font:600 22px "Space Grotesk";color:var(--cocoa)}.legend code{display:block;font:13px Menlo;color:var(--muted);margin-top:3px}
.legend.track div{font:600 22px "Space Grotesk"}.legend.track .spd,.legend.track .soc{font:700 40px "Space Grotesk";color:var(--cocoa)}.legend.track .note{font:400 16px Inter;color:var(--muted)}
.leaflet-control-attribution{font-size:11px}
.cookie{position:absolute;right:90px;top:170px;width:360px;height:360px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#d9a066,#b9733f 55%,#8f5229);box-shadow:0 30px 60px rgba(106,61,37,.25),inset -18px -22px 40px rgba(80,40,15,.35)}
.cookie i{position:absolute;width:44px;height:36px;border-radius:45% 55% 50% 40%;background:#3b2010}
.cookie i:nth-child(1){left:70px;top:90px}.cookie i:nth-child(2){left:200px;top:70px;transform:rotate(30deg)}.cookie i:nth-child(3){left:250px;top:180px}.cookie i:nth-child(4){left:130px;top:200px;transform:rotate(-20deg)}.cookie i:nth-child(5){left:90px;top:270px;width:30px;height:26px}.cookie i:nth-child(6){left:220px;top:270px;transform:rotate(60deg)}.cookie i:nth-child(7){left:160px;top:130px;width:26px;height:22px}
.titlecard{position:relative;z-index:1;max-width:760px}
</style></head><body><div id="stage">
<div class="top"><span><b>Oat &amp; Ember Bakes</b> · ${ep.title.replace(/&/g, "&amp;")}</span><span id="clock"></span></div>
${scenes.map((s, i) => `<section class="scene" id="s${i}">${s.html}</section>`).join("\n")}
<div class="prog" id="prog"></div></div>
<script>
const S=${JSON.stringify(S)},TOTAL=${total};
const clamp=x=>Math.max(0,Math.min(1,x)),ease=x=>1-Math.pow(1-x,3);
const maps={};let tilesPending=0;
function nearestIdx(path,ll){let b=0,bd=1e9;path.forEach((p,i)=>{const d=(p[0]-ll[0])**2+(p[1]-ll[1])**2;if(d<bd){bd=d;b=i}});return b}
S.forEach((s,i)=>{if(s.kind!=="map")return;const el=document.querySelector("#s"+i+" .map");
  const m=L.map(el,{zoomControl:false,fadeAnimation:false,zoomAnimation:false,markerZoomAnimation:false,inertia:false});
  const tl=L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{attribution:"© OpenStreetMap contributors",maxZoom:18});
  tilesPending++;tl.once("load",()=>tilesPending--);tl.addTo(m);
  const all=s.data.routes.flatMap(r=>r.path);m.fitBounds(L.latLngBounds(all),{paddingTopLeft:[30,30],paddingBottomRight:[170,30]});
  const cols=["#c2410c","#2d6a3e"];
  const lines=s.data.routes.map((r,k)=>({full:L.polyline(r.path,{color:cols[k],weight:4,opacity:s.data.mode==="plan"?0:0.35}).addTo(m),
    live:L.polyline([],{color:cols[k],weight:5}).addTo(m),
    stops:r.stops.map(st=>({idx:nearestIdx(r.path,st.at),mk:L.circleMarker(st.at,{radius:8,color:"#fff",weight:2,fillColor:st.kind==="pickup"?"#7c3aed":cols[k],fillOpacity:1,opacity:0}).addTo(m).bindTooltip(st.name.replace(/^(Delivery|Pickup): /,"").replace(" (sample)",""),{permanent:true,direction:"right",offset:[8,0],opacity:0})}))}));
  L.circleMarker(s.data.depot,{radius:11,color:"#fff",weight:3,fillColor:"#6a3d25",fillOpacity:1}).addTo(m).bindTooltip("Kitchen",{permanent:true,direction:"top",offset:[0,-10]});
  const fences=(s.data.fences||[]).map(f=>L.circle([f.lat,f.lng],{radius:f.radius_m*4,color:"#9a5b00",weight:2,fillColor:"#f59e0b",fillOpacity:0,opacity:0}).addTo(m));
  const van=s.data.mode==="track"?L.circleMarker(s.data.routes[0].path[0],{radius:12,color:"#fff",weight:3,fillColor:"#1d4ed8",fillOpacity:1}).addTo(m):null;
  maps[i]={m,lines,fences,van};});
function drawMap(i,s,lt){const M=maps[i];const d=s.dur;
  if(s.data.mode==="plan"){M.lines.forEach((L1,k)=>{const n=s.data.routes.length;const a=(0.1+k*0.42)*d,b=(0.45+k*0.42)*d;const p=clamp((lt-a)/(b-a));
    const path=s.data.routes[k].path;const upto=Math.floor(p*(path.length-1));L1.live.setLatLngs(path.slice(0,upto+1));
    L1.stops.forEach(st=>{const on=p>0&&st.idx<=upto;st.mk.setStyle({opacity:on?1:0,fillOpacity:on?1:0});const t=st.mk.getTooltip();if(t)t.setOpacity(on?0.92:0)})})}
  if(s.data.mode==="fences"){M.lines.forEach(L1=>{L1.live.setLatLngs([]);L1.stops.forEach(st=>{st.mk.setStyle({opacity:1,fillOpacity:1});st.mk.getTooltip().setOpacity(0)})});
    M.fences.forEach((f,k)=>{const p=clamp((lt-(0.15+k*0.2)*d)/0.6);const pulse=p>=1?0.5+0.5*Math.sin((lt-(0.15+k*0.2)*d)*3):p;f.setStyle({opacity:p,fillOpacity:0.15+0.2*pulse*p})})}
  if(s.data.mode==="track"){const path=s.data.routes[0].path;const p=clamp((lt-0.08*d)/(0.84*d));const idx=Math.min(path.length-1,Math.floor(p*(path.length-1)));
    M.van.setLatLng(path[idx]);M.lines[0].live.setLatLngs(path.slice(0,idx+1));M.lines[0].stops.forEach(st=>{st.mk.setStyle({opacity:1,fillOpacity:1});st.mk.getTooltip().setOpacity(st.idx<=idx?0.9:0.35)});
    const kmh=p>0&&p<1?Math.round(26+9*Math.sin(lt*0.9)+5*Math.sin(lt*2.3)):0;const knots=(kmh/1.852).toFixed(1);
    const el=document.querySelector("#s"+i);el.querySelector(".spd").textContent=kmh+" km/h";el.querySelector(".spd").title=knots;
    el.querySelector(".soc").textContent="battery "+Math.round(92-27*p)+"%";
    el.querySelector(".legend div").textContent="EV-01 · "+knots+" knots from Traccar"}}
function drawAuction(i,s,lt){const el=document.querySelector("#s"+i);const d=s.dur,A=s.data;const END=17.5;
  const minute=clamp((lt-0.12*d)/(0.72*d))*END;const shown=A.bids.filter(b=>b.min<=minute);
  let best=null,closes=15,pts=[];const X=m=>(m/END)*600,Y=v=>300-((v-57.5)/(62.5-57.5))*300;
  A.bids.forEach(b=>{if(b.min>minute||!b.ok)return;pts.push([X(b.min),Y(best??b.price)]);best=b.price;pts.push([X(b.min),Y(best)]);closes=b.closesAt});
  if(best!==null)pts.push([X(minute),Y(best)]);
  el.querySelector(".pline").setAttribute("points",pts.map(p=>p.join(",")).join(" "));
  el.querySelector(".best b").textContent=best===null?"₹—":"₹"+best;
  const mm=Math.floor(minute),ss=Math.floor((minute-mm)*60);const fin=minute>=END-0.01;
  el.querySelector(".clock").textContent=fin?"closed at 17:30":mm+":"+String(ss).padStart(2,"0")+" / closes "+Math.floor(closes)+":"+(closes%1?"30":"00");
  el.querySelector(".feed").innerHTML=shown.slice(-7).reverse().map((b,k)=>'<div class="bid '+(b.ok?"":"no ")+(fin&&k===0&&b.ok?"win":"")+'"><span>'+b.vendor.replace(" (sample)","")+'<div class="x">'+(b.ok?(b.closesAt>15&&b.min>=13?"close extended to "+b.closesAt+" min":"at "+b.min+" min"):"refused: under the 50 paise step")+'</div></span><b>₹'+b.price+'</b></div>').join("")+(fin?'':'')}
window.seek=t=>{S.forEach((s,i)=>{const el=document.getElementById("s"+i);const lt=t-s.start;const last=i===S.length-1;
  const vis=lt>=0&&(t<s.start+s.dur||last&&t<=TOTAL+1);el.style.visibility=vis?"visible":"hidden";if(!vis)return;
  el.style.opacity=Math.min(clamp(lt/0.35),last?1:clamp((s.start+s.dur-t)/0.35));
  el.querySelectorAll("[data-at]").forEach(x=>{const a=parseFloat(x.dataset.at)*s.dur;const p=ease(clamp((lt-a)/0.55));
    if(x.classList.contains("n")){const n=parseFloat(x.dataset.count);x.textContent=Number.isInteger(n)?Math.round(n*p):(n*p).toFixed(1);return}
    x.style.opacity=p;x.style.transform="translateY("+((1-p)*16)+"px)";const bi=x.querySelector(".bt i");if(bi)bi.style.width="calc(var(--w) * "+p+")"});
  if(s.kind==="auction")drawAuction(i,s,lt);if(s.kind==="map")drawMap(i,s,lt)});
  document.getElementById("prog").style.width=(100*t/TOTAL)+"%";const m=Math.floor(t/60),sec=Math.floor(t%60);document.getElementById("clock").textContent=m+":"+String(sec).padStart(2,"0")};
window.ready=async()=>{await document.fonts.ready;const t0=Date.now();while(tilesPending>0&&Date.now()-t0<25000)await new Promise(r=>setTimeout(r,200));await new Promise(r=>setTimeout(r,800));return tilesPending};
</script></body></html>`;
}

async function renderEpisode(ep, browser) {
  const dir = join(OUT, ep.id); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  // 1. narration per scene
  let t = 0; const scenes = [];
  ep.scenes.forEach((s, i) => {
    const a = join(dir, `s${i}.aiff`);
    execFileSync("say", ["-v", VOICE, "-r", RATE, "-o", a, s.say]);
    const d = dur(a); const sd = Math.max(s.kind === "title" ? 4.5 : 6, LEAD + d + TAIL);
    scenes.push({ ...s, audio: a, audioDur: d, start: t, dur: sd }); t += sd;
  });
  const total = t;
  // 2. one narration track
  const wav = join(dir, "voice.wav");
  const inputs = scenes.flatMap((s) => ["-i", s.audio]);
  const filt = scenes.map((s, i) => `[${i}:a]aresample=44100,adelay=${Math.round((s.start + LEAD) * 1000)}:all=1[a${i}]`).join(";") + ";" + scenes.map((_, i) => `[a${i}]`).join("") + `amix=inputs=${scenes.length}:normalize=0,apad=whole_dur=${total.toFixed(2)}[out]`;
  execFileSync("ffmpeg", ["-y", "-v", "error", ...inputs, "-filter_complex", filt, "-map", "[out]", "-ac", "2", wav]);
  // 3. frames
  const html = join(dir, "page.html"); writeFileSync(html, page(ep, scenes, total));
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 });
  const pg = await ctx.newPage();
  await pg.goto("file://" + html, { waitUntil: "load" });
  const pending = await pg.evaluate(() => window.ready());
  if (pending) console.log(`  warning: ${pending} map(s) still loading tiles`);
  const cdp = await ctx.newCDPSession(pg);
  const mp4 = join(OUT, `${ep.id}.mp4`);
  const ff = spawn("ffmpeg", ["-y", "-v", "error", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-", "-i", wav,
    "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", "-shortest", mp4], { stdio: ["pipe", "inherit", "inherit"] });
  const frames = PREVIEW ? scenes.map((s) => s.start + s.dur * 0.85) : Array.from({ length: Math.ceil(total * FPS) }, (_, k) => k / FPS);
  const started = Date.now();
  for (let k = 0; k < frames.length; k++) {
    await pg.evaluate((x) => window.seek(x), frames[k]);
    const { data } = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 90 });
    const buf = Buffer.from(data, "base64");
    if (PREVIEW) writeFileSync(join(dir, `preview-${String(k).padStart(2, "0")}.jpg`), buf);
    else if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once("drain", r));
    if (k % (FPS * 20) === 0) process.stdout.write(`  ${ep.id}: ${(frames[k]).toFixed(0)}s / ${total.toFixed(0)}s (${((Date.now() - started) / 1000).toFixed(0)}s)\n`);
  }
  ff.stdin.end();
  await new Promise((r) => ff.on("close", r));
  await ctx.close();
  if (PREVIEW) { rmSync(mp4, { force: true }); return { id: ep.id, total, frames: frames.length }; }
  return { id: ep.id, total, file: mp4, mb: +(statSync(mp4).size / 1e6).toFixed(1) };
}

const browser = await chromium.launch({ headless: true });
const done = [];
for (const ep of episodes) {
  const n = "ep" + ep.id.match(/^ep(\d)/)[1];
  if (pick.length && !pick.includes(n)) continue;
  console.log(`rendering ${ep.id}${PREVIEW ? " (preview frames)" : ""}`);
  done.push(await renderEpisode(ep, browser));
}
await browser.close();
console.log(JSON.stringify(done, null, 1));
