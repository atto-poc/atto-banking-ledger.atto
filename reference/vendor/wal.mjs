// Host reference, single writer, integer values, bounded ASCII transactions.
// Complete corrupt frames fail closed; only an incomplete final frame is discarded.
function assert(ok,msg){if(!ok)throw Error(msg)}
function crc32(s){let c=0xffffffff;for(let i=0;i<s.length;i++){c^=s.charCodeAt(i);for(let k=0;k<8;k++)c=(c>>>1)^((c&1)?0xedb88320:0)}return ((c^0xffffffff)>>>0).toString(16).padStart(8,"0")}
function validate(tx){if(!Array.isArray(tx)||tx.length!==2||!Number.isSafeInteger(tx[0])||tx[0]<1||!Array.isArray(tx[1])||!tx[1].length||tx[1].length>32)throw Error("transaction");const keys=new Set();for(const pair of tx[1]){if(!Array.isArray(pair)||pair.length!==2||typeof pair[0]!=="string"||!/^[a-z][a-z0-9_]{0,31}$/.test(pair[0])||!(pair[1]===null||Number.isSafeInteger(pair[1]))||keys.has(pair[0]))throw Error("operation");keys.add(pair[0])}}
function ownArray(value,min,max){
  if(!Array.isArray(value)||Object.getPrototypeOf(value)!==Array.prototype||value.length<min||value.length>max)throw Error("array shape");
  const copy=[];
  for(let i=0;i<value.length;i++){
    const d=Object.getOwnPropertyDescriptor(value,String(i));
    if(!d||!Object.hasOwn(d,"value"))throw Error("array data");
    copy.push(d.value);
  }
  return copy;
}
function encode(tx){
  // Snapshot only ordinary dense own-data arrays. Never serialize caller toJSON
  // or call accessors after validating an operation.
  tx=ownArray(tx,2,2);
  tx[1]=ownArray(tx[1],1,32).map(pair=>ownArray(pair,2,2));
  validate(tx);const body=JSON.stringify(tx),line=crc32(body)+" "+body;
  if(line.length>4096)throw Error("frame budget");
  return line+"\n";
}
function createRecovery(){
  let seq=0,valid=0,pending="",state="open";
  const map=new Map();
  function frame(line){
    if(line.length>4096||!/^[0-9a-f]{8} /.test(line))throw Error("frame");
    const body=line.slice(9);
    if(crc32(body)!==line.slice(0,8))throw Error("checksum");
    const tx=JSON.parse(body);validate(tx);
    if(JSON.stringify(tx)!==body||tx[0]!==seq+1)throw Error("sequence or encoding");
    for(const [key,value] of tx[1]){if(value===null)map.delete(key);else map.set(key,value)}
    seq++;valid+=line.length+1;
  }
  function push(chunk){
    if(state!=="open")throw Error("recovery closed");
    try{
      if(typeof chunk!=="string")throw TypeError("expected byte string");
      if(/[^\x00-\x7f]/.test(chunk))throw Error("non-ASCII journal bytes");
      let pos=0;
      while(pos<chunk.length){
        const nl=chunk.indexOf("\n",pos);
        const end=nl<0?chunk.length:nl;
        if(pending.length+end-pos>4096)throw Error("oversized frame or torn tail");
        pending+=chunk.slice(pos,end);
        if(nl<0)break;
        frame(pending);pending="";pos=nl+1;
      }
    }catch(e){state="failed";pending="";map.clear();throw e}
  }
  function finish(){
    if(state!=="open")throw Error("recovery closed");
    state="finished";pending="";
    return {seq,valid,map};
  }
  return {push,finish};
}
function recover(log){const recovery=createRecovery();recovery.push(log);return recovery.finish()}
function tests(){
  assert(crc32("123456789")==="cbf43926","CRC vector");
  let seed=7;const oracle=new Map(),frames=[],snapshots=[[]],offsets=[0];let bytes=0;
  for(let i=1;i<=1000;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;const a="k"+(seed%31),b="k"+((seed%31+1)%31),v=seed%7===0?null:seed;const ops=[[a,v],[b,i]];frames.push(encode([i,ops]));for(const [k,x] of ops){if(x===null)oracle.delete(k);else oracle.set(k,x)}snapshots.push([...oracle].sort());bytes+=frames.at(-1).length;offsets.push(bytes)}
  const log=frames.join("");let cuts=0;
  // Every byte cut in a representative 12-transaction journal.
  for(let cut=0;cut<=offsets[12];cut++){let seq=0;while(seq<12&&offsets[seq+1]<=cut)seq++;const r=recover(log.slice(0,cut));assert(r.seq===seq&&r.valid===offsets[seq]&&JSON.stringify([...r.map].sort())===JSON.stringify(snapshots[seq]),"torn-prefix recovery");cuts++}
  for(let i=0;i<=1000;i+=10){const r=recover(log.slice(0,offsets[i]));assert(r.seq===i&&JSON.stringify([...r.map].sort())===JSON.stringify(snapshots[i]),"seeded snapshot")}
  for(const bad of [frames[0].replace(/ [^\n]/," x"),frames[0]+frames[0],encode([2,[["x",1]]]),"00000000 {}\n"]){let rejected=false;try{recover(bad)}catch{rejected=true}assert(rejected,"corruption rejected")}
  let rejected=false;try{encode([1,[["x",1],["x",2]]])}catch{rejected=true}assert(rejected,"duplicate key");
  return {transactions:1000,byteCuts:cuts,snapshots:101};
}
function streamingTests(){
  const one=encode([1,[["a",1],["b",2]]]),two=encode([2,[["a",null],["c",3]]]),three=encode([3,[["b",4]]]);
  const log=one+two+three;
  const expected=JSON.stringify([...recover(log).map]);let splits=0;
  for(let i=0;i<=log.length;i++)for(let j=i;j<=log.length;j++){
    const r=createRecovery();r.push(log.slice(0,i));r.push(log.slice(i,j));r.push(log.slice(j));
    const result=r.finish();assert(result.seq===3&&result.valid===log.length&&JSON.stringify([...result.map])===expected,"chunk boundary independence");splits++;
  }
  const bytewise=createRecovery();for(const c of log)bytewise.push(c);
  assert(bytewise.finish().seq===3,"bytewise");
  for(const bad of [null,{},123,one+"0".repeat(4097),one+"00000000 {}\n",one+one]){
    const r=createRecovery();let failed=false;try{r.push(bad)}catch{failed=true}assert(failed,"invalid input");
    for(const action of [()=>r.push(two),()=>r.finish()]){let rejected=false;try{action()}catch{rejected=true}assert(rejected,"poisoned recovery");}
  }
  const partial=createRecovery();partial.push(one);partial.push(two.slice(0,-1));assert(partial.finish().seq===1,"torn final frame");
  let rejected=false;try{partial.finish()}catch{rejected=true}assert(rejected,"single finish");
  return {splits,poisonedInputs:6};
}
function byteAdmissionTests(){
  const frame=encode([1,[["x",1]]]);
  let denied=0;
  for(const byte of ["\u0080","\u00ff","\u0100","\ud800","🌱"]){
    for(const tail of [byte,byte+"\n"]){
      const r=createRecovery();r.push(frame);
      let bad=false;try{r.push(tail)}catch{bad=true}
      assert(bad,"non-ASCII tail accepted");
      let poisoned=false;try{r.finish()}catch{poisoned=true}
      assert(poisoned,"invalid byte did not poison session");denied++;
    }
  }
  const ops=Array.from({length:32},(_,i)=>["k"+String(i).padStart(31,"0"),Number.MAX_SAFE_INTEGER]);
  const encoded=encode([Number.MAX_SAFE_INTEGER,ops]);
  assert(encoded.length<=4097,"maximum canonical frame");
  let getters=0,malformed=0;
  const pair=["x",1];Object.defineProperty(pair,"1",{get(){getters++;return 2}});
  const sparse=Array(2);sparse[0]="x";
  const opsWithGetter=[["x",1]];Object.defineProperty(opsWithGetter,"0",{get(){getters++;return ["x",1]}});
  for(const tx of [[1,[pair]],[1,[sparse]],[1,opsWithGetter]]){
    let rejected=false;try{encode(tx)}catch{rejected=true}
    assert(rejected,"nondata encoder input");malformed++;
  }
  const input=[1,[["x",1]]];input.toJSON=()=>{getters++;return [1,[["x",99]]]};
  input[1][0].toJSON=input.toJSON;
  assert(recover(encode(input)).map.get("x")===1&&getters===0,"encoder never calls toJSON/getters");
  return {denied,largestFrame:encoded.length,malformed};
}
export {encode,recover,tests,createRecovery,streamingTests,byteAdmissionTests};
