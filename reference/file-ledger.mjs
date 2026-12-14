// Single-process owner of a pre-created, exclusively assigned journal file.
// Caller must guarantee no other writer or path replacement. File fsync is
// required before success. No multi-process or physical power-loss guarantee.
import {openSync,closeSync,readSync,writeSync,fsyncSync,fstatSync,ftruncateSync} from "node:fs";
import {recoverLedger,prepareTransfer} from "./ledger-wal.mjs";
const LIMIT=128*4097;
export class FileLedger {
  #fd; #bytes; #failed=false;
  constructor(path){
    const fd=openSync(path,"r+");
    try{
      const st=fstatSync(fd);if(!st.isFile()||st.size>LIMIT)throw Error("journal budget/type");
      const buf=Buffer.alloc(st.size);let pos=0;
      while(pos<buf.length){const n=readSync(fd,buf,pos,buf.length-pos,pos);if(n<=0)throw Error("short read");pos+=n;}
      const bytes=buf.toString("latin1"),r=recoverLedger(bytes);
      if(r.valid!==bytes.length)ftruncateSync(fd,r.valid);
      // A complete surviving frame can still be only in the OS page cache.
      // Establish a fresh durability barrier before acknowledging retries.
      fsyncSync(fd);
      this.#fd=fd;this.#bytes=bytes.slice(0,r.valid);
    }catch(e){closeSync(fd);throw e}
  }
  #live(){if(this.#failed||this.#fd===undefined)throw Error("ledger closed or poisoned")}
  transfer(request){
    this.#live();const next=prepareTransfer(this.#bytes,request);
    if(next.status!=="prepared")return next.status;
    const buf=Buffer.from(next.frame,"ascii");
    try{
      if(fstatSync(this.#fd).size!==this.#bytes.length)throw Error("external journal change");
      let pos=0;
      while(pos<buf.length){const n=writeSync(this.#fd,buf,pos,buf.length-pos,this.#bytes.length+pos);if(n<=0)throw Error("short write");pos+=n;}
      fsyncSync(this.#fd);
      this.#bytes+=next.frame;
      return 1;
    }catch(e){this.#failed=true;throw e}
  }
  balances(){this.#live();return recoverLedger(this.#bytes).balances}
  close(){if(this.#fd===undefined)return false;const fd=this.#fd;this.#fd=undefined;closeSync(fd);return true}
}
