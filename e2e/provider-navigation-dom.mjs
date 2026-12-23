import {JSDOM} from 'jsdom';import assert from 'node:assert/strict';import {setTimeout as wait} from 'node:timers/promises';
import {navigationBundle,navigationResponse} from './provider-navigation-fixture.mjs';
const js=await navigationBundle();
async function until(fn){for(let i=0;i<150;i++){const found=fn();if(found)return found;await wait(20)}throw Error('Navigation UI state not reached')}
const {window:w}=new JSDOM('<div id="root"></div>',{url:'https://fixture.test/provider/active-visit',runScripts:'outside-only'});
w.scrollTo=()=>{};w.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
w.fetch=async(url)=>Response.json(navigationResponse(new URL(url,w.location.href).pathname+new URL(url,w.location.href).search));
w.eval(js);
try{
 await until(()=>w.document.querySelector('[data-provider-bottom-nav]'));
 const nav=w.document.querySelector('[data-provider-bottom-nav]');
 assert.equal(nav.querySelectorAll('button').length,4);
 assert.equal(Array.from(nav.querySelectorAll('button')).filter(b=>b.textContent==='My Profile').length,1);
 assert.ok(!nav.textContent.includes('Active Visit'));assert.ok(!Array.from(w.document.querySelectorAll('button')).some(b=>b.textContent==='Profile'));
 await until(()=>w.document.querySelector('[data-visit-card]'));
 assert.equal(w.document.querySelectorAll('[data-testid="provider-next-actions"]').length,0);
 const card=w.document.querySelector('[data-visit-card] > button');assert.equal(card.getAttribute('aria-expanded'),'false');card.click();
 await until(()=>w.document.querySelector('[data-testid="provider-next-actions"]'));
 assert.equal(card.getAttribute('aria-expanded'),'true');
 card.click();await until(()=>!w.document.querySelector('[data-testid="provider-next-actions"]'));
 assert.equal(card.getAttribute('aria-expanded'),'false');
 assert.equal(w.location.pathname,'/provider/visits');
 assert.ok(w.document.querySelector('[role="tablist"]').textContent.includes('Active / In Progress'));
 const completed=Array.from(w.document.querySelectorAll('[role="tab"]')).find(b=>b.textContent.startsWith('Completed'));completed.click();
 await until(()=>Array.from(w.document.querySelectorAll('[role="tab"]')).some(b=>b.textContent.startsWith('Completed')&&b.getAttribute('aria-selected')==='true'));
 assert.ok(!w.document.querySelector('[data-testid="provider-next-actions"]'));
 const historyCard=await until(()=>w.document.querySelector('[data-visit-card="visit-completed"] > button'));assert.equal(historyCard.getAttribute('aria-expanded'),'false');historyCard.click();
 await until(()=>w.document.body.textContent.includes('Completed visit · Read-only'));assert.ok(!w.document.querySelector('[data-clinical-vitals-form]'));
 Array.from(w.document.querySelectorAll('[role="tab"]')).find(b=>b.textContent.startsWith('Cancelled')).click();
 const cancelledCard=await until(()=>w.document.querySelector('[data-visit-card="visit-cancelled"] > button'));assert.equal(cancelledCard.getAttribute('aria-expanded'),'false');cancelledCard.click();
 await until(()=>w.document.body.textContent.includes('Cancelled visit · Read-only'));
 Array.from(nav.querySelectorAll('button')).find(b=>b.textContent==='My Profile').click();
 await until(()=>w.document.body.textContent.includes('Professional Credentials'));
 assert.equal(w.location.pathname,'/provider/profile');
 for(const text of ['Professional Credentials','My Services & Skills','Service Area & Shifts','Bank & Tax Details','App Feedback & Support','Logout'])assert.ok(w.document.body.textContent.includes(text),text);
 const logout=Array.from(w.document.querySelectorAll('button')).find(b=>b.textContent.includes('Logout')&&b.textContent.includes('Sign out of this device'));logout.click();
 await until(()=>w.document.body.textContent.includes('Cancel'));
 console.log('Provider navigation DOM passed: four tabs, one Visits/Profile, legacy redirect, active workspace, completed filter and retained profile controls');
}finally{w.close()}
