// Offline pagination contract: current use case, synthetic rows, no DB/PG/AI.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ts = require('typescript');
function load(file, deps = {}) {
  const module = { exports: {} };
  const source = file === 'usecases/GetFortunePaymentsUseCase.ts' && process.env.HISTORY_SOURCE
    ? process.env.HISTORY_SOURCE : path.join(__dirname, '../src', file);
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(source, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText, { module, exports: module.exports, require: name => {
    if (!(name in deps)) throw Error(`Unexpected dependency: ${name}`);
    return deps[name];
  }, console: { log() {}, warn() {}, error() {} }, Date });
  return module.exports;
}
const types = load('types/fortune.ts');
const recovery = load('utils/paymentRecovery.ts', { '../types/fortune': types });
const statuses = Object.fromEntries(['PAID','PENDING','COMPLETED','FAILED','CANCELLED','USER_CANCELLED','REFUNDED'].map(value=>[value,value]));
const classification = load('utils/paymentHistoryClassification.ts', { '../types/fortune': types });
const historyModule = load('usecases/GetFortunePaymentsUseCase.ts', {
  '@prisma/client': { PaymentStatus: statuses }, '../types/fortune': types, '../utils/paymentRecovery': recovery, '../utils/paymentHistoryClassification': classification,
});
const { GetFortunePaymentsUseCase } = historyModule;
function fixture() {
  const rows = Array.from({length:47}, (_,index)=>{
    const mode=index%2===0?'DOCUMENT':'CHAT', category=mode==='DOCUMENT'?'SAJU':'LOVE';
    const id=`order-${String(index).padStart(3,'0')}`;
    return { id, userId:'owner', amount:900, merchantUid:`MERCHANT-${index}`, orderName:'synthetic', status:'PAID', createdAt:new Date('2026-12-05T00:00:00Z'), metadata:{ category, mode }, expectedMode:mode, expectedCategory:category, payment:{id:`payment-${index}`,status:'COMPLETED',paidAt:new Date()} };
  });
  const sessions=[],details=[];
  const match=where=>row=>row.userId===where.userId && row.amount>0 && (!where.status || row.status===where.status) && (!where.payment?.status || row.payment?.status===where.payment.status) && (!where.id?.in || where.id.in.includes(row.id));
  const sorted=values=>[...values].sort((a,b)=>b.createdAt-a.createdAt || b.id.localeCompare(a.id));
  const db={
    order:{
      findFirst:jest.fn(async ({where})=>rows.find(row=>row.id===where.id&&row.userId===where.userId)||null),
      count:jest.fn(async ({where})=>rows.filter(match(where)).length),
      findMany:jest.fn(async query=>{
        const found=rows.filter(match(query.where));
        if(query.select)return found.map(row=>({id:row.id,metadata:row.metadata,payment:row.payment?{id:row.payment.id}:null}));
        return sorted(found).slice(query.skip,query.skip+query.take);
      }),
    },
    fortuneSession:{
      findMany:jest.fn(async ({where})=>sessions.filter(session=>where.id.in.includes(session.id))),
      findUnique:jest.fn(async ({where})=>sessions.find(session=>session.id===where.id)||null),
    },
    paymentDetail:{
      findMany:jest.fn(async query=>query.where ? details.filter(detail=>query.where.paymentId.in.includes(detail.paymentId)).map(detail=>({...detail,session:sessions.find(session=>session.id===detail.sessionId)||null})).sort((a,b)=>a.id.localeCompare(b.id)) : details.map(detail=>({paymentId:detail.paymentId}))),
      findFirst:jest.fn(async ({where})=>{const detail=details.filter(item=>item.paymentId===where.paymentId).sort((a,b)=>a.id.localeCompare(b.id))[0];return detail?{...detail,session:sessions.find(session=>session.id===detail.sessionId)||null}:null;}),
    },
    documentResult:{findUnique:jest.fn(async ()=>null)},
  };
  const tokens={sign:jest.fn(()=> 'synthetic-token')};
  const useCase=new GetFortunePaymentsUseCase(db,tokens);
  const expected=(filter={})=>sorted(rows.filter(row=>row.userId==='owner'&&row.amount>0&&(!filter.mode||row.expectedMode===filter.mode)&&(!filter.category||row.expectedCategory===filter.category)&&(!filter.status|| (filter.status==='PENDING'||filter.status==='FAILED' ? row.payment.status===filter.status : row.status===filter.status))));
  return {rows,sessions,details,db,tokens,useCase,expected};
}
async function assertPages(f,filter,limit=7) {
  const expected=f.expected(filter), pages=Math.ceil(expected.length/limit), seen=[];
  for(let page=1;page<=pages+1;page++) {
    const result=await f.useCase.execute({userId:'owner',limit,page,...filter});
    expect(result.total).toBe(expected.length);expect(result.totalPages).toBe(pages);
    expect(result.items.map(item=>item.id)).toEqual(expected.slice((page-1)*limit,page*limit).map(item=>item.id));
    seen.push(...result.items.map(item=>item.id));
  }
  expect(seen).toEqual(expected.map(item=>item.id));expect(new Set(seen).size).toBe(seen.length);
}
describe('history filter before count and pagination',()=>{
  test.each([{mode:'DOCUMENT'},{mode:'CHAT'},{category:'SAJU'},{mode:'CHAT',category:'LOVE'}])('mixed pages are complete, unique and counted: %j',async filter=>{await assertPages(fixture(),filter);});
  test('no filter keeps one paginated order query without classification/session batches',async()=>{
    const f=fixture();await assertPages(f,{},20);
    expect(f.db.order.findMany.mock.calls.every(([query])=>query.include&&!query.select)).toBe(true);
    expect(f.db.fortuneSession.findMany).not.toHaveBeenCalled();
    expect(f.db.paymentDetail.findMany.mock.calls.every(([query])=>!query.where)).toBe(true);
  });
  test('metadata session wins, missing session falls back to detail session, then metadata',async()=>{
    const f=fixture();
    f.sessions.push({id:'actual',mode:'CHAT',category:'DREAM'},{id:'detail',mode:'DOCUMENT',category:'MONEY'});
    Object.assign(f.rows[0],{metadata:{sessionId:'actual',mode:'DOCUMENT',category:'SAJU'},expectedMode:'CHAT',expectedCategory:'DREAM'});
    f.details.push({id:'d0',paymentId:f.rows[0].payment.id,sessionId:'detail'});
    Object.assign(f.rows[1],{metadata:{sessionId:'missing',mode:'CHAT',category:'LOVE'},expectedMode:'DOCUMENT',expectedCategory:'MONEY'});
    f.details.push({id:'d1',paymentId:f.rows[1].payment.id,sessionId:'detail'});
    Object.assign(f.rows[2],{metadata:{sessionId:'missing',mode:'CHAT',category:'TRAVEL'},expectedMode:'CHAT',expectedCategory:'TRAVEL'});
    f.details.push({id:'d2',paymentId:f.rows[2].payment.id,sessionId:'missing',category:'SAJU'});
    for(const filter of [{mode:'CHAT'},{mode:'DOCUMENT'},{category:'DREAM'},{category:'MONEY'},{category:'TRAVEL'}])await assertPages(f,filter);
    const result=await f.useCase.execute({userId:'owner',category:'MONEY',limit:20});expect(result.items[0].metadata.mode).toBe('DOCUMENT');expect(result.items[0].metadata.category).toBe('MONEY');
  });
  test('product fallback classifies pending/closed unused orders, metadata explicit mode wins',async()=>{
    const f=fixture();
    for(const [index,type,mode] of [[0,'CHAT_SESSION','CHAT'],[1,'DOCUMENT_REPORT','DOCUMENT'],[2,'DOCUMENT_REPORT','CHAT']]){
      Object.assign(f.rows[index],{metadata:{productType:type,category:'SAJU',...(index===2?{mode:'CHAT'}:{})},expectedMode:mode,expectedCategory:'SAJU',status:index===1?'USER_CANCELLED':'PENDING'});
      f.rows[index].payment.status=f.rows[index].status;f.rows[index].payment.paidAt=null;
    }
    f.rows[1].metadata.checkoutClosedBeforeConfirmation=true;
    await assertPages(f,{mode:'CHAT'});await assertPages(f,{mode:'DOCUMENT'});
    for(const mode of ['CHAT','DOCUMENT']){
      const result=await f.useCase.execute({userId:'owner',mode,limit:100});
      for(const item of result.items)expect(item.metadata.mode).toBe(mode);
      const target=result.items.find(item=>item.id===f.rows[mode==='CHAT'?0:1].id);expect(target.payment.canRecheck).toBe(true);expect(target.result.canStartDocument).toBe(false);
    }
  });
  test('unknown stays in all but never leaks into known filters; detail.category is not a fallback',async()=>{
    const f=fixture();Object.assign(f.rows[0],{metadata:{},expectedMode:undefined,expectedCategory:undefined});f.details.push({id:'old',paymentId:f.rows[0].payment.id,category:'SAJU',sessionType:'DOCUMENT'});
    await assertPages(f,{});await assertPages(f,{mode:'DOCUMENT'});await assertPages(f,{category:'SAJU'});
    const empty=await f.useCase.execute({userId:'owner',mode:'DOCUMENT',category:'LOVE',limit:5});expect(empty.items).toEqual([]);expect(empty.total).toBe(0);expect(empty.totalPages).toBe(0);
  });
  test('owner/state constraints and recovery flags remain unchanged',async()=>{
    const f=fixture();f.rows[0].userId='other';f.rows[1].status='FAILED';f.rows[1].payment.status='FAILED';
    await assertPages(f,{mode:'CHAT',status:'FAILED'});
    const result=await f.useCase.execute({userId:'owner',mode:'CHAT',status:'FAILED'});expect(result.items[0].payment.canRecheck).toBe(false);expect(result.items[0].result.canStartDocument).toBe(false);
    const countWhere=f.db.order.count.mock.calls.at(-1)[0].where, pageWhere=f.db.order.findMany.mock.calls.at(-1)[0].where;expect(pageWhere).toEqual(countWhere);expect(pageWhere.userId).toBe('owner');
  });
  test('only selected page is hydrated; lightweight batches exclude document and token content',async()=>{
    const f=fixture();const result=await f.useCase.execute({userId:'owner',mode:'DOCUMENT',page:2,limit:4});expect(result.items).toHaveLength(4);
    expect(f.db.paymentDetail.findFirst).toHaveBeenCalledTimes(4);expect(f.tokens.sign).not.toHaveBeenCalled();expect(f.db.documentResult.findUnique).not.toHaveBeenCalled();
    const candidates=f.db.order.findMany.mock.calls[0][0];expect(candidates.select).toEqual({id:true,metadata:true,payment:{select:{id:true}}});
    expect(f.db.order.findMany.mock.calls[1][0].orderBy).toEqual([{createdAt:'desc'},{id:'desc'}]);
  });
});


