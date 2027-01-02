// Only the scheduled default-branch run supplies observations. Never execute its files or logs.
import {readFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';

const clean = value => String(value).replace(/[^a-zA-Z0-9 ._:+/()×,>=-]/g, ' ').trim().slice(0,180);
const failed = status => ['failure','timed_out'].includes(status);
const passCount = {integrity:0, performance:5, infrastructure:2, functional:3, audio:3, ui:3};

export function observe(jobs) {
  const results = new Map();
  for (const {name,conclusion,steps=[],log=''} of jobs) {
    if (!failed(conclusion) && conclusion !== 'success') continue;
    const browser = name.match(/\((chromium|firefox|webkit)\)/)?.[1] || (name==='long'?'chromium':'node');
    let found = false;
    function record(type, test, bad, detail='') {
      const key = type+'/'+clean(test);
      const row = results.get(key) || {pass:[],fail:[],details:[]};
      if (bad) {
        found = true;
        row.fail.push(browser);
        if (detail) row.details.push(browser+' '+clean(detail));
      } else row.pass.push(browser);
      results.set(key,row);
    }
    const lines = log.replace(/^\d{4}-\S+ +/gm,'').replace(/\x1b\[[0-9;]*m/g,'').split(/\r?\n/);
    const step = label => steps.find(s=>s.name===label)?.conclusion;
    const core = name==='endurance';
    const sound = name==='long';
    const perf = name.startsWith('perf (');
    const studio = name.startsWith('browsers (');
    const special = new Set();
    if (studio) {
      special.add('The whole app');
      for (const line of lines) {
        const m = /^(OK|FAILED) (chromium|webkit|firefox) (\w+)(.*)$/.exec(line);
        if (m && m[2]===browser) {
          const type = /recovery|persistence|corrupt|roundtrip/i.test(m[3])?'integrity':
            /phone|panel|layout|touch/i.test(m[3])?'ui':'functional';
          record(type,m[3],m[1]==='FAILED',m[4]);
        }
      }
    }
    if (core || sound) {
      const label = core?'Run npm run test:endurance':'Run npm run test:nightly';
      special.add(label);
      for (const line of lines) {
        const m = /^(not )?ok \d+ - (.+)$/.exec(line);
        if (m && !/ # (SKIP|TODO)/i.test(line)) record('integrity',m[2],!!m[1],m[1]?'Node test failed':'');
      }
      if (core && (step(label)==='success' || (failed(step(label)) && lines.includes('# fail 0'))))
        record('integrity','persistence-capacity',failed(step(label)));
      if (sound) {
        const summary = lines.find(l=>/^All browser suites passed \[|^FAILED: render-/.test(l));
        if (summary) for (const line of lines) {
          const file = /^=== (render-[\w-]+\.mjs) \[/.exec(line)?.[1];
          if (file) record('audio',file,summary.includes(file));
        }
      }
    }
    if (perf) {
      special.add('Check against the baseline');
      for (const line of lines) {
        if (line.startsWith('BENCH_CHECKS ')) {
          for (const id of JSON.parse(line.slice(13))) record('performance',id,false);
        }
        const m = /^- (presets|preset \S+|effects stage \S+) costs? (.+)$/.exec(line);
        if (m) record('performance',m[1],true,m[2]);
      }
    }
    for (const s of steps) {
      if (special.has(s.name) || !(failed(s.conclusion)||s.conclusion==='success')) continue;
      const type = /one-file|npm run build/i.test(s.name)?'functional':
        /Project to sound|Sound runs/i.test(s.name)?'audio':'infrastructure';
      record(type,s.name.replace(/Install (chromium|firefox|webkit)$/,'Install browser'),failed(s.conclusion),s.conclusion);
    }
    if (found || conclusion==='success') record('infrastructure',name.split(' ')[0]+' runner',false);
    else if (failed(conclusion)) {
      const broken = steps.find(s=>failed(s.conclusion) && special.has(s.name));
      if (broken && conclusion!=='timed_out')
        record(core?'integrity':perf?'infrastructure':'functional',broken.name+' (unclassified)',true,'See failed step');
      else record('infrastructure',name.split(' ')[0]+' runner',true,conclusion);
    }
    for (const label of special) if (step(label)==='success')
      record(core?'integrity':perf?'infrastructure':'functional',label+' (unclassified)',false);
  }
  return results;
}

export function decide(type, history, open, browsers=[]) {
  const latest = history.at(-1);
  if (latest.fail.length) {
    if (open) return 'open';
    if (type==='performance' && history.slice(-5).filter(h=>h.fail.length).length<2) return;
    if (type==='infrastructure' && (history.length<3 || !history.slice(-3).every(h=>h.fail.length))) return;
    return 'open';
  }
  if (!open) return;
  const needed = passCount[type];
  const affected = new Set([...browsers,...history.flatMap(h=>h.fail)]);
  const green = history.slice(-needed);
  return needed && green.length===needed && green.every(h=>!h.fail.length && [...affected].every(b=>h.pass.includes(b)))?'closed':'open';
}

const marker = '<!-- nightly-v1 ';
const encode = state => Buffer.from(JSON.stringify(state)).toString('base64');
export function owned(issue) {
  if (issue.pull_request || issue.user?.login!=='github-actions[bot]' || !issue.body?.startsWith(marker)) return;
  return JSON.parse(Buffer.from(issue.body.slice(marker.length).split(' ')[0],'base64').toString());
}
const hints = {
  performance:'Compare timing variability on the same commit with recent engine changes.',
  infrastructure:'Check runner availability, setup and dependency downloads.',
  audio:'Inspect the render output and expected audio measurements.',
  ui:'Compare the measured layout with the expected viewport and touch targets.',
  functional:'Check initialization order and the failing assertion.',
  integrity:'Review the data invariants and saved project before closing manually.'
};
export function plan(repo, workflow, key, issue, scans) {
  const old = issue && owned(issue);
  if (issue && (!old || old.workflow!==workflow || old.key!==key)) return;
  const type = key.split('/')[0];
  const latest = scans.at(-1);
  if (old && old.last>=latest.id) return; // A rerun of one night cannot increase a streak.
  const open = issue?.state==='open';
  const history = [...(old?.history||[])];
  for (const s of scans) {
    if (s.id <= (old?.last||0)) continue;
    const row = s.results.get(key) || {pass:[],fail:[],details:[]};
    history.push({id:s.id,date:s.date,sha:s.sha,...row});
  }
  const now = history.at(-1);
  if (!now.fail.length && !now.pass.length && scans.length===1) return;
  const affected = [...new Set([...(open?old.affected:[]),...history.filter(h=>h.id>(old?.last||0)).flatMap(h=>h.fail)])];
  const state = decide(type,history,open,affected);
  if (!state) return;
  const first = old?.first || history.find(h=>h.fail.length)?.date;
  const recent = history.slice(-14);
  const meta = {workflow,key,last:latest.id,affected,first,history:recent};
  const status = state==='closed'?'Recovered':now.fail.length?'Failing':type==='integrity'?'Manual review required':'Monitoring';
  const target = passCount[type];
  const lines = [
    marker+encode(meta)+' -->',
    '**'+status+'** · '+type+' · '+affected.join(', '),
    'First observed failure (UTC) '+first+' · '+(target?'Closes after '+target+' consecutive verified passes on affected targets.':'Manual closure required.'),
    '**Investigation suggestion** (cause unconfirmed)  \n'+hints[type],
    'Recent scheduled results, newest first (UTC)',
    ...recent.reverse().map(h=>{
      const result = h.fail.length?'Failed '+h.fail.join(', ')+(h.details.length?' — '+h.details.join(' / '):''):
        affected.every(b=>h.pass.includes(b))?'Passed':'Incomplete';
      return '- ['+h.date+'](https://github.com/'+repo+'/actions/runs/'+h.id+') '+h.sha+' · '+result;
    })
  ];
  const suffix = issue?.body.split('<!-- end nightly -->').slice(1).join('<!-- end nightly -->')||'';
  const body = lines.join('\n\n')+'\n<!-- end nightly -->'+suffix;
  return {title:'[Nightly] '+key,body,state};
}

async function main() {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,'utf8'));
  const run = event.workflow_run;
  const repo = process.env.GITHUB_REPOSITORY;
  if (run.event!=='schedule' || run.head_branch!==event.repository.default_branch ||
      run.head_repository.full_name!==repo || !['.github/workflows/nightly.yml','.github/workflows/bench.yml'].includes(run.path)) return;
  async function api(path, method='GET', data, raw=false) {
    const res = await fetch('https://api.github.com/repos/'+repo+path,{
      method,headers:{Authorization:'Bearer '+process.env.GH_TOKEN,Accept:'application/vnd.github+json'},
      body:data && JSON.stringify(data)
    });
    if (!res.ok) throw Error(method+' '+path+' returned '+res.status);
    return raw?res.text():res.json();
  }
  async function scan(r) {
    const {jobs} = await api('/actions/runs/'+r.id+'/jobs?per_page=100');
    for (const j of jobs) {
      if (!['success','failure','timed_out'].includes(j.conclusion) || j.name==='commit-baseline') continue;
      if (j.steps?.length) j.log = await api('/actions/jobs/'+j.id+'/logs','GET',undefined,true);
    }
    return {id:r.id,date:r.created_at.slice(0,10),sha:r.head_sha.slice(0,8),results:observe(jobs)};
  }
  const current = await scan(run);
  const existing = new Map();
  for (let page=1;;page++) {
    const list = await api('/issues?state=all&creator=github-actions%5Bbot%5D&per_page=100&page='+page);
    for (const issue of list) {
      const info = owned(issue);
      if (info?.workflow===run.workflow_id) existing.set(info.key,issue);
    }
    if (list.length<100) break;
  }
  const keys = new Set([...existing.keys(),...[...current.results].filter(([,r])=>r.fail.length).map(([k])=>k)]);
  let prior;
  for (const key of keys) {
    const issue = existing.get(key);
    let scans = [current];
    if (/^(performance|infrastructure)\//.test(key) && issue?.state!=='open' && current.results.get(key)?.fail.length) {
      if (!prior) {
        const {workflow_runs} = await api('/actions/workflows/'+run.workflow_id+'/runs?event=schedule&per_page=20');
        const previous = workflow_runs.filter(r=>r.id<run.id && r.head_branch===run.head_branch &&
          ['failure','success','timed_out'].includes(r.conclusion)).slice(0,4).reverse();
        prior = await Promise.all(previous.map(scan));
      }
      scans = [...prior,current];
    }
    const change = plan(repo,run.workflow_id,key,issue,scans);
    if (!change) continue;
    const {title,body,state} = change;
    const saved = issue ? await api('/issues/'+issue.number,'PATCH',{body,state}) :
      await api('/issues','POST',{title,body,labels:['automated','nightly',key.split('/')[0]]});
    console.log(saved.html_url,state);
  }
}
if (import.meta.url===pathToFileURL(process.argv[1]).href) await main();
