// Preserve the source of closure. Closing a visit is not a provider attestation.
export function closeProcedures(items:any[]) {
  return items.map(item => ['pending','in_progress',''].includes(String(item?.status??'').toLowerCase().replace(/ /g,'_'))
    ? {...item,status:'completed',completionSource:'visit_closure'} : item);
}
