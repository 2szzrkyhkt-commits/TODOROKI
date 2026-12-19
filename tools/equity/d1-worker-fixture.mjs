// Isolated QA only. Worker thread with its own SQLite connection and no network.
import {parentPort,workerData} from 'node:worker_threads';
import {DatabaseSync} from 'node:sqlite';
import {treasuryYieldApi} from '../../equity/treasury-10y-api.js';
const {path,data,at,gate}=workerData;
const sync=new Int32Array(gate);
const sql=new DatabaseSync(path);
sql.exec('PRAGMA busy_timeout=5000');
const DB={prepare(query){
 let params=[];
 const runSync=()=>{const st=sql.prepare(query);return /^\s*SELECT\b/i.test(query)?{success:true,results:st.all(...params),meta:{changes:0}}:{success:true,meta:st.run(...params)};};
 return {bind(...p){params=p;return this;},runSync,async run(){return runSync();},async first(){return sql.prepare(query).get(...params)??null;}};
},async batch(stmts){
 sql.exec('BEGIN IMMEDIATE');
 try {const results=stmts.map(s=>s.runSync());sql.exec('COMMIT');return results;}
 catch(e){sql.exec('ROLLBACK');throw e;}
}};
try{
 const r=await treasuryYieldApi(new Request('https://example.test/api/treasury-10y'),{DB,TREASURY_DGS10_CANONICAL:'economy-v1'},async()=>{
  Atomics.add(sync,0,1);Atomics.notify(sync,0);
  for(let seen=Atomics.load(sync,0);seen<2;seen=Atomics.load(sync,0)){
   if(Atomics.wait(sync,0,seen,5000)==='timed-out')throw Error('audit barrier timeout');
  }
  return Response.json(data);
 },()=>new Date(at));
 parentPort.postMessage(await r.json());
}finally{sql.close();}
