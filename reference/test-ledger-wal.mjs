import {recoverLedger,prepareTransfer} from "./ledger-wal.mjs";
import {encode} from "./vendor/wal.mjs";
function check(b,m){if(!b)throw Error(m)}
let cuts=0,histories=0;
for(const amount of [1,20,50,100])for(const other of [1,20,50,100]){
  const first=[1,0,1,amount],second=[2,0,2,other];
  const a=prepareTransfer("",first);check(a.status==="prepared","prepare");
  for(let i=0;i<=a.frame.length;i++){
    const bytes=a.frame.slice(0,i),r=recoverLedger(bytes);
    const complete=i===a.frame.length;
    check(r.balances[0]===(complete?100-amount:100)&&r.balances[1]===(complete?20+amount:20),"first atomic");
    const retry=prepareTransfer(bytes.slice(0,r.valid),first);
    check(retry.status===(complete?0:"prepared"),"retry after uncertain commit");
    cuts++;
  }
  const b=prepareTransfer(a.frame,second);
  check(prepareTransfer(a.frame,[1,0,2,amount]).status===-1,"conflicting id");
  check(prepareTransfer(a.frame,first).status===0,"exact retry");
  if(amount+other>100){check(b.status===-1&&b.frame===null,"overspend")}
  else{
    check(b.status==="prepared","second admitted");
    for(let i=0;i<=b.frame.length;i++){
      const bytes=a.frame+b.frame.slice(0,i),r=recoverLedger(bytes),complete=i===b.frame.length;
      check(r.balances[0]===100-amount-(complete?other:0)&&r.balances[2]===(complete?other:0),"second atomic");
      check(r.balances.reduce((x,y)=>x+y,0)===120&&r.balances.every(x=>x>=0),"conservation");
      check(prepareTransfer(bytes.slice(0,r.valid),second).status===(complete?0:"prepared"),"retry second");
      cuts++;
    }
  }
  histories++;
}
const a=prepareTransfer("",[1,0,1,20]);
const bad=[a.frame.slice(0,-1),a.frame+"00000000 {}\n",encode([1,[["x",1]]]),a.frame+encode([2,[["t2_id",1],["t2_from",0],["t2_to",2],["t2_amount",1]]])];
let rejected=0;for(const bytes of bad){try{prepareTransfer(bytes,[3,0,2,1])}catch{rejected++}}
check(rejected===bad.length,"invalid storage or torn tail");
console.log("PASS ledger/WAL replay",JSON.stringify({histories,cuts,rejected}));

const base=prepareTransfer("",[1,0,1,20]).frame;
const second=prepareTransfer(base,[2,0,2,10]).frame;
const tx=JSON.parse(second.slice(9));
const rewritten=encode([2,[...tx[1],["t1_amount",1]]]);
const lateFill=encode([1,[["t1_id",1],["t1_from",0],["t1_to",1]]])+encode([2,[...tx[1],["t1_amount",20]]]);
const wrongOrder=encode([1,tx[1]])+encode([2,JSON.parse(base.slice(9))[1]]);
let historyRejected=0;
for(const bytes of [base+rewritten,lateFill,wrongOrder]){
  let failed=false;try{recoverLedger(bytes)}catch{failed=true}
  check(failed,"reject checksum-valid historical mutation");historyRejected++;
}
check(recoverLedger(base+second).balances[0]===70,"valid immutable history");
console.log("PASS immutable ledger frames",historyRejected);

let malformed=0;
for(let i=0;i<4;i++){
  const request=[7,0,1,1];delete request[i];
  const result=prepareTransfer("",request);
  check(result.status===-1&&result.frame===null,"sparse request denied");malformed++;
}
for(const request of [[1,0,1,NaN],[1,0,1,Infinity],[1,0,1,0],[1,0,1,1.5],[1,0,1,121],[1,0,1,"1"],[1,0,0,1]]){
  const result=prepareTransfer("",request);check(result.status===-1&&result.frame===null,"invalid request denied");malformed++;
}
console.log("PASS dense transfer admission",malformed);

let calls=0;
const accessor=[1,0,1,1];Object.defineProperty(accessor,"3",{get(){calls++;return 1}});
check(prepareTransfer("",accessor).status===-1&&calls===0,"accessor never executes");
const inherited=Object.create(Array.prototype);Object.setPrototypeOf(accessor,inherited);
check(prepareTransfer("",accessor).status===-1&&calls===0,"nonordinary array denied");
for(const tail of ["\u0080","\u00ff","\u0100"]){let denied=false;try{recoverLedger(tail)}catch{denied=true}check(denied,"nonASCII journal tail")}
console.log("PASS ledger codec parity and data-only transfer admission");
