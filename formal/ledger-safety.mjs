// Host finite-state reference: serialized transfers, 3 accounts, 3 IDs,
// 4 initial units and amounts 0..4. No concurrency linearization or persistence proof.
function assert(ok,msg){if(!ok)throw Error(msg)}
function initial(){return {balances:[3,1,0],records:[null,null,null]}}
function transfer(s,req){
  const [id,from,to,amount]=req;
  if(!Number.isInteger(id)||id<1||id>3||!Number.isInteger(from)||!Number.isInteger(to)||from<0||to<0||from>2||to>2||from===to||!Number.isInteger(amount)||amount<=0)return [-1,s];
  const old=s.records[id-1];
  if(old)return [old[0]===from&&old[1]===to&&old[2]===amount?0:-1,s];
  if(s.balances[from]<amount)return [-1,s];
  const n={balances:[...s.balances],records:[...s.records]};
  n.balances[from]-=amount;n.balances[to]+=amount;n.records[id-1]=[from,to,amount];return [1,n];
}
function verify(){
  const requests=[];
  for(let id=0;id<=4;id++)for(let from=-1;from<=3;from++)for(let to=-1;to<=3;to++)for(let amount=0;amount<=4;amount++)requests.push([id,from,to,amount]);
  const queue=[initial()],seen=new Set([JSON.stringify(queue[0])]);let edges=0,commits=0,retries=0,rejected=0;
  for(let i=0;i<queue.length;i++){
    const s=queue[i],b=s.balances;
    assert(b.every(x=>Number.isInteger(x)&&x>=0)&&b.reduce((a,x)=>a+x,0)===4,"conservation/nonnegative");
    const recompute=[3,1,0];for(const r of s.records)if(r){recompute[r[0]]-=r[2];recompute[r[1]]+=r[2]}
    assert(JSON.stringify(b)===JSON.stringify(recompute),"journal refinement");
    for(const req of requests){
      const [id,from,to,amount]=req;
      const [status,n]=transfer(s,req);edges++;
      if(status===1){commits++;assert(s.records[id-1]===null&&b[from]>=amount&&n.balances[from]===b[from]-amount&&n.balances[to]===b[to]+amount,"debit guard");for(let j=0;j<3;j++)if(j!==id-1)assert(n.records[j]===s.records[j],"immutable committed record");const k=JSON.stringify(n);if(!seen.has(k)){seen.add(k);queue.push(n)}}
      else {assert(n===s,"rejected/retry mutates");if(status===0){retries++;assert(JSON.stringify(s.records[id-1])===JSON.stringify([from,to,amount]),"id collision accepted")}else{rejected++;assert(status===-1,"unknown status")}}
    }
  }
  // Both serializations of competing spends; no double-spend.
  for(const order of [[1,2],[2,1]]){let s=initial(),accepted=0;for(const id of order){const [status,n]=transfer(s,[id,0,id===1?1:2,3]);if(status===1)accepted++;s=n}assert(accepted===1&&s.balances[0]===0,"competing spend")}
  return {states:seen.size,edges,commits,retries,rejected};
}
console.log("PASS bounded ledger",JSON.stringify(verify()));