test('list/detail use the same deterministic detail session and product-type display fallback',async()=>{
 const { GetFortunePaymentDetailUseCase }=load('usecases/GetFortunePaymentDetailUseCase.ts',{'./GetFortunePaymentsUseCase':historyModule,'../utils/paymentRecovery':recovery,'../utils/paymentHistoryClassification':classification});
 const f=fixture();f.sessions.push({id:'session-first',mode:'DOCUMENT',category:'MONEY'},{id:'session-later',mode:'CHAT',category:'LOVE'});
 f.details.push({id:'z-later',paymentId:f.rows[0].payment.id,sessionId:'session-later'},{id:'a-first',paymentId:f.rows[0].payment.id,sessionId:'session-first'});
 const list=await f.useCase.execute({userId:'owner',category:'MONEY'});const detail=await new GetFortunePaymentDetailUseCase(f.db,f.tokens).execute('owner',f.rows[0].id);
 expect(list.items[0].session.id).toBe('session-first');expect(detail.session.id).toBe('session-first');expect(list.items[0].metadata).toEqual(detail.metadata);
 expect(f.db.paymentDetail.findFirst.mock.calls.every(([query])=>JSON.stringify(query.orderBy)===JSON.stringify([{createdAt:'asc'},{id:'asc'}]))).toBe(true);
 f.rows[1].metadata={productType:'CHAT_SESSION',category:'DREAM'};
 const unused=await new GetFortunePaymentDetailUseCase(f.db,f.tokens).execute('owner',f.rows[1].id);expect(unused.metadata.mode).toBe('CHAT');
});
