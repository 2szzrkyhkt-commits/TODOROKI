// Internal, one object for one tax collector. Never deploy without the SQLite
// Durable Object binding; KV by itself cannot act as a distributed mutex.
const RECORD='tax-run-v1', INTERVAL=30*60*1000, MIN_GAP=25*60*1000;
const validDigest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
function validRecord(v){
 return v&&v.schema===1&&['running','idle','review'].includes(v.phase)&&
  Number.isSafeInteger(v.started)&&v.started>=0&&
  (v.digest===null||validDigest(v.digest))&&
  (v.phase!=='idle'||validDigest(v.digest));
}
function held(state,code){
 console.log(JSON.stringify({event:'tax_coordinator_hold',state,code}));
 return {phase:state==='busy'||state==='waiting'?'idle':'blocked',nta:{state,code,checked:0,saved:0,attempted:0,verified:[],failed:[]}};
}
// DO storage is strongly consistent. The in-memory busy flag covers requests
// interleaving during I/O within the same object; the durable running record
// covers restarts/eviction. There is intentionally no lease expiry or retry
// that can admit a second writer following an unknown outcome.
export class TaxRunGate {
 #busy=false;
 constructor(storage,execute,clock=()=>Date.now()){
  this.storage=storage;this.execute=execute;this.clock=clock;
 }
 async run(){
  if(this.#busy)return held('busy','COORDINATOR_BUSY');
  this.#busy=true;
  try{
   const now=this.clock();
   if(!Number.isSafeInteger(now)||now<0)return held('blocked','COORDINATOR_CLOCK_REVIEW');
   // A transactional check-and-set, not a KV marker or time-based lease.
   // The transaction contains no network effects and may be safely retried.
   const admission=await this.storage.transaction(async txn=>{
    const prior=await txn.get(RECORD);
    if(prior!==undefined&&(!validRecord(prior)||prior.phase!=='idle'||prior.started>now))
      return {state:'blocked',code:'COORDINATOR_CHECKPOINT_REVIEW'};
    if(prior&&(Math.floor(prior.started/INTERVAL)===Math.floor(now/INTERVAL)||now-prior.started<MIN_GAP))
      return {state:'waiting',code:'COORDINATOR_PERIOD_GUARD'};
    const running={schema:1,phase:'running',started:now,digest:prior?.digest??null};
    await txn.put(RECORD,running);
    return {running};
   });
   if(!admission.running)return held(admission.state,admission.code);
   const {running}=admission;
   // Await persistence before any network/KV mutation; no allowUnconfirmed.
   await this.storage.sync();
   let verifiedDigest=null,result,failure;const pageProofs=new Map();
   try{
    result=await this.execute({
     expectedDigest:running.digest,recordDigest:value=>{
      if(!validDigest(value))throw Error('COORDINATOR_INVALID_DIGEST');
      verifiedDigest=value;
     },
     verifyPage:async(id,value)=>{
      if(!validDigest(id)||!validDigest(value))return false;
      const known=pageProofs.get(id)??await this.storage.get('page:'+id);
      return known===undefined||(validDigest(known)&&known===value);
     },
     recordPage:(id,value)=>{
      if(!validDigest(id)||!validDigest(value)||(!pageProofs.has(id)&&pageProofs.size>=2))
        throw Error('COORDINATOR_INVALID_PAGE_PROOF');
      pageProofs.set(id,value);
     }
    });
   }catch(e){failure=e;}
   // A successful NTA state read (no-op) or state write+readback alone proves
   // its checkpoint; even if a separate e-Gov/status operation failed.
   // An unexplained missing proof means the next invocation must fail closed.
   const next={...running,phase:verifiedDigest?'idle':'review',digest:verifiedDigest??running.digest};
   await this.storage.transaction(async txn=>{
    const current=await txn.get(RECORD);
    if(!validRecord(current)||current.phase!=='running'||current.started!==running.started||current.digest!==running.digest)
      throw Error('COORDINATOR_CHECKPOINT_CHANGED');
    if(verifiedDigest)for(const [id,digest] of pageProofs)await txn.put('page:'+id,digest);
    await txn.put(RECORD,next);
   });
   await this.storage.sync();
   if(!verifiedDigest)console.error(JSON.stringify({event:'tax_coordinator_hold',state:'blocked',code:'COORDINATOR_CHECKPOINT_REVIEW'}));
   if(failure)throw failure;
   return result;
  }finally{this.#busy=false;}
 }
}
// The caller cannot select another object name or pass a clock/lease/token.
export async function dispatchTaxTick(env){
 const ns=env.TAX_RUN_COORDINATOR;
 if(!ns||typeof ns.getByName!=='function')throw Error('TAX_COORDINATOR_REQUIRED');
 return ns.getByName('todoroki-tax-cron-single-writer-v1').run();
}
