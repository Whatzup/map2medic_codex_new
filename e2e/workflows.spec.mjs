import {test,expect} from '@playwright/test';
import {bundle} from './fixture.mjs';
let js;
test.beforeAll(async()=>{js=await bundle()});
async function mount(page,path,handle){
  await page.route('**/*',async route=>{
    const request=route.request();
    const url=new URL(request.url());
    if(url.origin!=='https://fixture.test') return route.abort();
    if(request.isNavigationRequest())return route.fulfill({contentType:'text/html',body:'<div id="root"></div>'});
    if(url.pathname==='/app.js')return route.fulfill({contentType:'text/javascript',body:js});
    return route.fulfill({json:url.pathname==='/api/checkout/drafts'?{drafts:[]}:handle(url.pathname)});
  });
  await page.goto('https://fixture.test'+path);
  await page.addScriptTag({url:'/app.js'});
}
test('recovery after reload confirms original receipt without a new gateway order',async({page})=>{
  const calls=[];
  await mount(page,'/',path=>{
    calls.push(path);
    return {pending:{receipt:'original',amount:13000,method:'upi',orderId:'order_test',resumable:true}};
  });
  await expect(page.getByText('Payment received')).toBeVisible();
  await page.reload();
  await page.addScriptTag({url:'/app.js'});
  await page.getByText('Confirm paid booking').click();
  await expect.poll(()=>page.evaluate(()=>window.confirmed)).toEqual({method:'upi',orderId:'order_test',receipt:'original'});
  expect(calls).toEqual(['/api/checkout/pending','/api/checkout/pending']);
});
test('unmatched capture requires review',async({page})=>{
  await mount(page,'/',()=>({pending:{receipt:'other',amount:13000,resumable:false}}));
  await expect(page.getByText(/could not match/)).toBeVisible();
  await expect(page.getByText('Confirm paid booking')).toHaveCount(0);
});
test('acknowledged alerts stay visible until explicitly resolved',async({page})=>{
  let status='OPEN';
  await mount(page,'/alerts',path=>{
    if(path.endsWith('/acknowledge'))status='ACKNOWLEDGED';
    if(path.endsWith('/resolve'))status='RESOLVED';
    return {items:status==='RESOLVED'?[]:[{id:1,status,canResolve:true,escalation_type:'LONE_WORKER_SOS',severity:'CRITICAL'}]};
  });
  await page.getByText('Acknowledge',{exact:true}).click();
  await page.getByLabel('Closure note for alert 1').fill('Synthetic response completed');
  page.once('dialog',dialog=>dialog.accept());
  await page.getByText('Mark resolved').click();
  await expect.poll(()=>status).toBe('RESOLVED');
  await expect(page.getByText('Safety alerts')).toHaveCount(0);
});

test('saved paid visits display original details and use their original receipt',async({page})=>{
  const draft={receipt:'saved',orderId:'order_saved',amount:13000,method:'upi',canResume:true,
    state:'CAPTURED',patientName:'Original recipient',address:'Original address',timeSlot:'Immediate',
    assignmentMode:'AUTO',medicalNotes:'Original instructions',items:[{title:'Original service',quantity:1}]};
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin!=='https://fixture.test')return route.abort();
    if(route.request().isNavigationRequest())return route.fulfill({contentType:'text/html',body:'<div id="root"></div>'});
    if(url.pathname==='/app.js')return route.fulfill({contentType:'text/javascript',body:js});
    return route.fulfill({json:{drafts:[draft]}});
  });
  await page.goto('https://fixture.test/saved');await page.addScriptTag({url:'/app.js'});
  await expect(page.getByText('Original address')).toBeVisible();
  await page.getByText('Confirm original paid visit').click();
  await expect.poll(()=>page.evaluate(()=>window.confirmed)).toEqual({method:'upi',receipt:'saved',orderId:'order_saved',resumeSaved:true});
});

test('mock payment confirms locally without loading an external gateway',async({page})=>{
  const external=[];
  page.on('request',request=>{if(new URL(request.url()).origin!=='https://fixture.test')external.push(request.url())});
  await mount(page,'/',path=>{
    if(path.endsWith('/pending'))return {pending:null};
    if(path.endsWith('/create-order'))return {mock:true,key:'',receipt:'mock-receipt',orderId:'mock_fixture',amount:13000};
    if(path.endsWith('/verify'))return {success:true,mock:true,paymentId:'pay_mock_fixture'};
    return {};
  });
  await page.getByRole('button',{name:'Pay ₹130',exact:true}).click();
  await expect(page.getByText('No money is transferred.',{exact:false})).toBeVisible();
  await page.getByRole('button',{name:'Simulate successful payment'}).click();
  await expect.poll(()=>page.evaluate(()=>window.confirmed?.mock)).toBe(true);
  expect(external).toEqual([]);
});
