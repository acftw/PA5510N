// Waiting that keeps time while the window is hidden. Browsers slow ordinary timers to one a minute there; a worker's are left alone.
const waiting = new Map(); let n = 0;
const w = new Worker(URL.createObjectURL(new Blob(['onmessage=({data:[i,ms]})=>setTimeout(()=>postMessage(i),ms)'], { type: 'text/javascript' })));
w.onmessage = ({ data }) => { waiting.get(data)?.(); waiting.delete(data); };
export const sleep = (ms) => new Promise((r) => { waiting.set(++n, r); w.postMessage([n, ms]); });
