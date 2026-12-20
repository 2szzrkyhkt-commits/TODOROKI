import {WorkerEntrypoint,DurableObject} from 'cloudflare:workers';
import taxWorker,{tick} from './worker.mjs';
import {guardedNtaTick} from './nta.mjs';
import {TaxRunGate} from './coordinator.mjs';
import {readPublicCatalog} from './public-catalog.mjs';

export class TaxPublicFeed extends WorkerEntrypoint {
  async catalog() {
    if (arguments.length) throw new TypeError('catalog takes no arguments');
    return readPublicCatalog(this.env.TAX);
  }
}

// The only new binding is internal; every production scheduled/setup-run
// invocation uses the same class instance. No direct fallback to the core.
export class TaxTickCoordinator extends DurableObject {
  #gate;
  constructor(ctx,env){
    super(ctx,env);
    this.#gate=new TaxRunGate(ctx.storage,proof=>tick(env,{
      ntaRunner:()=>guardedNtaTick(env,{...proof,priorityRefresh:true,requireExistingState:true})
    }));
  }
  async run(){
    if(arguments.length)throw new TypeError('run takes no arguments');
    return this.#gate.run();
  }
}

export default taxWorker;
