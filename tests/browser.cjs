const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const root=process.env.TEST_URL || 'http://127.0.0.1:4174';
const at=Date.parse('2026-12-15T18:00:00Z');
const owner={uid:'max',email:'maxbye@gmail.com',emailVerified:true};
const modules={
 'firebase-app.js':'export const initializeApp=()=>({});',
 'firebase-auth.js':`export const getAuth=()=>window.testAuth;
 export class GoogleAuthProvider{setCustomParameters(){}}
 export const onAuthStateChanged=(_,fn)=>{window.testAuthChanged=fn;queueMicrotask(()=>fn(window.testAuth.currentUser));};
 export const signInWithPopup=async()=>{window.testAuth.currentUser=${JSON.stringify(owner)};await window.testAuthChanged(window.testAuth.currentUser);};
 export const signOut=async()=>{window.testAuth.currentUser=null;await window.testAuthChanged(null);};`,
 'firebase-firestore.js':`export const getFirestore=()=>({}),doc=(_,a,b)=>[a,b],serverTimestamp=()=>0,deleteField=()=>({deleteField:true});
 export const setDoc=()=>{throw Error('Unexpected setDoc');};
 const snapshot=async ref=>{const result=await window.testRead(ref);if(result.denied)throw {code:'permission-denied'};return {data:()=>result.data,version:result.version,metadata:{fromCache:false,hasPendingWrites:false}};};
 export const getDocFromServer=snapshot;
 const callbacks=new Map();window.testRefresh=async()=>{for(const [ref,fn]of callbacks)fn(await snapshot(ref));};
 export const onSnapshot=(ref,opts,fn,onError)=>{
  callbacks.set(ref,fn);
  snapshot(ref).then(value=>{if(callbacks.has(ref))fn(value);},error=>{if(callbacks.has(ref))onError(error);});
  return()=>callbacks.delete(ref);
 };
 export const runTransaction=async(_,fn)=>{for(let attempt=0;attempt<10;attempt++){let saved,patch,ref;await fn({get:async target=>{ref=target;saved=await snapshot(target);return saved;},set:(target,value)=>{ref=target;patch=value;},update:()=>{}});if(!patch)return;const result=await window.testCommit({version:saved.version,patch,ref});if(result.denied)throw {code:'permission-denied'};if(result.saved)return;}throw Error('Conflict');};`
};
const merge=(a,b)=>{for(const[k,v]of Object.entries(b)){if(v?.deleteField===true)delete a[k];else if(v&&typeof v==='object'&&!Array.isArray(v))a[k]=merge(a[k]||{},v);else a[k]=v;}return a;};
function database(){return {data:{stamps:{kanji:{'2026-12-15':true}},dailyCounts:{'2026-12-15':{kanji:8}},capsules:{bestStreak:7}},version:0,writes:0,denied:false,failConfirmation:false,denyReadOnce:false};}
async function setup(browser,db,{user=owner,weatherFails=false,path='/solar/',timezone='America/New_York'}={}){
 const context=await browser.newContext({viewport:{width:390,height:844},timezoneId:timezone});
 const weatherRequests=[];
 await context.exposeBinding('testRead',(_,[collection,id])=>{
  if(db.denyReadOnce){db.denyReadOnce=false;return {denied:true};}
  return {data:collection==='sharedTodos'?{items:[]}:id==='diary'?{}:structuredClone(db.data),version:db.version};
 });
 await context.exposeBinding('testCommit',(_,{version,patch})=>{
  if(db.denied)return {denied:true};if(version!==db.version)return {saved:false};
  merge(db.data,structuredClone(patch));db.version++;db.writes++;
  if(db.failConfirmation){db.failConfirmation=false;db.denyReadOnce=true;}
  return {saved:true};
 });
 await context.addInitScript(user=>window.testAuth={currentUser:user},user);
 await context.route('https://www.gstatic.com/firebasejs/**',r=>r.fulfill({contentType:'text/javascript',body:modules[r.request().url().split('/').pop()]||''}));
 await context.route('https://api.open-meteo.com/**',r=>{
  weatherRequests.push(new URL(r.request().url()).searchParams);
  return weatherFails?r.fulfill({status:503,body:'Unavailable'}):r.fulfill({contentType:'application/json',body:JSON.stringify({current:{time:at/1000,interval:900,temperature_2m:15.5,weather_code:63,cloud_cover:100,precipitation:.9}})});
 });
 const page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.clock.setFixedTime(new Date(at));
 await page.goto(root+path,{waitUntil:'domcontentloaded'});
 if(path==='/solar/')await page.waitForFunction(()=>document.querySelector('#save-session').textContent!=='Connecting…'&&document.querySelector('#cloud-status').textContent!=='Connecting…');
 return {page,context,errors,weatherRequests};
}
async function fillSession(page, percent, minutes = 120) {
 await page.fill('#charge', String(percent));
 const start = new Date(Date.UTC(2026, 11, 15, 13, -minutes));
 await page.fill('#start-time', start.toISOString().slice(11, 16));
 await page.fill('#finish-time', '13:00');
}
async function submit(page, percent, minutes) {
 await fillSession(page, percent, minutes);
 await page.click('#save-session');
 await page.waitForFunction(()=>document.querySelector('#save-status').textContent==='Saved to calendar.');
}
(async()=>{
 const browser=await chromium.launch({headless:true});fs.mkdirSync('.checks',{recursive:true});
 try{
  const db=database(),app=await setup(browser,db),p=app.page;
  await p.waitForFunction(()=>document.querySelector('#weather-condition').textContent==='Overcast · Rain');
  assert.equal(await p.locator('#weather-title').textContent(),'Cape Town, South Africa');
  assert.equal(await p.locator('#weather-time').textContent(),'Updated 20:00 SAST');
  assert.equal(app.weatherRequests[0].get('latitude'),'-33.9249');
  assert.equal(app.weatherRequests[0].get('longitude'),'18.4241');
  assert.equal(app.weatherRequests[0].get('timezone'),'Africa/Johannesburg');
  assert.match(await p.locator('#weather-detail').textContent(),/100% cloud/);assert.equal(db.writes,0);
  await fillSession(p, 20, 0);
  await p.click('#save-session');
  assert.equal(db.writes, 0);
  assert.match(await p.locator('#finish-time').evaluate(n=>n.validationMessage), /exposure/);
  const description='Panel flat on the patio';
  await p.fill('#description',` ${description} `);
  await submit(p,20);
  assert.equal(db.writes,1);assert.equal(db.data.dailyCounts['2026-12-15'].solarMinutes,120);
  assert.equal(db.data.dailyCounts['2026-12-15'].solarPercent,20);
  const [saved] = Object.values(db.data.solarSessions);
  assert.equal(saved.weather.cloud, 100);
  assert.equal(saved.description,description);
  assert.equal(await p.locator('#sessions li p').textContent(),description);
  assert.equal(await p.locator('#description').inputValue(),'');
  assert.equal(saved.startedAt, Date.parse('2026-12-15T16:00:00Z'));
  assert.equal(saved.completedAt, at);
  assert.equal(await p.locator('#sessions li span').textContent(), '11:00 AM–1:00 PM');
  assert.equal(db.data.dailyCounts['2026-12-15'].kanji,8);assert.equal(db.data.capsules.bestStreak,7);
  const other=await setup(browser,db);
  await submit(other.page,15,30);await p.evaluate(()=>window.testRefresh());
  assert.equal(await p.locator('#today-charge').textContent(),'35%');assert.match(await p.locator('#today-duration').textContent(),/2 h 30 min · 2 sessions/);
  // Concurrent writes from different devices must both survive transaction retries.
  await Promise.all([submit(p,80,60),submit(other.page,10,30)]);
  assert.equal(db.data.dailyCounts['2026-12-15'].solarPercent,125);assert.equal(db.data.dailyCounts['2026-12-15'].solarSessions,4);
  for(const width of [320,390,768,1280]){
   await p.setViewportSize({width,height:844});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   assert.equal(await p.locator('#charge').getAttribute('inputmode'),'numeric');
   assert.ok((await p.locator('#save-session').boundingBox()).height>=48);
  }
  await p.setViewportSize({width:390,height:844});await p.screenshot({path:'.checks/solar-mobile.png',fullPage:true});
  await p.reload();await p.waitForFunction(()=>document.querySelector('#today-charge').textContent==='125%');assert.equal(db.writes,4);
  assert.equal(await p.locator('#sessions li p').textContent(),description);
  const cal=await setup(browser,db,{user:null,path:'/cal/'}),c=cal.page,cell=c.locator('[data-date="2026-12-15"]');
  await cell.locator('.stamp-solar').waitFor();
  assert.equal(await cell.locator('.stamp-solar').count(),1);assert.match(await cell.getAttribute('aria-label'),/125% charge · 4 h/);
  assert.equal(await cell.locator('.stamp-detail').count(),0);
  const todoBox=await c.getByRole('link',{name:'Todos',exact:true}).boundingBox(),solarBox=await c.getByRole('link',{name:'Solar',exact:true}).boundingBox();
  assert.equal(todoBox.y,solarBox.y);assert.ok(solarBox.x>todoBox.x);
  await c.click('#week-view');assert.match(await cell.textContent(),/125% charge · 4 h/);
  await cell.locator('.journal-day').click();assert.match(await c.locator('#journal-stamps').textContent(),/125% charge · 4 h/);
  await c.click('#journal-close');await c.screenshot({path:'.checks/solar-calendar-mobile.png',fullPage:true});
  assert.equal(await c.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.deepEqual([...app.errors,...other.errors,...cal.errors],[]);
  await app.context.close();await other.context.close();await cal.context.close();
  console.log('PASS: mobile form, weather snapshot, cumulative sessions above 100%, concurrent devices, reload, preserved stamps/counts/capsules, calendar month/week/day and shortcut placement.');

  const travelDb=database();
  travelDb.data.solarSessions={previous:{id:'previous',date:'2026-12-14',completedAt:at-86400_000,percent:10,minutes:20}};
  const travel=await setup(browser,travelDb,{timezone:'Africa/Johannesburg'});
  assert.equal(await travel.page.locator('#session-date').inputValue(),'2026-12-14');
  assert.equal(await travel.page.locator('#today-charge').textContent(),'10%');
  await travel.page.fill('#charge','25');
  await travel.page.fill('#start-time','18:00');
  await travel.page.fill('#finish-time','19:00');
  await travel.page.click('#save-session');
  await travel.page.waitForFunction(()=>document.querySelector('#save-status').textContent==='Saved to calendar.');
  const newSession=Object.values(travelDb.data.solarSessions).find(item=>item.id!=='previous');
  assert.equal(newSession.completedAt,Date.parse('2026-12-15T17:00:00Z'));
  assert.equal(await travel.page.locator('#session-date').inputValue(),'2026-12-15');
  assert.equal(await travel.page.locator('#today-charge').textContent(),'25%');
  await travel.page.fill('#session-date','2026-12-14');
  assert.equal(await travel.page.locator('#today-charge').textContent(),'10%');
  await travel.page.fill('#session-date','2026-12-15');
  await travel.page.getByRole('button',{name:'Edit',exact:true}).click();
  assert.equal(await travel.page.locator('#edit-finish').inputValue(),'19:00');
  await travel.page.fill('#edit-description','Tilted on the patio');
  await travel.page.fill('#edit-charge','35');
  await travel.page.fill('#edit-date','2026-12-14');
  await travel.page.getByRole('button',{name:'Save changes'}).click();
  await travel.page.getByText('Session updated.',{exact:true}).waitFor();
  assert.equal(await travel.page.locator('#session-date').inputValue(),'2026-12-14');
  await travel.page.getByText('Tilted on the patio',{exact:true}).waitFor();
  assert.equal(travelDb.data.dailyCounts['2026-12-14'].solarPercent,45);
  assert.equal(travelDb.data.dailyCounts['2026-12-15'].solarSessions,0);
  assert.equal(travelDb.data.stamps.solar['2026-12-15'],undefined);
  assert.equal(travelDb.data.dailyCounts['2026-12-15'].kanji,8);
  await travel.page.reload();
  const revised = travel.page.locator('#sessions li').filter({hasText:'Tilted on the patio'});
  await revised.getByRole('button',{name:'Delete'}).waitFor();
  travel.page.once('dialog',dialog=>dialog.dismiss());
  await revised.getByRole('button',{name:'Delete'}).click();
  assert.equal(travelDb.data.dailyCounts['2026-12-14'].solarSessions,2);
  travel.page.once('dialog',dialog=>dialog.accept());
  await revised.getByRole('button',{name:'Delete'}).click();
  await travel.page.getByText('Session deleted.',{exact:true}).waitFor();
  assert.equal(travelDb.data.solarSessions[newSession.id],undefined);
  assert.equal(travelDb.data.dailyCounts['2026-12-14'].solarPercent,10);
  await travel.context.close();
  console.log('PASS: a Cape Town session appears on its local finish date and earlier sessions remain visible.');

  const failed=database(),retry=await setup(browser,failed);failed.denied=true;
  await retry.page.fill('#description','Panel tilted toward the sun');
  await fillSession(retry.page, 20);await retry.page.click('#save-session');
  await retry.page.waitForFunction(()=>document.querySelector('#save-session').textContent==='Retry session');
  assert.equal(failed.writes,0);assert.equal(await retry.page.locator('#today-charge').textContent(),'0%');
  assert.ok(await retry.page.evaluate(()=>localStorage.getItem('solar-pending-session-v1')));
  await retry.page.reload();
  await retry.page.waitForFunction(()=>document.querySelector('#save-session').textContent==='Retry session');
  assert.equal(await retry.page.locator('#description').inputValue(),'Panel tilted toward the sun');
  failed.denied=false;await retry.page.click('#save-session');await retry.page.waitForFunction(()=>document.querySelector('#save-status').textContent==='Saved to calendar.');
  assert.equal(failed.writes,1);
  assert.equal(Object.values(failed.data.solarSessions)[0].description,'Panel tilted toward the sun');
  await retry.context.close();

  const ambiguous=database();ambiguous.failConfirmation=true;
  const recovered=await setup(browser,ambiguous);await fillSession(recovered.page, 20);await recovered.page.click('#save-session');
  await recovered.page.waitForFunction(()=>document.querySelector('#save-session').textContent==='Retry session');assert.equal(ambiguous.writes,1);
  await recovered.page.reload();await recovered.page.waitForFunction(()=>document.querySelector('#save-status').textContent==='Saved to calendar.');
  assert.equal(ambiguous.writes,1);assert.equal(ambiguous.data.dailyCounts['2026-12-15'].solarPercent,20);
  assert.equal(await recovered.page.evaluate(()=>localStorage.getItem('solar-pending-session-v1')),null);await recovered.context.close();
  console.log('PASS: denied writes preserve the pending form, ambiguous confirmations survive reload, and retry never duplicates a saved session.');

  const signedOut=database(),guest=await setup(browser,signedOut,{user:null,weatherFails:true});
  await guest.page.waitForFunction(()=>document.querySelector('#weather-condition').textContent==='Weather unavailable');
  assert.equal(signedOut.writes,0);assert.equal(await guest.page.locator('#save-session').textContent(),'Sign in to save');
  await submit(guest.page,0,30);assert.equal(signedOut.writes,1);assert.equal(Object.values(signedOut.data.solarSessions)[0].weather,null);
  await guest.context.setOffline(true);assert.equal(await guest.page.locator('#save-session').isDisabled(),true);
  assert.equal(signedOut.data.stamps.solar['2026-12-15'],true);assert.deepEqual(guest.errors,[]);await guest.context.close();
  console.log('PASS: sign-in preserves typed values, weather failures do not block logging, zero-gain sessions stamp, and offline submissions are blocked.');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
