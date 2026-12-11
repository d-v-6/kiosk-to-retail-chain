import {expect,type Page,type Locator} from '@playwright/test'
import {applyAction,type Action} from '../../src/game-core/actions'
import type {GameConfig} from '../../src/game-core/game-config'
export const config={ownerStart:1000,openingCost:100,upgradeCost:200,purchasePrice:5,salePrice:20,cutoffHour:18,minimumDeliveryDays:1,arrivalHour:9,tradeStart:10,tradeEnd:18,startingDemand:5,storeCustomerMultiplier:2,expenses:{kiosk:[],store:[]}}
export async function setup(page:Page){await page.addInitScript(c=>{(window as Window & {__retailTestConfig?:unknown}).__retailTestConfig=c},config);await page.goto('/');await expect(page.getByTestId('owner')).toHaveText('1000')}
export async function stored(page:Page){return page.evaluate(async()=>await new Promise<any>((resolve,reject)=>{const r=indexedDB.open('retail-game');r.onerror=()=>reject(r.error);r.onsuccess=()=>{const db=r.result,tx=db.transaction(['state','entries']);const s=tx.objectStore('state').get('current'),e=tx.objectStore('entries').getAll();tx.oncomplete=()=>{resolve({...s.result,entries:e.result});db.close()};tx.onabort=()=>reject(tx.error)}}))}
export async function seed(page:Page,state:unknown){await page.evaluate(s=>new Promise<void>((resolve,reject)=>{const r=indexedDB.open('retail-game');r.onerror=()=>reject(r.error);r.onsuccess=()=>{const db=r.result,tx=db.transaction(['state','entries'],'readwrite');const {entries,...snapshot}=s as any;tx.objectStore('state').put(snapshot,'current');const journal=tx.objectStore('entries');journal.clear();for(const e of entries)journal.put(e);tx.oncomplete=()=>{db.close();resolve()};tx.onabort=()=>reject(tx.error)}}),state);await page.reload()}
export async function instrumentStorage(page:Page){await page.addInitScript(()=>{const w=window as any;w.__storageFault=false;w.__putCount=0;const put=IDBObjectStore.prototype.put;IDBObjectStore.prototype.put=function(...args:Parameters<IDBObjectStore['put']>){w.__putCount++;if(w.__storageFault)throw new DOMException('Test write failure','QuotaExceededError');return put.apply(this,args)}})}

// The controlled simulation UI was intentionally removed. Keep its historic
// economic oracles as explicit fixtures, using the retained core operation;
// player actions under test continue through the browser and real IndexedDB.
export async function prepareAction(page:Page,action:Action){
 const settings=await page.evaluate(()=>(window as Window&{__retailTestConfig?:GameConfig}).__retailTestConfig!)
 await seed(page,applyAction(await stored(page),action,settings))
}
export async function prepareLegacyRule(page:Page,hour:number,minimum:number,enabled=true){await prepareAction(page,{type:'configure-auto',hour,minimum,enabled})}

export async function tabTo(page:Page,control:Locator){await expect(control).toBeEnabled();for(let i=0;i<100;i++){if(await control.evaluate(el=>el===document.activeElement))return;await page.keyboard.press('Tab')}await expect(control).toBeFocused()}
// keyboard.press rejects Cyrillic key names. Send real Unicode key events through
// Chromium's input pipeline so Quasar Select handles its keyboard type-ahead.
export async function typeNativeOption(page:Page,text:string){const session=await page.context().newCDPSession(page);try{for(const key of text){await session.send('Input.dispatchKeyEvent',{type:'keyDown',key,text:key,unmodifiedText:key});await session.send('Input.dispatchKeyEvent',{type:'keyUp',key})}}finally{await session.detach()}}
