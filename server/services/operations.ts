import {telemetry} from '../telemetry.ts';
import {queryOne,withConnection} from '../db.ts';

type Worker='dispatch'|'safety';
const workers:Record<Worker,{lastSuccess:number|null;failures:number}>={
  dispatch:{lastSuccess:null,failures:0},safety:{lastSuccess:null,failures:0},
};
export function recordSweep(worker:Worker,ok:boolean){
  if(ok) {workers[worker].lastSuccess=Date.now(); workers[worker].failures=0;}
  else workers[worker].failures++;
}
export async function operations(){
  const counts=await withConnection(c=>queryOne(c,`SELECT
    (SELECT COUNT(*) FROM visit_escalations WHERE status='OPEN') openAlerts,
    (SELECT COUNT(*) FROM visit_escalations WHERE status='ACKNOWLEDGED') awaitingResolution,
    (SELECT COUNT(*) FROM visit_dispatch_attempts WHERE outcome='pending' AND expires_at<NOW()) expiredOffers,
    (SELECT COUNT(*) FROM checkout_intents WHERE booking_id IS NULL AND package_id IS NULL AND payment_id IS NOT NULL AND refunded_paise<amount_paise) unlinkedPayments,
    (SELECT COUNT(*) FROM finance_actions WHERE state IN ('SUBMITTING','UNCERTAIN','PENDING')) pendingActions,
    (SELECT COUNT(*) FROM checkout_reservations WHERE state='UNCERTAIN') uncertainOrders`,[]));
  return {counts,workers,telemetry:telemetry(),uptimeSeconds:Math.floor(process.uptime()),timestamp:new Date().toISOString()};
}
