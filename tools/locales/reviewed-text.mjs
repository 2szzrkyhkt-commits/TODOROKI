// Only reviewed text and matching brand labels in sharing titles are edited. Keep markup, scripts and URLs byte-for-byte.
const routes = new Set([
  "/en/ichimoku-basics",
  "/en/technical-analysis",
  "/es/consumer-protection-solutions",
  "/es/donchian-channels",
  "/es/furukawa-electric-5801-earnings-2026",
  "/es/inpex-1605-earnings-2026",
  "/es/interest-rate",
  "/es/murder-accountability-and-prison-labor",
  "/es/open-house-group-3288-earnings-2026",
  "/es/privacy",
  "/es/taiheiyo-cement-5233-valuation-2026-nov",
  "/pt/about",
  "/pt/accounting-materials-update",
  "/pt/accounting-postulates",
  "/pt/advantest-6857-earnings-analysis-2026",
  "/pt/agi",
  "/pt/ai-bubble-collapse-or-correction",
  "/pt/arbitrage-trading",
  "/pt/atr-basics",
  "/pt/behavioral-economics",
  "/pt/boki-evidence",
  "/pt/boki1",
  "/pt/business-list",
  "/pt/business-ma",
  "/pt/candlestick-basics",
  "/pt/cash-flow-financial-health",
  "/pt/ceo-profiles-by-industry",
  "/pt/company-comparison-method",
  "/pt/consumer-protection-solutions",
  "/pt/current-affairs",
  "/pt/data-use",
  "/pt/defense-deterrence-ryoma",
  "/pt/discounted-utility",
  "/pt/dmi-adx-basics",
  "/pt/donchian-channels",
  "/pt/economy-list",
  "/pt/editorial-policy",
  "/pt/employee-self-employed-company-owner",
  "/pt/fujikura-earnings-analysis-2026",
  "/pt/furukawa-electric-5801-earnings-2026",
  "/pt/gmo-internet-4784-valuation-2026-nov",
  "/pt/gmo-payment-gateway-3769-valuation-2026-nov",
  "/pt/government-owned-shares",
  "/pt/government-subsidies",
  "/pt/gpt-6-astra",
  "/pt/honda-7267-valuation-2026-nov",
  "/pt/human-behavior",
  "/pt/inflation",
  "/pt/inflation-asset-gap",
  "/pt/inpex-1605-earnings-2026",
  "/pt/interest-rate",
  "/pt/investment-list",
  "/pt/japan-post-6178-valuation-2026-nov",
  "/pt/jason-yamazaki-us-global-index",
  "/pt/liberal-conservative",
  "/pt/mhi-7011-earnings-analysis-2026",
  "/pt/mitsubishi-materials-5711-valuation-2026-nov",
  "/pt/monetary-policy-weekly-20261030",
  "/pt/mufg-8306-valuation-2026-nov",
  "/pt/murder-accountability-and-prison-labor",
  "/pt/oji-holdings-3861-valuation-2026-nov",
  "/pt/open-house-group-3288-earnings-2026",
  "/pt/pdf-readings/behavior-11/",
  "/pt/pdf-readings/behavior-12/",
  "/pt/pdf-readings/behavior-13/",
  "/pt/pdf-readings/behavior-14/",
  "/pt/pdf-readings/behavior-15/",
  "/pt/pdf-readings/behavior-16/",
  "/pt/pdf-readings/behavior-17/",
  "/pt/pdf-readings/behavior-18/",
  "/pt/pdf-readings/behavior-19/",
  "/pt/pdf-readings/behavior-20/",
  "/pt/php2shell",
  "/pt/politics-society",
  "/pt/privacy",
  "/pt/rakuten-group-4755-valuation-2026-nov",
  "/pt/regulatory-capture-explained",
  "/pt/renesas-earnings-analysis-2026",
  "/pt/site-map",
  "/pt/smc-6273-earnings-valuation-2026",
  "/pt/smfg-8316-valuation-2026-nov",
  "/pt/social-preferences",
  "/pt/stochastic-basics",
  "/pt/sumitomo-electric-earnings-2026",
  "/pt/taiheiyo-cement-5233-valuation-2026-nov",
  "/pt/us-equity",
  "/pt/us-pce-october-2026",
  "/pt/valuation-per-pbr",
  "/pt/volume-basics",
  "/pt/weighted-moving-average",
  "/zh-Hans/business-ma",
  "/zh-Hans/candlestick-basics",
  "/zh-Hans/kioxia-earnings-analysis-2026",
  "/zh-Hans/murder-accountability-and-prison-labor",
  "/zh-Hans/nvidia-jensen-huang-ceo-return-2026",
  "/zh-Hans/olympus-7733-earnings-2026",
  "/zh-Hans/pdf-readings/accounting-general-principles/",
  "/zh-Hans/pdf-readings/accounting-principles-overview/",
  "/zh-Hans/sumitomo-metal-mining-5713-earnings-2026",
  "/zh-Hans/tax-study",
  "/zh-Hans/technical-analysis",
  "/zh-Hant/accounting-postulates",
  "/zh-Hant/advantest-6857-earnings-analysis-2026",
  "/zh-Hant/avoid-being-exploited",
  "/zh-Hant/behavioral-economics",
  "/zh-Hant/business-ma",
  "/zh-Hant/consumer-protection-solutions",
  "/zh-Hant/furukawa-electric-5801-earnings-2026",
  "/zh-Hant/inpex-1605-earnings-2026",
  "/zh-Hant/kioxia-earnings-analysis-2026",
  "/zh-Hant/liberal-conservative",
  "/zh-Hant/mhi-7011-earnings-analysis-2026",
  "/zh-Hant/murder-accountability-and-prison-labor",
  "/zh-Hant/nintendo-earnings-analysis-2026-nov",
  "/zh-Hant/nvidia-jensen-huang-ceo-return-2026",
  "/zh-Hant/olympus-7733-earnings-2026",
  "/zh-Hant/pdf-readings/accounting-general-principles/",
  "/zh-Hant/pdf-readings/accounting-principles-overview/",
  "/zh-Hant/renesas-earnings-analysis-2026",
  "/zh-Hant/site-map",
  "/zh-Hant/sumitomo-electric-earnings-2026",
  "/zh-Hant/sumitomo-metal-mining-5713-earnings-2026",
  "/zh-Hant/tax-study",
  "/zh-Hant/technical-analysis",
  "/zh-Hant/us-midterm-election-2026-checks-balances"
]);
const terms = new Map(Object.entries({
  "Five lines and a view of clouds and three-way turn around": "How to read the five lines, the cloud and the three bullish signals",
  "Read the price movement from the opening price, closing price, and beard.": "Read price movements using the open, the close and the candle wicks.",
  "图表是一定时间价格变化的图表。检查涨跌潮,价格变动范围,交易活跃现场。即使使用相同的品牌,每天脚和五分钟脚上可以看到的流量也不同。": "图表展示一段时间内价格的变化，可用于观察涨跌趋势、波动幅度以及交易活跃的时段。同一只股票的日K线和5分钟K线反映的走势可能不同。",
  "圖表是一張特定時間期間價格變動的圖表。檢查漲跌的流量、價格變動的範圍,以及交易活動的場景。即使擁有相同的品牌,每天腳部和五分鐘腳部的流動也不同。": "圖表呈現一段期間內的價格變化，可用來觀察漲跌趨勢、波動幅度及交易活躍的時段。同一檔股票的日K線與5分鐘K線所呈現的走勢可能不同。",
  "即使在相同的形式中,在上升继续并且下降继续之后,背景也不同。看整体的每天脚,并检查短时间轴,如五分钟腿,如果有必要。让我们检查数量和重要的价格范围,而不是决定书的销量和体积,只是根据书的形状。": "同一种K线形态出现在连续上涨或连续下跌之后，含义可能不同。先看日K线了解整体走势，必要时再查看5分钟K线等较短周期。不要只凭一根K线决定买卖，还要结合成交量与关键价位。"
}));
const brand = /\b(?:TODOROCI[OA]?|TODOROQUI[AT]?|TODOROKO)\b|托多罗基|托多羅基|多多羅基|多多罗基/gi;

