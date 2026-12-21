import fs from 'node:fs';
const scenes = [
 { start: 0, cues: [
  [0.35,4.64,"Maya Chen is a BI analyst. She has one AI agent."],
  [4.66,10.52,"Follow the trust, and that agent can reach production customer records through a legacy service account."],
  [10.54,14.62,"Threadglass shows you the whole thread — before an attacker does."]]},
 { start: 16, cues: [
  [0.35,6.72,"Open the workspace, and Command Overview answers one question: how exposed are we right now?"],
  [6.74,10.09,"The posture is forty-four out of one hundred."],
  [10.11,14.59,"Forty-one exposure findings across forty-eight graph nodes and sixty-two typed edges."],
  [14.61,17.20,"Three of five PathSpec invariants pass."],
  [17.22,19.90,"And one connector has partial coverage."]]},
 { start: 37, cues: [
  [0.35,3.35,"Under the hood, connectors feed one identity graph:"],
  [3.37,8.50,"Humans, AI agents, MCP servers, OAuth grants, API tokens, and service accounts."],
  [8.52,14.50,"Identity Universe surfaces who owns what, which grants are stale, and where agents lack an owner."],
  [14.52,16.48,"Thread Map traces the trust."],
  [16.50,21.12,"Here is Maya's chain: four hops, risk eighty-seven out of one hundred."],
  [21.14,24.55,"Every edge carries its type, confidence, and evidence."]]},
 { start: 63.2, cues: [
  [0.35,5.72,"Exposure Paths turns the graph into ranked findings, each scored across eight risk factors."],
  [5.74,7.42,"Now test the what-if."],
  [7.44,13.50,"In the Counterfactual Lab, play the compromise hop by hop: three reachable resources, two critical."],
  [13.52,15.56,"Then sever one bridge edge."],
  [15.58,21.38,"Reachable critical assets drop from two to zero — and the legitimate staging path stays green."]]},
 { start: 87, cues: [
  [0.35,1.80,"Findings are symptoms."],
  [1.82,5.86,"PathSpec turns the fix into an executable security regression test."],
  [5.88,11.22,"YAML declares what must never be reachable, and what legitimate access must survive."],
  [11.24,14.54,"Run the suite: three pass, two fail."],
  [14.56,18.62,"Apply the mitigation: the targeted invariant flips to pass,"],
  [18.64,22.98,"while the unrelated failure keeps the suite exit code honest: one."]]},
 { start: 112, cues: [
  [0.35,4.28,"Remediation Studio walks the full lifecycle:"],
  [4.30,7.65,"discover, analyze, propose, simulate, review, approve, apply, verify."],
  [7.67,13.22,"A simulated diff tests the fix, and checks that legitimate access is preserved."],
  [13.24,16.66,"The engineer who proposed it cannot approve it."],
  [16.68,20.35,"A CISO signs off, applies the change to the counterfactual snapshot,"],
  [20.37,22.44,"and re-verifies."],
  [22.46,24.80,"Production IAM is never touched."]]},
 { start: 138, cues: [
  [0.35,4.52,"Every run, simulation, and approval links into a hash-chained evidence vault,"],
  [4.54,7.33,"so tampering breaks verification."],
  [7.35,12.52,"Export the story as executive reports in print, CSV, and JSON."],
  [12.54,14.50,"Need to know why?"],
  [14.52,18.45,"The AI analyst answers only through read-only graph tools,"],
  [18.47,20.28,"separating confirmed evidence,"],
  [20.30,22.40,"inferred links, and missing information."]]},
 { start: 162.2, cues: [
  [0.30,4.02,"Connect telemetry, and watch the same graph in 3D."],
  [4.04,8.85,"Then rerun PathSpec in CI, and keep every exposure from coming back."],
  [8.87,10.22,"Map the path."],
  [10.24,11.92,"Simulate the blast radius."],
  [11.94,13.42,"Prove the fix."],
  [13.44,16.86,"Threadglass. Identity attack-path intelligence, end to end."]]}
];
const fmt = (s) => { const ms = Math.round(s * 1000); const h = Math.floor(ms/3600000), m = Math.floor(ms%3600000/60000), sec = Math.floor(ms%60000/1000), r = ms%1000; return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')},${String(r).padStart(3,'0')}`; };
let out = '', idx = 1, prevEnd = 0;
for (const sc of scenes) for (const [a,b,text] of sc.cues) {
  const st = Math.max(prevEnd + 0.02, sc.start + a); const en = sc.start + b; prevEnd = en;
  out += `${idx++}\n${fmt(st)} --> ${fmt(en)}\n${text}\n\n`;
}
fs.writeFileSync('../threadglass-how-it-works-3min.srt', out, 'utf8');
console.log('cues', idx-1, 'lastEnd', prevEnd.toFixed(2));
