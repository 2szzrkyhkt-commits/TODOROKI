import {calculateIncomeTax} from './income-tax.mjs';
const form=document.querySelector('#income-tax-form'),input=document.querySelector('#taxable-income');
const result=document.querySelector('#income-tax-result'),error=document.querySelector('#income-tax-error');
for(const el of form.querySelectorAll('input,button'))el.disabled=false;
const numberFormat=new Intl.NumberFormat(document.documentElement.lang || 'ja');
const group=numberFormat.formatToParts(1000000).find(part=>part.type==='group')?.value;
const yen=n=>'{value}円'.replace('{value}',numberFormat.format(n));
function clear(){result.hidden=true;error.textContent='';input.removeAttribute('aria-invalid');}
function show(){
 clear();
 try{
  const raw=input.value.normalize('NFKC').trim();
  const amount=group==='.' && /^\d{1,3}(?:\.\d{3})+$/.test(raw) ? raw.replaceAll('.','') : raw;
  const r=calculateIncomeTax(amount);
  document.querySelector('#taxable-rounded').textContent=yen(r.rounded);
  document.querySelector('#tax-rounding').textContent=yen(r.discarded);
  document.querySelector('#income-tax-amount').textContent=yen(r.tax);
  document.querySelector('#income-tax-formula').textContent=yen(r.rounded)+' × '+r.ratePercent+'% − '+yen(r.quickDeduction)+' ＝ '+yen(r.tax);
  result.hidden=false;
 }catch(e){input.setAttribute('aria-invalid','true');error.textContent=e.message;input.focus();}
}
form.addEventListener('submit',e=>{e.preventDefault();show();});
input.addEventListener('input',clear);
form.addEventListener('reset',clear);
document.querySelector('#income-tax-example').addEventListener('click',()=>{input.value=numberFormat.format(7000000);show();});
