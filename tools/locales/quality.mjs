// Correct recurring terminology defects in legacy locale entries before publication.
// These rules are deliberately narrow: they preserve numbers and sentence structure.
const replacements={
  en:[
    [/\bsafety areas?\b/gi,m=>m.toLowerCase().endsWith('s')?'margins of safety':'margin of safety'],
    [/\bsafe areas?\b/gi,m=>m.toLowerCase().endsWith('s')?'margins of safety':'margin of safety'],
    [/\bTODORO(?:CI(?:-estilo)?|CIO|I|KO|OOKI(?:-style)?|QUI(?:-estilo|A|T)?)\b/gi,'TODOROKI'],
    [/with an emphasis on numbers and grounds/gi,'with an emphasis on data and evidence'],
    [/cheap stock investment/gi,'value investing'],
    [/\bcorporate value\b/gi,'business value']
  ],
  es:[
    [/(?<!\p{L})áreas? de seguridad(?!\p{L})/giu,m=>m.toLowerCase().startsWith('áreas')?'márgenes de seguridad':'margen de seguridad'],
    [/(?<!\p{L})áreas? seguras?(?!\p{L})/giu,m=>m.toLowerCase().startsWith('áreas')?'márgenes de seguridad':'margen de seguridad'],
    [/\bTODORO(?:CI(?:-estilo)?|CIO|I|KO|OOKI(?:-style)?|QUI(?:-estilo|A|T)?)\b/gi,'TODOROKI'],
    [/inversión en acciones baratas/gi,'inversión en valor'],
    [/con énfasis en los números y los motivos/gi,'con énfasis en los datos y la evidencia'],
    [/valor corporativo/gi,'valor de la empresa']
  ],
  pt:[
    [/(?<!\p{L})áreas? de segurança(?!\p{L})/giu,m=>m.toLowerCase().startsWith('áreas')?'margens de segurança':'margem de segurança'],
    [/(?<!\p{L})áreas? seguras?(?!\p{L})/giu,m=>m.toLowerCase().startsWith('áreas')?'margens de segurança':'margem de segurança'],
    [/\bTODORO(?:CI(?:-estilo)?|CIO|I|KO|OOKI(?:-style)?|QUI(?:-estilo|A|T)?)\b/gi,'TODOROKI'],
    [/investimento em ações baratas/gi,'investimento em valor'],
    [/valor corporativo/gi,'valor da empresa']
  ],
  'zh-Hans':[
    [/安全区域|安全区/g,'安全边际'],
    [/廉价股票投资/g,'价值投资'],
    [/\bTODORO(?:CI(?:-estilo)?|CIO|I|KO|OOKI(?:-style)?|QUI(?:-estilo|A|T)?)\b/gi,'TODOROKI']
  ],
  'zh-Hant':[
    [/安全區域|安全區/g,'安全邊際'],
    [/廉價股票投資/g,'價值投資'],
    [/\bTODORO(?:CI(?:-estilo)?|CIO|I|KO|OOKI(?:-style)?|QUI(?:-estilo|A|T)?)\b/gi,'TODOROKI']
  ]
};

export function polishTranslation(value,locale){
  let result=value;
  for(const [pattern,replacement] of replacements[locale]||[])result=result.replace(pattern,replacement);
  return result;
}
