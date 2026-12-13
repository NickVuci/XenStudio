// Independent Standard MIDI File and zip readers for the MIDI export tests.
// They share no code with midi-export.mjs.
import assert from 'node:assert/strict';
export function readSmf(bytes){
 const b=bytes,str=(o,n)=>String.fromCharCode(...b.slice(o,o+n));
 const u32=o=>(b[o]<<24|b[o+1]<<16|b[o+2]<<8|b[o+3])>>>0,u16=o=>b[o]<<8|b[o+1];
 assert.equal(str(0,4),'MThd');assert.equal(u32(4),6);
 const format=u16(8),ntrks=u16(10),division=u16(12),tracks=[];let p=14;
 for(let i=0;i<ntrks;i++){
  assert.equal(str(p,4),'MTrk');const len=u32(p+4),end=p+8+len;let q=p+8,tick=0,status=0;const ev=[];
  const vlq=()=>{let v=0,c;do{c=b[q++];v=v*128+(c&127);}while(c&128);return v;};
  while(q<end){
   tick+=vlq();let s=b[q];if(s&128)q++;else s=status;status=s;
   if(s===255){const type=b[q++],n=vlq();ev.push({tick,meta:type,data:[...b.slice(q,q+n)]});q+=n;continue;}
   const hi=s&240,ch=s&15,d1=b[q++],d2=hi===192||hi===208?null:b[q++];
   ev.push({tick,type:hi,ch,d1,d2});
  }
  assert.equal(q,end);const last=ev.at(-1);assert.equal(last.meta,47,'track ends with End of Track');
  tracks.push(ev);p=end;
 }
 assert.equal(p,b.length);return {format,division,tracks};
}
export function notesOf(track){ // pair note-ons with note-offs per channel/key; attach the bend in force at onset
 const open=new Map(),bend=new Map(),out=[];
 for(const e of track){
  if(e.type===224)bend.set(e.ch,e.d1|e.d2<<7);
  if(e.type===144&&e.d2>0){assert(!open.has(e.ch+':'+e.d1),'no overlapping note on one channel and key');open.set(e.ch+':'+e.d1,{ch:e.ch,key:e.d1,vel:e.d2,on:e.tick,bend:bend.get(e.ch)??8192});}
  if(e.type===128||e.type===144&&e.d2===0){const n=open.get(e.ch+':'+e.d1);assert(n,'note-off matches a note-on');n.off=e.tick;out.push(n);open.delete(e.ch+':'+e.d1);}
 }
 assert.equal(open.size,0,'every note ends');return out;
}
export function rpns(track){ // [{ch,msb,lsb,value}]
 const st=new Map(),out=[];
 for(const e of track)if(e.type===176){
  const s=st.get(e.ch)??{};st.set(e.ch,s);
  if(e.d1===101)s.msb=e.d2;if(e.d1===100)s.lsb=e.d2;if(e.d1===6&&s.msb!==127)out.push({ch:e.ch,msb:s.msb,lsb:s.lsb,value:e.d2});
 }
 return out;
}
export function secondsAt(conductor,tick,division){ // integrate the tempo track
 const tempos=conductor.filter(e=>e.meta===81).map(e=>({tick:e.tick,us:e.data[0]<<16|e.data[1]<<8|e.data[2]}));
 let s=0,t=0,us=500000;for(const x of tempos){if(x.tick>=tick)break;s+=(x.tick-t)*us/division/1e6;t=x.tick;us=x.us;}
 return s+(tick-t)*us/division/1e6;
}
export function readZip(bytes){
 const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let e=bytes.length-22;
 assert.equal(dv.getUint32(e,true),0x06054b50);
 const count=dv.getUint16(e+10,true);let p=dv.getUint32(e+16,true);const files={};
 for(let i=0;i<count;i++){
  assert.equal(dv.getUint32(p,true),0x02014b50);
  const crc=dv.getUint32(p+16,true),size=dv.getUint32(p+24,true),nlen=dv.getUint16(p+28,true),off=dv.getUint32(p+42,true);
  const name=new TextDecoder().decode(bytes.slice(p+46,p+46+nlen));
  const lnlen=dv.getUint16(off+26,true),data=bytes.slice(off+30+lnlen,off+30+lnlen+size);
  let c=0xffffffff;for(const x of data){c^=x;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;}
  assert.equal((c^0xffffffff)>>>0,crc,name+' CRC');files[name]=data;p+=46+nlen;
 }
 return files;
}
