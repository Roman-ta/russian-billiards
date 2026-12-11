// Проверка бота: разбой, затем несколько ходов подряд; что задумал, что вышло, сколько думал
import { Sim, DEG } from '../src/physics';
import { Match, ShotRecorder } from '../src/game';
import { planBreak, planShot, type BotLevel, type BotShot } from '../src/bot';

const level = (process.argv[2] || 'champion') as BotLevel;
const sim = new Sim();
const m = new Match({ names: ['Бот', 'Бот 2'], seed: Number(process.argv[3] || 5) });
m.startFrame(sim);

function play(s: BotShot): void {
  if (s.place) { const b = sim.balls[s.striker]; b.p = [s.place[0], s.place[1]]; }
  const rec = new ShotRecorder(sim, s.striker);
  sim.strike(s.striker, s.angle, s.power, s.a, s.b, { elev: s.elev });
  while (sim.isMoving()) { sim.advance(0.001); rec.capture(sim); }
  sim.settle();
  const v = m.afterShot(sim, rec.finish());
  console.log('   →', v.text);
}

for (let turn = 0; turn < 14 && m.phase !== 'frame-over' && m.phase !== 'match-over'; turn++) {
  const st = { params: {}, snapshot: sim.snapshot(), rule: m.rule, level, seed: 1000 + turn, me: m.score[m.current], opp: m.score[m.opponent], target: m.target, breakBall: m.breakBall };
  const t0 = performance.now();
  let s: BotShot;
  if (m.phase === 'break') s = planBreak(st);
  else if (m.phase === 'play') s = planShot(st);
  else if (m.phase === 'penalty') { const id = sim.balls.find(b => b.on)!.id; m.takePenalty(sim, id); console.log(turn, 'штраф: снят шар', sim.balls[id].num); continue; }
  else if (m.phase === 'foul-choice') { m.chooseAfterFoul('self'); continue; }
  else if (m.phase === 'break-choice') { m.chooseAfterBadBreak(sim, 'play'); continue; }
  else break;
  const dt = performance.now() - t0;
  console.log(turn, m.names[m.current], m.phase === 'break' ? 'разбой' : '', '| план:', s.plan, '| P≈', s.pPot.toFixed(2),
    '| сила', s.power.toFixed(2), 'винт', (s.a * 34).toFixed(1) + '/' + (s.b * 34).toFixed(1), 'мм, кий', s.elev.toFixed(1) + '° | думал', dt.toFixed(0), 'мс,', s.work, 'шагов');
  play(s);
  console.log('   счёт', m.score.join(':'));
}
void DEG;
