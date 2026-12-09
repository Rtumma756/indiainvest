import { execFile } from "node:child_process";
import http from "node:http";
import WebSocket from "ws";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CHROME = "/home/hatch/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome";
const chrome = execFile(CHROME, ["--headless=new","--remote-debugging-port=9234","--no-sandbox","--enable-unsafe-swiftshader","--use-angle=swiftshader","--window-size=900,1100","--hide-scrollbars","about:blank"], () => {});
const getJson = (url) => new Promise((res, rej) => { http.get(url, (r) => { let b=""; r.on("data",(c)=>b+=c); r.on("end",()=>{try{res(JSON.parse(b))}catch(e){rej(e)}}); }).on("error", rej); });
let targets;
for (let i=0;i<40;i++){ try{ targets=await getJson("http://localhost:9234/json/list"); break;}catch{ await sleep(500);} }
const page = targets.find((t)=>t.type==="page");
const ws = new WebSocket(page.webSocketDebuggerUrl, { perMessageDeflate: false });
await new Promise((res)=>ws.on("open",res));
let id=0; const pending=new Map();
ws.on("message",(d)=>{ const m=JSON.parse(d); if(m.id&&pending.has(m.id)){pending.get(m.id)(m);pending.delete(m.id);} });
const send=(method,params={})=>new Promise((res)=>{const mid=++id;pending.set(mid,res);ws.send(JSON.stringify({id:mid,method,params}));});
const evalJs=async(e)=>{const r=await send("Runtime.evaluate",{expression:e,returnByValue:true});return r.result?.result?.value;};
await send("Runtime.enable"); await send("Page.enable");
await send("Page.navigate",{url:"http://localhost:3101/auri-v3-preview"});
let ready=false;
for(let i=0;i<120;i++){ if(await evalJs(`!!(window.__AURI_V3_PROBE__ && window.__AURI_V3_PROBE__.debugInfo)`)===true){ready=true;break;} await sleep(1000); }
console.log("ready:",ready);
const f0 = await evalJs(`window.__AURI_V3_PROBE__.frame`);
console.log("frame before beginFrame:",f0);
await send("HeadlessExperimental.enable");
const t0=Date.now();
for(let i=0;i<10;i++){ await send("HeadlessExperimental.beginFrame",{frameTimeTicks: i*0.016, interval: 0.016}); await sleep(50); }
console.log("10 beginFrames took", Date.now()-t0, "ms");
const f1 = await evalJs(`window.__AURI_V3_PROBE__.frame`);
console.log("frame after beginFrame:",f1);
const r = await send("Page.captureScreenshot",{format:"png"});
console.log("screenshot bytes:", r.result?.data?.length);
const f2 = await evalJs(`window.__AURI_V3_PROBE__.frame`);
console.log("frame after 1 screenshot:",f2);
ws.close(); chrome.kill();
