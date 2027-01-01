// Measures how long the decks take to react. In the browser console: eval(await (await fetch("/test/latency.js")).text())
// It is silent (the speakers are disconnected), so reload the page afterwards. `total` includes the delay the Mac reports, not Bluetooth.
(async()=>{
const e=dj.engine,c=e.ctx,sr=c.sampleRate,d=e.decks[0],W=ms=>new Promise(r=>setTimeout(r,ms));
await c.resume(); try{e.out.disconnect(c.destination)}catch{}
const url=URL.createObjectURL(new Blob([`registerProcessor('lvl${window.__n=(window.__n||0)+1}',class extends AudioWorkletProcessor{constructor(){super();this.o=[];this.p=0;this.g=0;this.last=currentFrame}process([i]){const x=i[0];if(currentFrame-this.last>128)this.g++;this.last=currentFrame;let m=0;if(x)for(const v of x)m=Math.max(m,Math.abs(v));this.o.push(m);if(this.o.length==16){this.port.postMessage({f:currentFrame-15*128,o:this.o,g:this.g});this.o=[]}return true}})`],{type:'text/javascript'}));
await c.audioWorklet.addModule(url);
const n=new AudioWorkletNode(c,'lvl'+window.__n),z=new GainNode(c,{gain:0});let log=[],gaps=0;
n.port.onmessage=({data})=>{gaps=data.g;data.o.forEach((v,i)=>log.push([data.f+i*128,v]))};
e.out.connect(n).connect(z).connect(c.destination);
const len=60*sr,b=new AudioBuffer({length:len,sampleRate:sr,numberOfChannels:2});
for(let k=0;k<2;k++){const x=b.getChannelData(k);for(let i=0;i<len;i++)x[i]=(i<30*sr?.02:.3)*Math.sin(2*Math.PI*3000*i/sr)}
const tr={id:'lat',title:'Latency test',artist:'',cues:[],a:{bpm:120,offset:0,phrase:0,mixIn:1,introEnd:8,outro:50,end:59,key:{pc:0,minor:false},energy:.5,duration:60,loudness:-13}};
d.load(tr,b,null);await W(400);
const when=f=>{const t=c.getOutputTimestamp();return t.performanceTime+(f/sr-t.contextTime)*1000};
const res={};
const run=async(name,prep,act,hit,N=15)=>{const all=[],inner=[];for(let i=0;i<N;i++){await prep();await W(170+Math.random()*40);const base=log.at(-1)[1];log=[];const p0=performance.now(),f0=c.currentTime*sr;act();await W(190);const top=log.at(-1)[1];const h=log.find(([f,v])=>f>=f0&&hit(v,base,top));if(h){all.push(when(h[0])-p0);inner.push((h[0]-f0)/sr*1000)}}
all.sort((a,b)=>a-b);inner.sort((a,b)=>a-b);const q=(a,p)=>+(a[Math.min(a.length-1,Math.floor(a.length*p))]||0).toFixed(1);res[name]={n:all.length,total_med:q(all,.5),total_p95:q(all,.95),app_med:q(inner,.5),app_max:q(inner,.999)}};
const up=(v,b,t)=>v>b+(t-b)*.5,dn=(v,b,t)=>v<b-(b-t)*.5;
await run('play',()=>{d.pause();d.seek(35)},()=>d.play(),up);
await run('pause',()=>{d.seek(35);d.play()},()=>d.pause(),dn);
await run('hot cue jump',()=>{d.seek(10);d.play()},()=>d.jumpTo(40),up);
await run('volume fader',()=>{d.seek(35);d.play();d.set('vol',1)},()=>d.set('vol',0),dn);d.set('vol',1);
await run('kill highs',()=>{d.seek(35);d.play();d.set('hi',0)},()=>d.set('hi',-1),dn);d.set('hi',0);
await run('crossfader',()=>{d.seek(35);d.play();e.setCross(-1)},()=>e.setCross(1),dn);e.setCross(0);
await run('scratch grab',()=>{d.release();d.seek(35);d.play()},()=>d.scratch(d.time()),dn);d.release();
d.pause();const s=[];for(let i=0;i<8;i++){const t=performance.now();dj.sampler.hit(i);s.push(+(performance.now()-t).toFixed(1));await W(20);dj.sampler.live[i]?.stop()}
d.eject();n.disconnect();e.out.disconnect(n);
return {base:c.baseLatency*1e3,out:c.outputLatency*1e3,res,samplerBuildMs:s,gaps,study:document.querySelector('#study')?.innerText}})()