export const reviewedRoute=route=>routes.has(route);

export function applyReviewedText(doc, source) {
  const edits=[];
  function visit(node, active=false){
    if(['script','style','template','noscript','svg'].includes(node.tagName))return;
    if(node.tagName==='title'||node.tagName==='main')active=true;
    if(node.tagName==='meta' && node.attrs.some(a=>a.name==='property' && a.value==='og:title')){
      const location=node.sourceCodeLocation?.attrs?.content;
      if(location){
        const {startOffset,endOffset}=location;
        const raw=source.slice(startOffset,endOffset);
        const next=raw.replace(brand,'TODOROKI');
        if(next!==raw)edits.push({startOffset,endOffset,next});
      }
    }
    if(active && node.nodeName==='#text'){
      const {startOffset,endOffset}=node.sourceCodeLocation;
      const raw=source.slice(startOffset,endOffset);
      let next=raw.replace(brand,'TODOROKI');
      const term=node.value.trim();
      if(terms.has(term)) next=next.replace(term,terms.get(term));
      if(next!==raw) edits.push({startOffset,endOffset,next});
    }
    node.childNodes?.forEach(child=>visit(child,active));
  }
  visit(doc);
  for(const {startOffset,endOffset,next} of edits.sort((a,b)=>b.startOffset-a.startOffset)){
    source=source.slice(0,startOffset)+next+source.slice(endOffset);
  }
  return source;
}
