import {randomUUID} from 'node:crypto';
import {executeStmt,queryOne,queryAll,withTransaction,withConnection} from '../db.ts';
type Handler=(payload:Record<string,unknown>)=>Promise<void>;
const handlers=new Map<string,Handler>();
export function registerJob(kind:string,handler:Handler){if(handlers.has(kind))throw Error('Duplicate job handler');handlers.set(kind,handler);}
export async function enqueueJob(kind:string,key:string,payload:Record<string,unknown>={},delaySeconds=0){
  if(!handlers.has(kind)||!key||key.length>180)throw Error('Invalid job');
  await withConnection(c=>executeStmt(c,`INSERT IGNORE INTO background_jobs(id,kind,dedupe_key,payload,run_after)
    VALUES(?,?,?,?,TIMESTAMPADD(SECOND,?,NOW(3)))`,[randomUUID(),kind,key,JSON.stringify(payload),Math.max(0,delaySeconds)]));
}
export async function enqueuePeriodic(kind:string,interval:number){
 await enqueueJob(kind,'periodic:'+kind);
 await withConnection(c=>executeStmt(c,'UPDATE background_jobs SET interval_seconds=? WHERE dedupe_key=?',[interval,'periodic:'+kind]));
}
export async function runOneJob(){
  const job=await withTransaction(async c=>{
    // Discover without locks, then claim by primary key. A locking filesort can
    // otherwise lock the whole due queue and starve the other worker slots.
    const candidates=await queryAll(c,`SELECT id FROM background_jobs WHERE (state='READY' AND run_after<=NOW(3))
      OR (state='RUNNING' AND lease_until<NOW(3)) ORDER BY CASE kind WHEN 'safety' THEN 0 WHEN 'dispatch' THEN 1 ELSE 2 END,run_after,id LIMIT 50`);
    for(const candidate of candidates){
      const row=await queryOne(c,`SELECT * FROM background_jobs WHERE id=? AND ((state='READY' AND run_after<=NOW(3))
        OR (state='RUNNING' AND lease_until<NOW(3))) FOR UPDATE SKIP LOCKED`,[candidate.id]);
      if(!row)continue;
      if(!row.interval_seconds&&row.attempts>=row.max_attempts){await executeStmt(c,"UPDATE background_jobs SET state='DEAD',last_error='ATTEMPTS_EXHAUSTED' WHERE id=?",[row.id]);continue;}
      row.lease_token=randomUUID();
      await executeStmt(c,"UPDATE background_jobs SET state='RUNNING',lease_token=?,lease_until=NOW(3)+INTERVAL 60 SECOND,attempts=attempts+1 WHERE id=?",[row.lease_token,row.id]);
      return row;
    }
    return null;
  });
  if(!job)return false;
  const heartbeat=setInterval(()=>{void withConnection(c=>executeStmt(c,"UPDATE background_jobs SET lease_until=NOW(3)+INTERVAL 60 SECOND WHERE id=? AND lease_token=? AND state='RUNNING'",[job.id,job.lease_token])).catch(()=>{});},15000);
  heartbeat.unref();
  try{
    const handler=handlers.get(job.kind);if(!handler)throw Error('UNKNOWN_JOB');
    await handler(typeof job.payload==='string'?JSON.parse(job.payload):job.payload);
    await withConnection(c=>executeStmt(c,"UPDATE background_jobs SET state=IF(interval_seconds>0,'READY','DONE'),attempts=0,run_after=TIMESTAMPADD(SECOND,interval_seconds,NOW()),lease_until=NULL,last_error=NULL WHERE id=? AND lease_token=? AND state='RUNNING'",[job.id,job.lease_token]));
  }catch{
    await withConnection(c=>executeStmt(c,`UPDATE background_jobs SET state=IF(interval_seconds=0 AND attempts>=max_attempts,'DEAD','READY'),
      run_after=TIMESTAMPADD(SECOND,LEAST(300,POW(2,LEAST(attempts,8))*5),NOW()),lease_until=NULL,last_error='HANDLER_FAILED'
      WHERE id=? AND lease_token=? AND state='RUNNING'`,[job.id,job.lease_token]));
  }finally{clearInterval(heartbeat);}
  return true;
}
export async function jobHealth(){return withConnection(c=>queryAll(c,`SELECT state,COUNT(*) count,MIN(run_after) oldestDue FROM background_jobs GROUP BY state`));}
