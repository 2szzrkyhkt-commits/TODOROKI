// The original quiz saves question and answer text. Keep its existing keys across
// languages so readers can switch language, reorder choices or resume an older quiz.
export function keepBookkeepingAnswerKeys(node, changes) {
  if (node.type !== 'ObjectExpression') return;
  const fields = new Map(node.properties.map(property => [
    property.key?.name ?? property.key?.value, property.value
  ]));
  const question = fields.get('q');
  const answers = fields.get('a');
  if (typeof question?.value !== 'string' || answers?.type !== 'ArrayExpression') return;
  if (!answers.elements.every(answer => typeof answer?.value === 'string')) {
    throw new Error('Expected literal bookkeeping answer identifiers');
  }
  const savedQuestion = JSON.stringify(question.value);
  const savedAnswers = JSON.stringify(answers.elements.map(answer => answer.value));
  changes.push([node.end-1, node.end-1, ',progressQuestion:'+savedQuestion+',progressAnswers:'+savedAnswers]);
}
