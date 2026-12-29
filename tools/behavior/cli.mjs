import { readFile } from 'node:fs/promises'
import { compareShipping, prepareCampaign, reviewDraft, summarizeExperiment } from './core.mjs'
import { measureImpact } from './measurement.mjs'

// node cli.mjs [prepare|review|shipping|summarize|measure] input.json
// review と prepare は差し止め時にも JSON の検査結果を返し、終了コード2で通知する。
const actions = new Map([
  ['prepare', prepareCampaign], ['review', reviewDraft],
  ['shipping', compareShipping], ['summarize', summarizeExperiment],
  ['measure', measureImpact],
])

try {
  const args = process.argv.slice(2)
  const [mode, path] = args.length === 1 ? ['prepare', args[0]] : args
  if (!actions.has(mode) || !path || args.length > 2) throw new Error('処理名と入力ファイルを確認してください')
  const input = JSON.parse(await readFile(path, 'utf8'))
  const result = actions.get(mode)(input, { publishAt: input.publishAt })
  console.log(JSON.stringify(result, null, 2))
  if (result.ok === false) process.exitCode = 2
} catch (error) {
  if (error instanceof SyntaxError || error instanceof TypeError || error.code) {
    console.error('入力ファイルの形式と内容を確認してください')
  } else {
    console.error(error.message)
  }
  process.exitCode = 1
}
