import type {ProviderSubRoute} from '../types/carex';
export type ProviderTab='provider-home'|'provider-visits'|'provider-earnings'|'provider-portal'|'provider-notifications';
const subRoutes:ProviderSubRoute[]=['credentials','services','availability','bank-details','feedback'];
export function parseProviderRoute(pathname:string):{tab:ProviderTab;subView:ProviderSubRoute|null}|null{
 const path=pathname.replace(/\/+$/,'');
 if(path==='/provider'||path==='/provider/home')return {tab:'provider-home',subView:null};
 if(['/provider/active-visit','/provider/visits'].includes(path))return {tab:'provider-visits',subView:null};
 if(path==='/provider/earnings')return {tab:'provider-earnings',subView:null};
 if(path==='/provider/notifications')return {tab:'provider-notifications',subView:null};
 if(['/provider/profile','/provider/my-profile'].includes(path))return {tab:'provider-portal',subView:null};
 for(const prefix of ['/provider/profile/','/provider/my-profile/'])if(path.startsWith(prefix)){
  const sub=path.slice(prefix.length) as ProviderSubRoute;
  return {tab:'provider-portal',subView:subRoutes.includes(sub)?sub:null};
 }
 return null;
}
export function buildProviderPath(tab:string,subView:ProviderSubRoute|null):string|null{
 switch(tab){
  case 'provider-home':return '/provider/home';
  case 'provider-active-visit':case 'provider-visits':return '/provider/visits';
  case 'provider-earnings':return '/provider/earnings';
  case 'provider-notifications':return '/provider/notifications';
  case 'provider-portal':return subView?'/provider/profile/'+subView:'/provider/profile';
  default:return null;
 }
}
