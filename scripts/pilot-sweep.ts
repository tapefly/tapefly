/* Bot sweep: how far each pilot (hand-written AI or NAND brain) gets in a full timer-mode run.
   Usage: tsx scripts/pilot-sweep.ts [pilots] [characters]  e.g. official,scavenger standard,rogue */
import { createInitialState, stepExpedition, applyDraftPick, autopilotDraftChoice, autopilotShop, startNextWave, computePilotInput, overclockUnlocked, setPilotBrain } from "../sim/expedition/engine";
import { housePilots } from "../sim/expedition/pilot";
import type { InputState, ExpeditionState } from "../sim/expedition/types";
const idle: InputState = { up:false,down:false,left:false,right:false,fire:false,dashQueued:false,overclockQueued:false,aimX:0,aimZ:0,aiAutopilot:false,autoAim:true };
function expert(s: ExpeditionState): InputState { const a = computePilotInput(s,"expert"); const t=0.38; return {...idle, up:a.mz<-t,down:a.mz>t,left:a.mx<-t,right:a.mx>t,fire:true,aimX:a.aimX,aimZ:a.aimZ,dashQueued:a.dash, overclockQueued: s.player.overclockCharge>=100&&overclockUnlocked(s)}; }
function run(seed:number, pilot:string, ch:string, danger=0) {
  const s = createInitialState(seed, 25, { character: ch, danger });
  const brain = housePilots().find(b=>b.id===pilot);
  if (brain) setPilotBrain(s, brain);
  for (let i=0;i<60*60*12;i++){
    if (s.phase==="WORKSHOP"){ while(s.pendingDraft) applyDraftPick(s, autopilotDraftChoice(s)); autopilotShop(s); startNextWave(s); }
    if (s.phase!=="COMBAT") break;
    if (s.pendingDraft) applyDraftPick(s, autopilotDraftChoice(s));
    const inp = pilot==="expert"? expert(s) : pilot==="ai" ? {...idle, aiAutopilot:true} : {...idle, brainPilot:true, overclockQueued: s.player.overclockCharge>=100&&overclockUnlocked(s)};
    stepExpedition(s, inp, 1/60);
  }
  const bt = s.pilot.behaviorTicks; const tot = bt.reduce((a,b)=>a+b,0)||1;
  return { wave: s.phase==="VICTORY"? 13 : s.wave, win: s.phase==="VICTORY", kills: s.kills, esc: s.pilot.escapes, mix: bt.map(x=>Math.round(100*x/tot)) };
}
const pilots = (process.argv[2] ?? "expert,ai,official,hunter,scavenger,wanderer,greedy").split(",");
const chars = (process.argv[3] ?? "standard,rogue").split(",");
const seeds = [11,777,4242,9001,31337,20261121];
for (const p of pilots) {
  const rows = [] as any[];
  for (const ch of chars) for (const sd of seeds) rows.push(run(sd,p,ch));
  const avgW = rows.reduce((a,r)=>a+r.wave,0)/rows.length;
  const wins = rows.filter(r=>r.win).length;
  const mix = [0,1,2,3].map(k=>Math.round(rows.reduce((a,r)=>a+r.mix[k],0)/rows.length));
  console.log(p.padEnd(10), "avgWave", avgW.toFixed(1), "wins", wins+"/"+rows.length, "kills", Math.round(rows.reduce((a,r)=>a+r.kills,0)/rows.length), "esc", Math.round(rows.reduce((a,r)=>a+r.esc,0)/rows.length), "mix(F/E/H/Hold)", mix.join("/"), "waves", rows.map(r=>r.wave).join(","));
}
