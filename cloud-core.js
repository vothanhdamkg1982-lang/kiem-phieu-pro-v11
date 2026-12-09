/* Pure domain logic, shared by cloud UI and tests. */
const KP11 = (()=>{
 const parseMarks=(text,n)=>{const raw=text.trim();const t=raw?(n<=9?raw.split(/[\s,;]+/).flatMap(x=>x.split('')):raw.split(/[\s,;]+/)):[];if(t.some(x=>!/^\d+$/.test(x)||!Number.isSafeInteger(+x)||+x<1||+x>n))throw Error('STT không hợp lệ.');return [...new Set(t.map(Number))].sort((a,b)=>a-b);};
 const isValid=(s,r)=>Array.isArray(s.marks)&&!s.reason&&s.marks.length>=1&&s.marks.length<=r.seats&&new Set(s.marks).size===s.marks.length&&s.marks.every(n=>Number.isInteger(n)&&n>=1&&n<=r.names.length);
 // Incremental accumulator, independently rebuildable from authoritative slots.
 function tally(r,slots){const a={votes:Array(r.names.length).fill(0),totalBallots:0,validCount:0,dist:{}};for(const s of slots)adjust(a,r,s,1);return a;}
 function adjust(a,r,s,sign){if(!s||s.marks===null)return;a.totalBallots+=sign;if(!isValid(s,r))return;a.validCount+=sign;for(const n of s.marks)a.votes[n-1]+=sign;const k=s.marks.length;a.dist[k]=(a.dist[k]||0)+sign;if(!a.dist[k])delete a.dist[k];}
 function fromTally(r,a){const rows=r.names.map((name,i)=>({id:i+1,stt:i+1,name,votes:a.votes[i]})).sort((a,b)=>b.votes-a.votes||a.stt-b.stt);return {rows,totalBallots:a.totalBallots,validCount:a.validCount,invalidCount:a.totalBallots-a.validCount,dist:{...a.dist}};}
 function results(r,slots){return fromTally(r,tally(r,slots));}
 const ranking=r=>r.meta?.kp11_result_mode==='ranking';
 function rules(r){if(!ranking(r))return {max:r.seats,awards:r.seats,threshold:r.mode==='party'?Math.floor(r.eligible/2)+1:1,ranking:false};const awards=Number(r.meta.kp11_awards),threshold=Number(r.meta.kp11_min_votes);if(r.mode!=='general'||!/^\d+$/.test(r.meta.kp11_awards)||!/^\d+$/.test(r.meta.kp11_min_votes)||!Number.isInteger(awards)||awards<1||awards>r.names.length||!Number.isInteger(threshold)||threshold<0||threshold>r.received)throw Error('Thiết lập xếp hạng không hợp lệ.');return {max:r.seats,awards,threshold,ranking:true};}
 function outcome(r,rows,done){const {threshold,awards,ranking}=rules(r),q=rows.filter(x=>x.votes>=threshold),cut=q[awards-1]?.votes,tie=q.length>awards&&q[awards].votes===cut,elected=q.filter((x,i)=>tie?x.votes>cut:i<awards),pending=tie?q.filter(x=>x.votes===cut):[];return{threshold,awards,ranking,elected,pending,missing:awards-elected.length,complete:done===r.received};}
 function label(x,o){return !o.complete?'Đang kiểm phiếu':o.elected.some(y=>y.id===x.id)?(o.ranking?'Đạt dự kiến':'Trúng cử dự kiến'):o.pending.some(y=>y.id===x.id)?'Bằng phiếu – chờ xử lý':x.votes<o.threshold?'Chưa đạt ngưỡng':(o.ranking?'Ngoài chỉ tiêu':'Không trúng cử');}
 const parts=(total,n)=>Array.from({length:n},(_,i)=>({from:i*Math.floor(total/n)+Math.min(i,total%n)+1,to:(i+1)*Math.floor(total/n)+Math.min(i+1,total%n)}));
 return {parseMarks,isValid,results,outcome,label,parts,rules,ranking,tally,adjust,fromTally};
})();if(typeof module!=='undefined')module.exports=KP11;
