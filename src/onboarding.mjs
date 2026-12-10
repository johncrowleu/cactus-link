import {fail,first,stmt} from './core/http.mjs';

// This revision changes only when the tour itself needs to be offered again.
export const GUIDE_VERSION=1;
export async function onboardingState(db,user){
  const row=await first(db,'SELECT status FROM onboarding_progress WHERE employee_id=? AND guide_version=?',user.id,GUIDE_VERSION);
  return {version:GUIDE_VERSION,status:row?.status||'new'};
}
export async function saveOnboarding(db,user,input){
  if(!input||Object.keys(input).some(k=>!['version','status'].includes(k))||input.version!==GUIDE_VERSION||!['skipped','completed'].includes(input.status))fail(422,'Некорректное состояние знакомства с Линком.');
  // A stale tab skipping a guide cannot undo completion on another device.
  await stmt(db,`INSERT INTO onboarding_progress(employee_id,guide_version,status,updated_at) VALUES (?,?,?,?)
    ON CONFLICT(employee_id,guide_version) DO UPDATE SET status=excluded.status,updated_at=excluded.updated_at
    WHERE onboarding_progress.status='skipped' AND excluded.status='completed'`,user.id,GUIDE_VERSION,input.status,Date.now()).run();
  return onboardingState(db,user);
}
