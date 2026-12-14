import {FileLedger} from "./file-ledger.mjs";
import {prepareTransfer} from "./ledger-wal.mjs";
import {mkdtempSync,writeFileSync,readFileSync,appendFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import assert from "node:assert/strict";
const dir=mkdtempSync(join(tmpdir(),"atto-file-ledger-")),path=join(dir,"journal");
let cases=0;
try{
  const first=[1,0,1,20],second=[2,0,2,70],a=prepareTransfer("",first).frame,b=prepareTransfer(a,second).frame;
  for(let cut=0;cut<=b.length;cut++){
    writeFileSync(path,a+b.slice(0,cut));const ledger=new FileLedger(path);
    try{
      assert.deepEqual(ledger.balances(),cut===b.length?[10,40,70]:[80,40,0]);
      assert.equal(ledger.transfer(second),cut===b.length?0:1);
      assert.equal(ledger.transfer(first),0);
      assert.equal(ledger.transfer([3,0,1,11]),-1);
      assert.deepEqual(ledger.balances(),[10,40,70]);
      assert.equal(readFileSync(path,"ascii"),a+b);
    }finally{ledger.close()}
    assert.throws(()=>ledger.balances(),/closed/);
    const reopened=new FileLedger(path);try{assert.equal(reopened.transfer(second),0)}finally{reopened.close()}
    cases++;
  }
  writeFileSync(path,a+"00000000 {}\n");assert.throws(()=>new FileLedger(path));
  writeFileSync(path,Buffer.concat([Buffer.from(a,"ascii"),Buffer.from([255])]));assert.throws(()=>new FileLedger(path));
  assert.equal(readFileSync(path).at(-1),255,"corrupt tail never truncated as valid torn write");
  writeFileSync(path,a);const ledger=new FileLedger(path);
  try{appendFileSync(path,"x");assert.throws(()=>ledger.transfer(second),/external journal change/);assert.throws(()=>ledger.balances(),/poisoned/)}
  finally{ledger.close()}
  console.log("PASS actual file ledger",JSON.stringify({cases,corruptRejected:true,externalSizePoisoned:true}));
}finally{rmSync(dir,{recursive:true,force:true})}
