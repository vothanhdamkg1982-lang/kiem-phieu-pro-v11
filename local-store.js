'use strict';
// IndexedDB v2: normalized local records. No network access. A v1 migration is atomic.
const KPLOCAL=(()=>{
 const name='KiemPhieuProUnified', stores=['roomMeta','ballotSlots','auditLog','requestLog'];let dbPromise;
 const now=()=>new Date().toISOString(),ensure=(v,m)=>{if(!v)throw Error(m)};
 const range=(id,lo=0,hi=Number.MAX_SAFE_INTEGER)=>IDBKeyRange.bound([id,lo],[id,hi]);
 function insertRoom(t,d){
  const {slots,audit,requests,...meta}=d;
  t.objectStore('roomMeta').add({...meta,auditCount:audit.length,savedCount:slots.filter(s=>s.marks!==null).length});
  for(const slot of slots)t.objectStore('ballotSlots').add({roomId:d.id,no:slot.no,slot});
  for(const entry of audit)t.objectStore('auditLog').add({roomId:d.id,no:entry.id,entry});
  for(const [request,payload] of Object.entries(requests))t.objectStore('requestLog').add({roomId:d.id,request,payload});
 }
 function open(){if(dbPromise)return dbPromise;dbPromise=new Promise((ok,bad)=>{
  const q=indexedDB.open(name,2);let migrationError;
  q.onupgradeneeded=e=>{const db=q.result,t=q.transaction;try{
   db.createObjectStore('roomMeta',{keyPath:'id'});db.createObjectStore('ballotSlots',{keyPath:['roomId','no']});db.createObjectStore('auditLog',{keyPath:['roomId','no']});db.createObjectStore('requestLog',{keyPath:['roomId','request']});
   // Preserve the old store as a pre-upgrade archive; v1 clients cannot open v2.
   if(e.oldVersion===0)db.createObjectStore('rooms',{keyPath:'id'});
   else {const c=t.objectStore('rooms').openCursor();c.onsuccess=()=>{try{const cur=c.result;if(!cur)return;const d=cur.value;ensure(d.room?.id===d.id&&Array.isArray(d.slots)&&d.slots.length===d.room.received&&d.slots.every((s,i)=>s.no===i+1)&&Array.isArray(d.audit)&&d.audit.every((a,i)=>a.id===i+1)&&d.requests&&typeof d.requests==='object','Dữ liệu V1 không đúng cấu trúc; đã hủy nâng cấp.');insertRoom(t,d);cur.continue();}catch(err){migrationError=err;t.abort();}};}
  }catch(err){migrationError=err;t.abort();}};
  q.onsuccess=()=>{const db=q.result;db.onversionchange=()=>{db.close();dbPromise=null};ok(db)};q.onerror=()=>bad(migrationError||q.error);q.onblocked=()=>{console.warn('Đóng các tab phiên bản cũ để nâng cấp IndexedDB.');};
 });dbPromise.catch(()=>{dbPromise=null});return dbPromise;}
 async function tx(mode,fn){const db=await open();return new Promise((ok,bad)=>{const t=db.transaction(stores,mode);let value,err;const fail=e=>{err=e;try{t.abort()}catch{}};const done=v=>{value=v};const get=(store,key,cb,all=false)=>{const q=all?t.objectStore(store).getAll(key):t.objectStore(store).get(key);q.onsuccess=()=>{try{cb(q.result)}catch(e){fail(e)}}};t.oncomplete=()=>ok(value);t.onabort=()=>bad(err||t.error||Error('Không lưu được dữ liệu cục bộ'));try{fn(t,get,done,fail)}catch(e){fail(e)}})}
 const audit=(d,u,op,detail,dev=null)=>d.audit.push({id:d.audit.length+1,actor:u,device:dev,action:op,detail,at:now()});
 function create(p,u){const names=p.names;ensure(Array.isArray(names)&&names.length>=1&&names.length<=500&&names.every(x=>typeof x==='string'&&x.trim()&&x.length<=200),'Danh sách 1–500 ứng viên không hợp lệ');ensure(typeof p.title==='string'&&p.title.trim()&&p.title.length<=250,'Tên cuộc bầu cử không hợp lệ');ensure(Number.isInteger(p.seats)&&p.seats>=1&&p.seats<=names.length,'Giới hạn chọn không hợp lệ');ensure(Number.isInteger(p.received)&&Number.isInteger(p.issued)&&p.received>=1&&p.issued>=p.received&&p.issued<=10000,'Phiếu thu về/phát ra không hợp lệ (tối đa 10.000)');ensure(['general','party'].includes(p.mode),'Thể thức không hợp lệ');if(p.mode==='party')ensure(Number.isInteger(p.eligible)&&p.eligible>=p.issued&&p.seats<names.length,'Thể thức trong Đảng cần danh sách có số dư và mẫu số phù hợp.');const id=crypto.randomUUID(),r={id,title:p.title.trim(),names:[...names],seats:p.seats,issued:p.issued,received:p.received,mode:p.mode,eligible:p.eligible,meta:p.meta||{},locked:false,created_at:now()};KP11.rules(r);const d={id,room:r,members:[{uid:u,label:'Trưởng ban (máy này)',role:'admin'}],slots:Array.from({length:r.received},(_,i)=>({no:i+1,assignee:u,rev:0,marks:null,reason:''})),devices:[],audit:[],requests:{}};audit(d,u,'create',{issued:r.issued,received:r.received,seats:r.seats});return d}
 function head(d){return {id:d.id,auditId:d.auditCount,locked:d.room.locked,server_time:now()}}
 function snapshot(d,u,slots,audit){return {room:d.room,members:d.members,devices:d.devices,slots:slots.map(x=>x.slot),audit:audit.map(x=>x.entry).reverse(),me:u,role:'admin',server_time:now()}}
 async function call(op,p,u,returnSnapshot=false){
  if(op==='capabilities')return {ranking:true,version:'11.2-local'};
  if(op==='list')return tx('readonly',(t,get,done)=>get('roomMeta',undefined,ds=>done(ds.filter(d=>d.members.some(m=>m.uid===u)).map(d=>({id:d.id,title:d.room.title,role:'admin',locked:d.room.locked})).reverse()),true));
  if(op==='create'){const d=create(p,u);return tx('readwrite',(t,get,done)=>{insertRoom(t,d);done({id:d.id})})}
  return tx(['snapshot','backup','audit','head'].includes(op)?'readonly':'readwrite',(t,get,done)=>get('roomMeta',p.room,d=>{
   ensure(d&&d.members.some(m=>m.uid===u),'NO_ACCESS');const r=d.room;
   if(op==='head'){done(head(d));return;}
   if(op==='audit'){get('auditLog',range(d.id),a=>done(a.map(x=>x.entry)),true);return;}
   if(op==='snapshot'||op==='backup'){get('ballotSlots',range(d.id),slots=>get('auditLog',range(d.id,op==='backup'?0:Math.max(0,d.auditCount-199)),a=>done(snapshot(d,u,slots,a)),true),true);return;}
   const record=(detail,slot=null,dev=null)=>{const priorAuditId=d.auditCount,entry={id:++d.auditCount,actor:u,device:dev,action:op,detail,at:now()};t.objectStore('auditLog').add({roomId:d.id,no:entry.id,entry});t.objectStore('roomMeta').put(d);done({ok:true,...(returnSnapshot?{delta:{roomId:d.id,priorAuditId,slot,entry,server_time:now()}}:{})});};
   if(op==='unlock'){ensure(r.locked&&typeof p.why==='string'&&p.why.trim(),'UNLOCK_REASON');r.locked=false;record({why:p.why});return;}
   if(op==='lock'){ensure(!r.locked&&d.savedCount===r.received,'INCOMPLETE');r.locked=true;record({received:r.received});return;}
   ensure(['save','edit','delete'].includes(op),'Chức năng này cần chế độ đồng bộ nhiều máy.');ensure(typeof p.request==='string'&&typeof p.device==='string','REQUEST_REQUIRED');const payload=JSON.stringify([op,p]);
   get('requestLog',[d.id,p.request],old=>{if(old){ensure(old.payload===payload,'REQUEST_CONFLICT');done({ok:true,repeat:true});return;}ensure(!r.locked,'LOCKED');
    ensure(Number.isInteger(p.no),'NOT_ASSIGNED');get('ballotSlots',[d.id,p.no],item=>{const slot=item?.slot;ensure(slot&&slot.no===p.no&&slot.assignee===u,'NOT_ASSIGNED');ensure(slot.rev===p.rev,'REV_CONFLICT');ensure((op==='save')===(slot.marks===null),'DUPLICATE_OR_NOT_SAVED');ensure(op==='save'||typeof p.why==='string'&&p.why.trim(),'REASON_REQUIRED');const before={marks:slot.marks,reason:slot.reason};let marks=null,reason='';if(op!=='delete'){ensure(Array.isArray(p.marks)&&p.marks.every(n=>Number.isInteger(n)&&n>=1&&n<=r.names.length),'STT_INVALID');marks=[...new Set(p.marks)].sort((a,b)=>a-b);reason=String(p.reason||'').trim();ensure(reason.length<=500,'REASON_INVALID');}
     Object.assign(slot,{marks,reason,rev:slot.rev+1,actor:u,device:p.device,updated_at:now()});d.savedCount+=Number(marks!==null)-Number(before.marks!==null);t.objectStore('ballotSlots').put(item);t.objectStore('requestLog').add({roomId:d.id,request:p.request,payload});record({no:slot.no,before,after:{marks,reason},why:p.why||''},slot,p.device);
    });
   });
  }));
 }
 return {call};
})();
