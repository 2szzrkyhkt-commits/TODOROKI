import { reviewDraft } from './core.mjs'

function attribute(node, name) {
  return node.attrs?.find(attr => attr.name === name)?.value
}

const skipped = new Set(['script', 'style', 'template', 'noscript'])
function isHidden(node) {
  return skipped.has(node.tagName) || attribute(node, 'hidden') !== undefined
    || attribute(node, 'aria-hidden')?.trim().toLowerCase() === 'true'
}

function visible(node) {
  if (isHidden(node)) return ''
  if (node.nodeName === '#text') return node.value
  return (node.childNodes || []).map(visible).join('')
}

// Input is the parsed final page. Never change an article, tracking tag or link here.
// Managed fragments accept only simple text markup; existing ads stay outside.
const formatting = new Set(['p','span','em','strong','b','i','br','small','h1','h2','h3'])
function plainFragment(node) {
  if (node.nodeName === '#text') return true
  if (!formatting.has(node.tagName)) return false
  if (node.attrs?.some(a => !['class','lang','id','data-reader-check'].includes(a.name))) return false
  return (node.childNodes || []).every(plainFragment)
}

export function reviewPage(route, doc) {
  const managed = []
  const leads = []
  let hasLead = false
  let heading = ''
  function visit(node) {
    if (isHidden(node)) return
    if (node.tagName === 'h1' && !heading) heading = visible(node)
    const lead = node.tagName === 'p' && attribute(node, 'class')?.split(/\s+/).includes('lead')
    if (lead) hasLead = true
    if (attribute(node, 'data-reader-check') !== undefined) managed.push(node)
    else if (lead) leads.push(node)
    node.childNodes?.forEach(visit)
  }
  visit(doc)
  const findings = new Set()
  const pilot = route === '/toyo-tire-5105-2026-q3'
  if (pilot && (!heading.trim() || !hasLead)) {
    throw Error(route + ' missing heading or comparison lead')
  }
  function inspect(node, channel, required) {
    const result = reviewDraft({ channel, title: heading, text: visible(node) })
    if (required && !plainFragment(node)) throw Error(route + ' unsafe markup in reviewed text')
    if (required && !result.ok) throw Error(route + ' ' + result.errors.join(' / '))
    for (const issue of [...result.errors, ...result.warnings]) findings.add(issue)
  }
  for (const node of managed) inspect(node, attribute(node, 'data-reader-check') || 'site', true)
  // Legacy lead text can explain a risky practice. Report for contextual review.
  for (const node of leads) inspect(node, 'site', pilot)
  if (findings.size) console.warn('Reader review', route, [...findings].join(' / '))
  return { checked: managed.length + leads.length, issues: [...findings] }
}
