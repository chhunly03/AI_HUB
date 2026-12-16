import fs from 'node:fs';
fs.mkdirSync('test-results', { recursive: true });
let report = null;
try { report = JSON.parse(fs.readFileSync('test-results/results.json', 'utf8')); } catch {}
function collect(s, out = []) {
  for (const spec of s?.specs ?? []) for (const test of spec.tests ?? []) {
    const last = test.results?.at(-1) ?? {};
    out.push({ title: [s.title, spec.title].filter(Boolean).join(' › '), status: test.status, outcome: last.status ?? test.status, file: spec.file ?? '', line: spec.line ?? '', duration: last.duration ?? 0, error: last.error?.message ?? last.errors?.map(e => e.message).join('\n') ?? '' });
  }
  for (const child of s?.suites ?? []) collect(child, out);
  return out;
}
const tests = (report?.suites ?? []).flatMap(s => collect(s));
const failed = tests.filter(t => ['unexpected','failed','timedOut','interrupted'].includes(t.status) || ['failed','timedOut','interrupted'].includes(t.outcome));
const passed = tests.filter(t => t.status === 'expected' || t.outcome === 'passed').length;
const skipped = tests.filter(t => t.status === 'skipped' || t.outcome === 'skipped').length;
let summary = [
 '# AI_HUB automated test analysis','',
 '## Run summary',
 `- Total: ${tests.length}`, `- Passed: ${passed}`, `- Failed: ${failed.length}`, `- Skipped: ${skipped}`,'',
 '## Failed tests and evidence',
 ...(failed.length ? failed.flatMap((t,i) => [`### ${i+1}. ${t.title}`,`- Location: ${t.file}:${t.line}`,`- Duration: ${t.duration} ms`,'```text',t.error || 'No error text captured.','```','']) : ['No failed tests were recorded.','']),
 '## Other tests', ...tests.filter(t => !failed.includes(t)).map(t => `- ${t.status}: ${t.title}`),'',
 '## Interpretation','- Skipped tests are not proof of functionality.','- A failed browser test is evidence to investigate, not automatic proof of a production defect.',''
].join('\n');
if (failed.length && process.env.OPENAI_API_KEY) {
  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', { method:'POST', headers:{Authorization:`Bearer ${process.env.OPENAI_API_KEY}`,'Content-Type':'application/json'}, body:JSON.stringify({model:'gpt-4.1-mini',temperature:0.2,messages:[
      {role:'system',content:'Act as a senior QA engineer. Analyze only supplied Playwright evidence. Separate facts from hypotheses. Do not invent root causes, files, endpoints, or fixes. Give prioritized diagnosis, reproducible evidence, likely area to inspect, and proposed fix/test. State when evidence is insufficient. Never include secrets.'},
      {role:'user',content:summary}
    ]})});
    if (!response.ok) throw new Error(`OpenAI API HTTP ${response.status}`);
    const data = await response.json();
    const analysis = data.choices?.[0]?.message?.content;
    if (analysis) summary += '\n## AI diagnosis and suggested fixes\n\n' + analysis + '\n';
  } catch (e) { summary += `\n## AI diagnosis unavailable\n\nAI request failed: ${e.message}. The test evidence above is still available.\n`; }
} else if (failed.length) summary += '\n## AI diagnosis unavailable\n\nAdd the GitHub Actions secret OPENAI_API_KEY to enable AI-generated root-cause analysis.\n';
else summary += '\n## AI diagnosis\n\nNo failed tests were recorded; no failure diagnosis was requested.\n';
fs.writeFileSync('AI_TEST_SUMMARY.md', summary);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
console.log(summary);
