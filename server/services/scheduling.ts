import {withConnection,withTransaction,queryAll,queryOne,executeStmt} from '../db.ts';
import {dispatchNextProviderForVisitInDb,emitDispatchResultEvent} from './dispatchService.ts';
export async function processScheduledVisits(){
 const rows=await withConnection(c=>queryAll(c,"SELECT id FROM bookings WHERE status='scheduled' AND scheduled_start<=NOW() ORDER BY scheduled_start LIMIT 20"));
 for(const row of rows){
  const result=await withTransaction(async c=>{
   const b=await queryOne(c,'SELECT status,requested_provider_id,scheduled_start FROM bookings WHERE id=? FOR UPDATE',[row.id]);
   if(!b||b.status!=='scheduled'||new Date(b.scheduled_start).getTime()>Date.now())return null;
   await executeStmt(c,"UPDATE bookings SET status='requested' WHERE id=?",[row.id]);
   await executeStmt(c,"INSERT INTO booking_status_history(booking_id,from_status,to_status,changed_by_role,reason_notes) VALUES(?,'scheduled','requested','system','Scheduled visit due')",[row.id]);
   return dispatchNextProviderForVisitInDb(row.id,{conn:c,preferredProviderId:b.requested_provider_id||undefined});
  });
  if(result)emitDispatchResultEvent(result);
 }
}
