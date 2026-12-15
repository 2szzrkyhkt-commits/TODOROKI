// Keyboard-only smoke check. No links to external sites or persistent settings are activated.
// This is deliberately partial: other pages, focus contrast and assistive technology remain unverified.
export async function inspectHomeKeyboard(page) {
 const steps=[];
 const check=(condition,message)=>{if(!condition)throw new Error(message);};
 await page.keyboard.press('Tab');
 check(await page.evaluate(()=>document.activeElement?.getAttribute('href')==='#main-content'),'First Tab did not reach the skip link');
 steps.push('Tab reaches skip link');
 await page.keyboard.press('Enter');
 await page.keyboard.press('Tab');
 check(await page.evaluate(()=>!!document.activeElement?.closest('#main-content')),'Skip link did not move sequential keyboard focus into main content');
 steps.push('Enter then Tab enters main content');

 // Older builds offered a separate control. Test its keyboard contract
 // when present, without ever pressing Enter on an article or ad link.
 const button=page.locator('#news-ticker button[aria-label="テロップを一時停止"], #news-ticker button[aria-label="テロップを再生"]');
 if(await button.count()){
   for(let i=0;i<=80;i++){
     if(await page.evaluate(()=>document.activeElement?.matches('#news-ticker button[aria-label="テロップを一時停止"]')))break;
     check(i<80,'Pause button unreachable after 80 Tab presses');
     await page.keyboard.press('Tab');
   }
   await page.keyboard.press('Space');
   check(await button.getAttribute('aria-label')==='テロップを再生','Space did not pause the ticker');
   steps.push('Space pauses ticker');
   await page.keyboard.press('Enter');
   check(await button.getAttribute('aria-label')==='テロップを一時停止','Enter did not resume the ticker');
   steps.push('Enter resumes ticker');
   return {steps,scope:'Japanese homepage ticker button, not a full-site check'};
 }
 const tickerLink = await page.evaluate(() =>
   document.activeElement?.matches('#news-ticker .news-ticker-group:not([aria-hidden]) a:focus-visible'));
 check(tickerLink, 'Tab did not reach a visible original ticker link');
 steps.push('Tab reaches an original ticker link');
 return {steps,scope:'Japanese homepage skip-link and ticker link focus'};
}
