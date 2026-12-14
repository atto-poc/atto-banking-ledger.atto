// Bounded abstract single-owner ledger actor, 3 clients, 2 IDs, 4 initial units.
// Atomic journal-record durability is an assumption. No native actor, fsync, or disk proof.
// An unacknowledged full record may survive a crash; retries must consult durable IDs.
function check(ok,msg){if(!ok)throw Error(msg)}
function requests(){return [[1,0,1,3],[2,0,2,3],[1,0,2,3]]}
function initial(){return {journal:[],reply:[null,null,null],pending:null}}
function replay(journal){
  const balances=[3,1,0],ids=new Map();
  for(const r of journal){
    const [id,from,to,amount]=r;
    check(!ids.has(id)&&from!==to&&amount>0&&balances[from]>=amount,"invalid durable history");
    balances[from]-=amount;balances[to]+=amount;ids.set(id,r);
  }
  return {balances,ids};
}
function equal(a,b){return JSON.stringify(a)===JSON.stringify(b)}
function edges(s,mutant=false){
  const out=[],add=(label,mutate)=>{const n=JSON.parse(JSON.stringify(s));mutate(n);out.push([label,n])};
  if(!s.pending){
    const {balances,ids}=replay(s.journal);
    for(let i=0;i<3;i++){
      if(s.reply[i]!==null)continue;
      const r=requests()[i],old=ids.get(r[0]);
      if(old||balances[r[1]]<r[3])add("reject-or-retry",n=>{n.reply[i]=old&&equal(old,r)?0:-1});
      else add("prepare",n=>{n.pending={client:i,stage:"prepared"}});
    }
  }else{
    const {client,stage}=s.pending,r=requests()[client];
    if(stage==="prepared")add("write",n=>{n.pending.stage="written"});
    if(stage==="written"){
      add("sync",n=>{n.journal.push(r);n.pending.stage="durable"});
      // An unacknowledged write may survive a crash, or disappear entirely.
      add("crash-written-survives",n=>{n.journal.push(r);n.pending=null});
      if(mutant)add("unsafe-ack",n=>{n.reply[client]=1;n.pending=null});
    }
    if(stage==="durable")add("reply",n=>{n.reply[client]=1;n.pending=null});
    add("crash",n=>{n.pending=null});
  }
  return out;
}
function explore(mutant=false){
  const queue=[initial()],seen=new Set([JSON.stringify(queue[0])]);let transitions=0,crashes=0,ambiguous=0;
  for(let i=0;i<queue.length;i++){
    const s=queue[i],{balances,ids}=replay(s.journal);
    check(balances.every(x=>x>=0)&&balances.reduce((a,b)=>a+b,0)===4,"conservation");
    for(let j=0;j<3;j++)if(s.reply[j]===0||s.reply[j]===1){
      const r=requests()[j];check(equal(ids.get(r[0]),r),"acknowledged transfer not durable");
    }
    check(s.journal.length<=1,"double spend");
    if(s.pending?.stage==="durable")check(equal(ids.get(requests()[s.pending.client][0]),requests()[s.pending.client]),"durable stage missing record");
    for(const [label,n] of edges(s,mutant)){
      transitions++;
      check(s.journal.every((r,j)=>equal(r,n.journal[j])),"durable prefix lost");
      for(let j=0;j<3;j++)if(s.reply[j]!==null)check(n.reply[j]===s.reply[j],"response changed");
      if(label.startsWith("crash"))crashes++;
      if(label==="crash-written-survives")ambiguous++;
      const key=JSON.stringify(n);if(!seen.has(key)){seen.add(key);queue.push(n)}
    }
  }
  return {states:seen.size,transitions,crashes,ambiguous};
}
function verify(){
  const stats=explore();let mutantRejected=false;
  try{explore(true)}catch(e){mutantRejected=e.message==="acknowledged transfer not durable"}
  check(mutantRejected,"negative control did not detect premature ACK");
  return {...stats,mutantRejected};
}
console.log("PASS crash-atomic ledger actor model",JSON.stringify(verify()));
