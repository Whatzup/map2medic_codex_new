export function canonicalJson(value:unknown):string {
 function ordered(item:any):any{
  if(Array.isArray(item))return item.map(ordered);
  if(item&&typeof item==='object'&&!(item instanceof Date)&&!Buffer.isBuffer(item))return Object.fromEntries(Object.keys(item).sort().map(key=>[key,ordered(item[key])]));
  return item;
 }
 return JSON.stringify(ordered(value));
}
