import {test,expect} from '@playwright/test';
import {bundle,styles} from './fixture.mjs';
let js,css;
test.beforeAll(async()=>{[js,css]=await Promise.all([bundle(),styles()]);});
const visit={id:'visit',patientId:'patient',providerId:'provider',patientName:'Test patient',serviceName:'Test service',status:'in_progress',checkinOtpVerifiedAt:'2026-12-19T10:00:00Z',bookingItems:[],vitalsRecorded:{}};
async function mount(page,status,handle=()=>({items:[]})){
 await page.route('**/*',route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.origin!=='https://fixture.test')return route.abort();
  if(request.isNavigationRequest())return route.fulfill({contentType:'text/html',body:'<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>'});
  if(url.pathname==='/app.js')return route.fulfill({contentType:'text/javascript',body:js});
  if(url.pathname==='/app.css')return route.fulfill({contentType:'text/css',body:css});
  return route.fulfill({json:handle(url.pathname,request)});
 });
 await page.goto('https://fixture.test/visit?status='+status);await page.addStyleTag({url:'/app.css'});await page.addScriptTag({url:'/app.js'});
}
for(const width of [375,390])test(`next actions remain visible and tappable at ${width}px without scrolling`,async({page})=>{
 await page.setViewportSize({width,height:667});
 await mount(page,'accepted',path=>path.endsWith('/enroute')?{...visit,status:'enroute',checkinOtpVerifiedAt:null}:path.endsWith('/arrived')?{...visit,status:'arrived',checkinOtpVerifiedAt:null}:{items:[]});
 for(const name of ['Start En Route','Verify Check-in OTP']){
  const button=page.getByRole('button',{name,exact:true});await expect(button).toBeVisible();
  const box=await button.boundingBox();expect(box.y).toBeGreaterThanOrEqual(0);expect(box.y+box.height).toBeLessThanOrEqual(603);
  expect(await page.evaluate(()=>window.scrollY)).toBe(0);
  await button.click();expect(await page.evaluate(()=>window.scrollY)).toBe(0);
 }
 await expect(page.getByRole('dialog',{name:'Verify Check-in OTP',exact:true})).toBeVisible();
 await expect(page.getByRole('button',{name:'Mark Arrived',exact:true})).toHaveCount(0);
 const otp=await page.getByLabel('Patient OTP').boundingBox();expect(otp.y).toBeGreaterThanOrEqual(0);expect(otp.y+otp.height).toBeLessThan(667);
});
test('OTP proof immediately unlocks chart and autosaves entered vitals',async({page})=>{
 await page.setViewportSize({width:375,height:667});let saved;
 await mount(page,'arrived',(path,request)=>{
  if(path.endsWith('/start-service'))return {success:true,booking:visit};
  if(path.endsWith('/vitals')){saved=request.postDataJSON();return {success:true,booking:{...visit,vitalsRecorded:saved}};}
  return {items:[]};
 });
 await expect(page.getByRole('button',{name:'Open Chart',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'Verify Check-in OTP',exact:true}).click();
 await page.getByLabel('Patient OTP').fill('4827');await page.getByRole('button',{name:'Verify OTP',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Record Vitals',exact:true})).toBeVisible();
 await expect(page.locator('[data-visit-otp-dialog]')).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Open Chart',exact:true})).toHaveCount(0);
 await expect(page.getByRole('button',{name:'Confirm My Completion OTP',exact:true})).toBeVisible();
 await page.getByPlaceholder('120',{exact:true}).fill('124');await expect.poll(()=>saved?.bloodPressure).toBe('124 mmHg');
 const actions=page.getByTestId('provider-next-actions').last();const box=await actions.boundingBox();expect(box.y+box.height).toBeLessThanOrEqual(667);
});
