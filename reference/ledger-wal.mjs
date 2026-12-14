// Host reference; caller must serialize operations and durably append a complete
// frame before acknowledgement. No real storage or native actor guarantee.
import {encode,recover} from "./vendor/wal.mjs";
const MAX_RECORDS=128,MAX_LOG=MAX_RECORDS*4097;
function snapshotRequest(r){
  if(!Array.isArray(r)||Object.getPrototypeOf(r)!==Array.prototype||r.length!==4)return null;
  const copy=[];
  for(let i=0;i<4;i++){const d=Object.getOwnPropertyDescriptor(r,String(i));if(!d||!Object.hasOwn(d,"value"))return null;copy.push(d.value)}
  return copy;
}
function validRequest(r){
  return Array.isArray(r)&&r.length===4&&[0,1,2,3].every(i=>Object.hasOwn(r,i)&&Number.isSafeInteger(r[i]))&&
    r[0]>0&&r[1]>=0&&r[1]<3&&r[2]>=0&&r[2]<3&&r[1]!==r[2]&&r[3]>0&&r[3]<=120;
}
function keys(seq){return ["id","from","to","amount"].map(k=>"t"+seq+"_"+k)}
export function recoverLedger(bytes){
  if(typeof bytes!=="string"||bytes.length>MAX_LOG)throw Error("journal limit");
  const r=recover(bytes);
  if(r.seq>MAX_RECORDS||r.map.size!==r.seq*4)throw Error("ledger schema");
  const balances=[100,20,0],records=new Map();
  const lines=bytes.slice(0,r.valid).split("\n");lines.pop();
  if(lines.length!==r.seq)throw Error("ledger frame count");
  for(let seq=1;seq<=r.seq;seq++){
    // Generic WAL validates checksums, encoding and sequence. Ledger additionally
    // requires each frame to introduce exactly one immutable transaction.
    const [,operations]=JSON.parse(lines[seq-1].slice(9));
    const expected=keys(seq),fields=new Map(operations);
    if(fields.size!==4||!expected.every(k=>fields.has(k)))throw Error("ledger frame schema");
    const request=expected.map(k=>fields.get(k));
    if(!validRequest(request)||records.has(request[0])||balances[request[1]]<request[3])throw Error("invalid ledger history");
    const [id,from,to,amount]=request;
    balances[from]-=amount;balances[to]+=amount;records.set(id,request);
  }
  return {balances,records,seq:r.seq,valid:r.valid};
}
export function prepareTransfer(bytes,request){
  const r=recoverLedger(bytes);
  if(r.valid!==bytes.length)throw Error("truncate torn tail before append");
  request=snapshotRequest(request);
  if(!validRequest(request))return {status:-1,frame:null};
  const [id,from,,amount]=request,old=r.records.get(id);
  if(old)return {status:old.every((v,i)=>v===request[i])?0:-1,frame:null};
  if(r.seq>=MAX_RECORDS||r.balances[from]<amount)return {status:-1,frame:null};
  const frame=encode([r.seq+1,keys(r.seq+1).map((k,i)=>[k,request[i]])]);
  // "prepared" is not a success receipt: storage must acknowledge separately.
  return {status:"prepared",frame};
}
