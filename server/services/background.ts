import {reconcilePayments} from './paymentReconciliation.ts';
import {processScheduledVisits} from './scheduling.ts';
import {registerJob,enqueuePeriodic,runOneJob} from './jobs.ts';
import {processSafetyQueue} from './notificationService.ts';
import {processExpiredDispatches} from './dispatchService.ts';
import {operations} from './operations.ts';
import {isMysqlDisconnectError,withConnection,executeStmt} from '../db.ts';
registerJob('dispatch',async()=>{await processScheduledVisits();await processExpiredDispatches(0)});
registerJob('safety',async()=>{if(!await processSafetyQueue())throw Error('Delivery deferred')});
registerJob('metrics',async()=>{
 const data=await operations();
 await withConnection(async c=>{
  await executeStmt(c,'INSERT INTO metric_snapshots(data) VALUES(?)',[JSON.stringify(data)]);
  await executeStmt(c,'DELETE FROM metric_snapshots WHERE measured_at<NOW()-INTERVAL 30 DAY');
  await executeStmt(c,"DELETE FROM background_jobs WHERE interval_seconds=0 AND state='DONE' AND updated_at<NOW()-INTERVAL 7 DAY");
 });
});
registerJob('payments',reconcilePayments);

const DB_NOT_READY_CODES=new Set(['ER_NO_SUCH_TABLE','ER_BAD_DB_ERROR','ER_ACCESS_DENIED_ERROR','ER_DBACCESS_DENIED_ERROR']);
function getErrorCode(err:unknown):string{
 if(!err||typeof err!=='object')return 'UNKNOWN';
 const code=(err as {code?:unknown}).code;
 return typeof code==='string'&&code?code:'UNKNOWN';
}
function isDbNotReady(err:unknown):boolean{
 return isMysqlDisconnectError(err)||DB_NOT_READY_CODES.has(getErrorCode(err));
}

let initialized=false,initializing:Promise<void>|undefined,stopped=false;
let consecutiveFailures=0,nextRetryAt=0,lastLoggedError='';
const active=new Set<Promise<unknown>>();

function recordFailure(event:'background_cycle_failed'|'background_job_failed',err:unknown){
 consecutiveFailures+=1;
 const delayMs=Math.min(60000,5000*2**Math.min(consecutiveFailures-1,4));
 nextRetryAt=Date.now()+delayMs;
 const code=getErrorCode(err);
 if(isDbNotReady(err)){
  const key=`db:${code}`;
  if(lastLoggedError!==key){
   lastLoggedError=key;
   console.warn(JSON.stringify({event:'background_jobs_paused',reason:'database_unavailable',code,retryInMs:delayMs}));
  }
  return;
 }
 if(lastLoggedError!==`${event}:${code}`){
  lastLoggedError=`${event}:${code}`;
  console.warn(JSON.stringify({event,code,retryInMs:delayMs}));
 }
}

function recordSuccess(){
 consecutiveFailures=0;
 nextRetryAt=0;
 lastLoggedError='';
}

export async function backgroundCycle(){
 if(stopped||Date.now()<nextRetryAt)return;
 try{
  if(!initialized){
   initializing??=(async()=>{
    for(const [kind,interval] of [['dispatch',3],['safety',3],['payments',30],['metrics',60]] as const)await enqueuePeriodic(kind,interval);
    initialized=true;
   })().finally(()=>{initializing=undefined});
   await initializing;
   recordSuccess();
  }
  // A slow gateway occupies one slot. Dispatch and safety remain runnable on the next tick.
  while(!stopped&&active.size<4&&Date.now()>=nextRetryAt){
   const task=runOneJob()
    .then(()=>{if(consecutiveFailures>0)recordSuccess();})
    .catch((err)=>{recordFailure('background_job_failed',err);})
    .finally(()=>active.delete(task));
   active.add(task);
  }
 }catch(err){
  recordFailure('background_cycle_failed',err);
 }
}
export async function stopBackground(){stopped=true;await initializing;await Promise.allSettled([...active]);}
