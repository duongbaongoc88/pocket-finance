import Papa from 'papaparse';

export const categories = ['Food & drinks','Shopping','Transport','Home & bills','Entertainment','Health','Travel','Education','Other','Salary','Freelance','Gifts'];
export const expenseCategories = categories.slice(0,9);
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
export const monthKey = (date = today()) => date.slice(0,7);
export const emptyLedger = () => ({version:1,currency:'VND',transactions:[],budgets:{}});
export const money = (value,currency='VND',compact=false) => new Intl.NumberFormat('en-US',{style:'currency',currency,maximumFractionDigits:currency==='VND'?0:2,...(compact ? {notation:'compact',maximumFractionDigits:1} : {})}).format(value);
export function totals(transactions,month) {
  const list = transactions.filter(t => t.date.startsWith(month));
  const income = list.filter(t=>t.type==='income').reduce((a,t)=>a+t.amount,0);
  const spending = list.filter(t=>t.type==='expense').reduce((a,t)=>a+t.amount,0);
  return {income,spending,balance:income-spending,rate:income ? Math.round((income-spending)/income*100):0};
}
export function byCategory(transactions,month) {
  const sums = {};
  for (const t of transactions) if(t.type==='expense' && t.date.startsWith(month)) sums[t.category]=(sums[t.category]||0)+t.amount;
  return Object.entries(sums).sort((a,b)=>b[1]-a[1]);
}
export function validDate(value,dayFirst=true) {
  let y,m,d;
  const s=String(value).trim();
  let p=s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (p) [,y,m,d]=p;
  else {p=s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/); if(!p)return null; y=p[3];m=p[dayFirst?2:1];d=p[dayFirst?1:2];}
  y=Number(y);m=Number(m);d=Number(d);
  const date=new Date(y,m-1,d);
  if(y<1900 || y>2200 || date.getFullYear()!==y || date.getMonth()!==m-1 || date.getDate()!==d)return null;
  return `${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
}
export function parseAmount(value) {
  let s=String(value??'').trim();
  if(!s)return null;
  const negative=/^\(.*\)$/.test(s);
  s=s.replace(/[₫$€£¥\s]/g,'').replace(/VND|USD|EUR|GBP/gi,'').replace(/[()]/g,'');
  if(!/^-?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?$/.test(s))return null;
  const number=Number(s.replaceAll(',',''))*(negative?-1:1);
  return Number.isFinite(number) && Math.abs(number)<=1e15 ? number:null;
}
export function readCSV(text) {
  const result=Papa.parse(text.replace(/^\uFEFF/,''),{header:true,skipEmptyLines:'greedy',transformHeader:h=>h.trim()});
  if(result.errors.length)throw new Error(`CSV could not be read: ${result.errors[0].message}`);
  if(!result.meta.fields?.length || result.meta.fields.length<2)throw new Error('Use a CSV with a header row and at least date, description, and amount (or debit/credit) columns.');
  if(result.data.length>10000)throw new Error('Import up to 10,000 rows at a time.');
  return {headers:result.meta.fields,rows:result.data};
}
export function guessMapping(headers) {
  const match=patterns=>headers.find(h=>patterns.some(p=>p.test(h.toLowerCase())))||'';
  return {date:match([/^date$/,/transaction.?date/,/booking.?date/,/ngày/]),description:match([/description/,/merchant/,/narration/,/details/,/nội dung/]),amount:match([/^amount$/,/transaction.?amount/,/số tiền/]),debit:match([/^debit$/,/withdrawal/]),credit:match([/^credit$/,/deposit/]),type:match([/^type$/]),category:match([/^category$/])};
}
export function mapRows(rows,mapping,{dayFirst=true,positiveExpenses=false}={}) {
  const valid=[],invalid=[];
  for(const [index,row] of rows.entries()) {
    const date=validDate(row[mapping.date],dayFirst);
    const description=String(row[mapping.description]??'').trim().slice(0,120);
    let amount,type;
    if(mapping.amount) {
      amount=parseAmount(row[mapping.amount]);
      const rawType=String(row[mapping.type]||'').trim().toLowerCase();
      if(rawType && !['income','expense','credit','debit'].includes(rawType)){invalid.push({row:index+2,reason:'Type must be income, expense, credit, or debit'});continue;}
      type=['income','credit'].includes(rawType)?'income':['expense','debit'].includes(rawType)?'expense':(amount<0 || positiveExpenses?'expense':'income');
    } else {
      const debit=parseAmount(row[mapping.debit]),credit=parseAmount(row[mapping.credit]);
      if(debit && credit){invalid.push({row:index+2,reason:'Both debit and credit contain an amount'});continue;}
      amount=debit || credit; type=debit?'expense':'income';
    }
    if(!date || !description || amount===null || !amount || !Number.isFinite(amount)){invalid.push({row:index+2,reason:!date?'Invalid date':!description?'Missing description':'Invalid or zero amount'});continue;}
    const rawCategory=String(row[mapping.category]??'').trim();
    const category=categories.find(c=>c.toLowerCase()===rawCategory.toLowerCase())||(type==='income'?'Salary':'Other');
    valid.push({id:crypto.randomUUID(),date,description,type,amount:Math.abs(amount),category,note:''});
  }
  return {valid,invalid};
}
export const fingerprint=t=>JSON.stringify([t.date,t.description.toLowerCase().trim(),t.amount,t.type]);
export function deduplicate(incoming,existing) {
  const seen=new Set(existing.map(fingerprint));let skipped=0;
  const added=incoming.filter(t=>{const key=fingerprint(t);if(seen.has(key)){skipped++;return false;}seen.add(key);return true;});
  return {added,skipped};
}
export function validateLedger(value) {
  if(!value || value.version!==1 || !['VND','USD','EUR','GBP'].includes(value.currency) || !Array.isArray(value.transactions) || value.transactions.length>50000 || !value.budgets || typeof value.budgets!=='object' || Array.isArray(value.budgets))throw new Error('This is not a valid Pocket backup.');
  const ids=new Set();
  const transactions=value.transactions.map(t=>{
    if(!t || typeof t.id!=='string' || ids.has(t.id) || !validDate(t.date) || !['income','expense'].includes(t.type) || typeof t.amount!=='number' || !Number.isFinite(t.amount) || t.amount<=0 || t.amount>1e15 || typeof t.description!=='string' || !t.description.trim() || t.description.length>120 || !categories.includes(t.category) || (t.note!==undefined && (typeof t.note!=='string' || t.note.length>500)))throw new Error('The backup contains an invalid transaction.');
    ids.add(t.id);return {id:t.id,date:t.date,type:t.type,amount:t.amount,description:t.description,category:t.category,note:t.note||''};
  });
  const budgets={};
  for(const [key,budget] of Object.entries(value.budgets)) {
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(key) || !budget || typeof budget!=='object' || Array.isArray(budget))throw new Error('The backup contains an invalid budget month.');
    budgets[key]={};
    for(const [category,amount] of Object.entries(budget)){if(!expenseCategories.includes(category) || typeof amount!=='number' || !Number.isFinite(amount) || amount<0 || amount>1e15)throw new Error('The backup contains an invalid budget.');budgets[key][category]=amount;}
  }
  return {version:1,currency:value.currency,transactions,budgets};
}
export function demoLedger() {
  const month=monthKey();
  const samples=[['01','Monthly salary','income',32000000,'Salary'],['02','Apartment rent','expense',8000000,'Home & bills'],['03','Grocery run','expense',865000,'Food & drinks'],['04','Grab ride','expense',85000,'Transport'],['05','Sunday coffee','expense',65000,'Food & drinks'],['06','Uniqlo essentials','expense',1299000,'Shopping'],['08','Internet & electricity','expense',1250000,'Home & bills'],['10','Dinner with friends','expense',420000,'Food & drinks'],['12','Freelance project','income',6500000,'Freelance'],['13','Bookshop visit','expense',285000,'Education'],['15','Weekly groceries','expense',740000,'Food & drinks'],['16','Cinema night','expense',240000,'Entertainment'],['18','Gym membership','expense',600000,'Health'],['19','Lunch at the office','expense',95000,'Food & drinks'],['20','Grab ride','expense',72000,'Transport'],['21','Weekend coffee','expense',78000,'Food & drinks']];
  const maxDay=Number(today().slice(-2));
  const transactions=samples.filter(([day])=>Number(day)<=maxDay).map(([day,description,type,amount,category])=>({id:crypto.randomUUID(),date:`${month}-${day}`,description,type,amount,category,note:''}));
  return {version:1,currency:'VND',transactions,budgets:{[month]:{'Food & drinks':4000000,'Shopping':2000000,'Transport':800000,'Home & bills':10000000,'Entertainment':1000000,'Health':1000000}}};
}
export function toCSV(transactions) {
  return Papa.unparse(transactions.map(t=>({date:t.date,description:t.description,amount:(t.type==='expense'?-1:1)*t.amount,type:t.type,category:t.category,note:t.note})),{escapeFormulae:true});
}
