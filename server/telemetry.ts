const buckets=[10,50,100,500,1000,5000,30000];
const series=new Map<string,{count:number;failed:number;totalMs:number;buckets:number[]}>();
export async function measure<T>(name:string,fn:()=>Promise<T>):Promise<T>{
 const started=performance.now();let failed=false;
 try{return await fn();}catch(error){failed=true;throw error;}finally{
  const value=series.get(name)??{count:0,failed:0,totalMs:0,buckets:buckets.map(()=>0)};
  const ms=performance.now()-started;value.count++;value.totalMs+=ms;if(failed)value.failed++;
  buckets.forEach((limit,i)=>{if(ms<=limit)value.buckets[i]++});series.set(name,value);
 }
}
export function telemetry(){return Object.fromEntries([...series].map(([name,value])=>[name,{...value,meanMs:value.count?value.totalMs/value.count:0,limitsMs:buckets}]));}
