import {queryAll,queryOne,type DbConnection,type DbRow} from '../db.ts';

const levels=['junior','experienced','specialist'];
export function coversSkills(required:DbRow[], skills:DbRow[], licensed:boolean) {
  return required.every(req => {
    const minimum=levels.indexOf(req.minimum_proficiency);
    return minimum>=0 && (!Number(req.requires_license_verification) || licensed) &&
      skills.some(skill=>skill.skill_id===req.skill_id && Number(skill.is_verified)===1 &&
        levels.indexOf(skill.proficiency_level)>=minimum);
  });
}

export function requiredSkills(conn:DbConnection,ids:string[]) {
  if(!ids.length) return Promise.resolve([]);
  return queryAll(conn,`SELECT r.skill_id,r.minimum_proficiency,c.requires_license_verification
    FROM service_required_skills r JOIN clinical_skills c ON c.id=r.skill_id
    WHERE r.service_id IN (${ids.map(()=>'?').join(',')})`,ids);
}

export function withinShift(shifts:DbRow[], now=new Date()) {
  if(!shifts.length) return true;
  const ist=new Date(now.getTime()+19800000);
  const day=(ist.getUTCDay()+6)%7;
  const time=ist.toISOString().slice(11,16);
  return shifts.some(s=>{
    if(!Number(s.is_active)) return false;
    const start=String(s.start_time).slice(0,5),end=String(s.end_time).slice(0,5);
    const today=Number(s.day_of_week)===day;
    if (start<=end) return today && time>=start && time<end;
    return (today && time>=start) || (Number(s.day_of_week)===(day+6)%7 && time<end);
  });
}

export async function eligibleForServices(conn:DbConnection,provider:string,ids:string[],accepting=false) {
  if (!ids.length) return false;
  const row=await queryOne(conn,`SELECT p.license_expires_at,p.pause_new_requests,p.is_dispatch_eligible
    FROM providers p JOIN users u ON u.uid=p.user_id
    WHERE p.id=? AND p.verification_status='approved' AND u.account_status='active' AND u.role='provider'
    AND (p.license_expires_at IS NULL OR p.license_expires_at>=CURDATE()) FOR UPDATE`,[provider]);
  if (!row) return false;
  if(accepting && (Number(row.pause_new_requests)||!Number(row.is_dispatch_eligible)||
    !withinShift(await queryAll(conn,'SELECT * FROM provider_shifts WHERE provider_id=? FOR UPDATE',[provider])))) return false;
  const skills=await queryAll(conn,'SELECT * FROM provider_skills WHERE provider_id=? AND is_verified=1 FOR UPDATE',[provider]);
  return coversSkills(await requiredSkills(conn,ids),skills,Boolean(row.license_expires_at));
}
